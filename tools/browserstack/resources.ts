/* eslint-disable no-console */
import { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { format } from 'node:util';
import { type Local } from 'browserstack-local';
import { Builder, type WebDriver } from 'selenium-webdriver';

import { stop as stopTestServer } from '../../tests/server';
import {
    MAX_ATTEMPTS,
    SMOKE_TEST_FILE,
    TUNNEL_START_TIMEOUT_MS,
    TUNNEL_STOP_TIMEOUT_MS,
    WATCHDOG_HARD_EXIT_MS,
} from './config';
import { getErrorMessage } from './helpers';
import {
    BrowserStackSessionBusyError,
    BrowserStackShutdownError,
    BrowserStackTunnelError,
    BrowserStackTunnelTimeoutError,
    isBrowserStackSessionBusyError,
    withRetries,
} from './scheduler';
import { type BrowserStackCredentials, type BrowserStackTarget, type DriverFactory } from './types';

export const BROWSERSTACK_HUB_URL = 'https://hub.browserstack.com/wd/hub';

/**
 * Shared runtime resources of one BrowserStack run.
 */
export interface RunResources {
    activeDrivers: Set<WebDriver>;
    server: http.Server | null;
    tunnel: Local | null;
    tunnelStartPromise: Promise<void> | null;
    pendingTunnelProcess: ChildProcess | null;
    cleanupPromise: Promise<void> | null;
    shuttingDown: boolean;
}

interface CleanupState {
    primaryErrors: unknown[];
    lateTunnelErrors: unknown[];
}

const cleanupStates = new WeakMap<RunResources, CleanupState>();

const getCleanupState = (resources: RunResources): CleanupState => {
    let state = cleanupStates.get(resources);
    if (!state) {
        state = { primaryErrors: [], lateTunnelErrors: [] };
        cleanupStates.set(resources, state);
    }
    return state;
};

const getStateErrors = (state: CleanupState): unknown[] => [
    ...state.primaryErrors,
    ...state.lateTunnelErrors,
];

/**
 * Builds BrowserStack W3C capabilities for a target.
 *
 * @param target BrowserStack target.
 * @param credentials BrowserStack credentials.
 * @param localIdentifier Local tunnel identifier.
 * @param buildName BrowserStack build name.
 * @returns Selenium capabilities.
 */
export const createCapabilities = (
    target: BrowserStackTarget,
    credentials: BrowserStackCredentials,
    localIdentifier: string,
    buildName: string,
): Record<string, unknown> => ({
    browserName: target.browserName,
    browserVersion: target.browserVersion,
    'bstack:options': {
        os: target.os,
        osVersion: target.osVersion,
        projectName: 'Scriptlets',
        buildName,
        sessionName: `${target.id} Scriptlets`,
        local: true,
        localIdentifier,
        userName: credentials.user,
        accessKey: credentials.key,
        debug: true,
    },
});

const driverQuitPromises = new WeakMap<WebDriver, Promise<void>>();

/**
 * Quits a driver once and returns the shared quit promise.
 *
 * @param driver Selenium driver.
 * @returns Shared quit promise.
 */
const quitDriver = (driver: WebDriver): Promise<void> => {
    let quitPromise = driverQuitPromises.get(driver);
    if (!quitPromise) {
        quitPromise = (async () => {
            await driver.quit();
        })();
        driverQuitPromises.set(driver, quitPromise);
    }
    return quitPromise;
};

/**
 * Creates a driver factory which tracks active sessions and honors shutdown.
 *
 * @param credentials BrowserStack credentials.
 * @param localIdentifier Local tunnel identifier.
 * @param buildName BrowserStack build name.
 * @param resources Shared run resources.
 * @returns Driver factory.
 */
export const createDriverFactory = (
    credentials: BrowserStackCredentials,
    localIdentifier: string,
    buildName: string,
    resources: RunResources,
): DriverFactory => async (target: BrowserStackTarget) => {
    if (resources.shuttingDown) {
        throw new BrowserStackShutdownError(
            `BrowserStack run was shut down before creating a driver for ${target.id}`,
        );
    }
    const capabilities = createCapabilities(target, credentials, localIdentifier, buildName);
    const builder = new Builder()
        .usingServer(BROWSERSTACK_HUB_URL)
        .withCapabilities(capabilities);
    let driver: WebDriver;
    try {
        driver = await builder.build();
    } catch (caught) {
        if (isBrowserStackSessionBusyError(caught)) {
            throw new BrowserStackSessionBusyError(
                `BrowserStack session limit is busy for target ${target.id}: `
                + 'all parallel sessions are in use. Wait for active sessions to finish and retry.',
            );
        }
        throw caught;
    }
    if (resources.shuttingDown) {
        try {
            await driver.quit();
        } catch {
            // Shutdown path: the driver is discarded anyway.
        }
        throw new BrowserStackShutdownError(
            `BrowserStack run was shut down while creating a driver for ${target.id}`,
        );
    }
    resources.activeDrivers.add(driver);
    let closePromise: Promise<void> | null = null;
    return {
        driver,
        close(): Promise<void> {
            if (!closePromise) {
                closePromise = quitDriver(driver).finally(() => {
                    resources.activeDrivers.delete(driver);
                });
            }
            return closePromise;
        },
    };
};

type ConsoleErrorRestore = () => void;

const consoleErrorRestores = new WeakMap<RunResources, ConsoleErrorRestore>();

interface PendingLateTunnel {
    promise: Promise<void>;
    resolve: () => void;
}

const pendingLateTunnelCallbacks = new WeakMap<RunResources, PendingLateTunnel>();

/**
 * Starts tracking a pending late tunnel start callback.
 *
 * @param resources Shared run resources.
 */
const beginPendingLateTunnel = (resources: RunResources): void => {
    if (pendingLateTunnelCallbacks.has(resources)) {
        return;
    }
    let resolve: () => void = () => undefined;
    const promise = new Promise<void>((resolvePromise) => {
        resolve = resolvePromise;
    });
    pendingLateTunnelCallbacks.set(resources, { promise, resolve });
};

/**
 * Marks a pending late tunnel start callback as finished.
 *
 * @param resources Shared run resources.
 */
const finishPendingLateTunnel = (resources: RunResources): void => {
    const pending = pendingLateTunnelCallbacks.get(resources);
    if (!pending) {
        return;
    }
    pendingLateTunnelCallbacks.delete(resources);
    pending.resolve();
};

/**
 * Waits for a pending late tunnel callback with a timeout.
 *
 * @param pending Pending late tunnel callback state.
 * @param timeoutMs Maximum wait in milliseconds.
 * @returns Whether the callback finished before the timeout.
 */
const waitForPendingLateTunnel = (
    pending: PendingLateTunnel,
    timeoutMs: number,
): Promise<boolean> => new Promise<boolean>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
        if (settled) {
            return;
        }
        settled = true;
        resolve(false);
    }, Math.max(0, timeoutMs));
    pending.promise.then(() => {
        if (settled) {
            return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(true);
    });
});

/**
 * Replaces the access key in tunnel output.
 *
 * @param text Text to sanitize.
 * @param key BrowserStack access key.
 * @returns Sanitized text.
 */
const redactTunnelText = (text: string, key: string): string => (
    key ? text.split(key).join('[REDACTED]') : text
);

/**
 * Sanitizes a tunnel error message by hiding the access key.
 *
 * @param error Thrown error.
 * @param key BrowserStack access key.
 * @returns Sanitized message.
 */
const getTunnelErrorMessage = (error: unknown, key: string): string => (
    redactTunnelText(getErrorMessage(error), key)
);

/**
 * Redacts the access key from console.error while a tunnel is starting.
 *
 * `browserstack-local` logs `execFile` errors with console.error, and those
 * errors contain the binary command line with `--key <value>`. The wrapper
 * stays installed after a start timeout until the late callback finishes and
 * stops a tunnel which connected late; cleanup does not restore it while that
 * callback is pending.
 *
 * @param resources Shared run resources.
 * @param key BrowserStack access key.
 */
const maskConsoleError = (resources: RunResources, key: string): void => {
    if (consoleErrorRestores.has(resources) || !key) {
        return;
    }
    const original = console.error;
    const wrapped = (...args: unknown[]): void => {
        original(redactTunnelText(format(...args), key));
    };
    console.error = wrapped;
    consoleErrorRestores.set(resources, () => {
        if (console.error === wrapped) {
            console.error = original;
        }
        consoleErrorRestores.delete(resources);
    });
};

/**
 * Restores console.error masked for tunnel startup.
 *
 * @param resources Shared run resources.
 */
const restoreConsoleError = (resources: RunResources): void => {
    const restore = consoleErrorRestores.get(resources);
    if (restore) {
        restore();
    }
};

/**
 * Terminates a pending tunnel child process and disables library retries.
 *
 * @param tunnel BrowserStack Local instance.
 * @param resources Shared run resources.
 * @param timeoutMs Maximum wait for the process exit (shared tunnel deadline).
 * @throws When the process does not exit within the timeout.
 */
export const killPendingTunnelStart = async (
    tunnel: Local,
    resources: RunResources,
    timeoutMs: number = TUNNEL_STOP_TIMEOUT_MS,
): Promise<void> => {
    if (!resources.pendingTunnelProcess && !resources.tunnelStartPromise) {
        return;
    }
    Reflect.set(tunnel, 'retriesLeft', 0);
    const current: unknown = Reflect.get(tunnel, 'tunnel');
    if (current instanceof ChildProcess) {
        resources.pendingTunnelProcess = current;
    }
    const proc = resources.pendingTunnelProcess;
    if (!proc) {
        return;
    }
    if (proc.exitCode !== null || proc.signalCode !== null) {
        if (resources.pendingTunnelProcess === proc) {
            resources.pendingTunnelProcess = null;
        }
        return;
    }
    await new Promise<void>((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) {
                return;
            }
            settled = true;
            reject(new Error(
                `Timed out waiting for pending BrowserStack Local process after ${timeoutMs} ms`,
            ));
        }, Math.max(0, timeoutMs));
        const onExit = () => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timer);
            if (resources.pendingTunnelProcess === proc) {
                resources.pendingTunnelProcess = null;
            }
            resolve();
        };
        proc.once('exit', onExit);
        try {
            proc.kill('SIGKILL');
        } catch (caught) {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(caught);
            }
        }
    });
};

/**
 * Stops a connected BrowserStack Local tunnel with a timeout.
 *
 * @param tunnel BrowserStack Local instance.
 * @param timeoutMs Maximum wait for the stop callback.
 * @throws BrowserStackTunnelError when stopping fails or times out.
 */
export const stopTunnelWithTimeout = async (
    tunnel: Local,
    timeoutMs: number = TUNNEL_STOP_TIMEOUT_MS,
): Promise<void> => {
    const pid = Reflect.get(tunnel, 'pid');
    if (!pid) {
        return;
    }
    await new Promise<void>((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) {
                return;
            }
            settled = true;
            reject(new BrowserStackTunnelError(
                `Timed out stopping BrowserStack Local tunnel after ${timeoutMs} ms`,
            ));
        }, Math.max(0, timeoutMs));
        try {
            tunnel.stop((error?: Error) => {
                if (settled) {
                    return;
                }
                settled = true;
                clearTimeout(timer);
                if (error) {
                    reject(new BrowserStackTunnelError(
                        `Failed to stop BrowserStack Local tunnel: ${error.message}`,
                    ));
                } else {
                    resolve();
                }
            });
        } catch (caught) {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(new BrowserStackTunnelError(
                    `Failed to stop BrowserStack Local tunnel: ${getTunnelErrorMessage(caught, '')}`,
                ));
            }
        }
    });
};

/**
 * Stops a tunnel which connected from a late start callback after the start
 * timeout, then restores the console.error mask for that start.
 *
 * @param tunnel BrowserStack Local instance.
 * @param resources Shared run resources.
 * @param error Late callback error, if any.
 */
const handleLateTunnelCallback = async (
    tunnel: Local,
    resources: RunResources,
    error: Error | undefined,
): Promise<void> => {
    const stopErrors: unknown[] = [];
    let stopped = true;
    try {
        if (!error) {
            const pending: unknown = Reflect.get(tunnel, 'tunnel');
            if (pending instanceof ChildProcess) {
                resources.pendingTunnelProcess = pending;
            }
            try {
                await killPendingTunnelStart(tunnel, resources, TUNNEL_STOP_TIMEOUT_MS);
            } catch (caught) {
                stopErrors.push(caught);
            }
            try {
                await stopTunnelWithTimeout(tunnel, TUNNEL_STOP_TIMEOUT_MS);
            } catch (caught) {
                stopped = false;
                stopErrors.push(caught);
            }
        }
    } finally {
        if (stopErrors.length > 0) {
            getCleanupState(resources).lateTunnelErrors.push(...stopErrors);
        }
        finishPendingLateTunnel(resources);
        if (stopped && resources.tunnel === tunnel) {
            resources.tunnel = null;
        }
        restoreConsoleError(resources);
    }
};

/**
 * Starts the BrowserStack Local tunnel with retries and verifies its state.
 *
 * @param tunnel BrowserStack Local instance.
 * @param key BrowserStack access key.
 * @param localIdentifier Local tunnel identifier.
 * @param resources Shared run resources.
 * @throws BrowserStackShutdownError when shutdown is already requested.
 * @throws BrowserStackTunnelError when the tunnel cannot start.
 */
export const startTunnel = async (
    tunnel: Local,
    key: string,
    localIdentifier: string,
    resources: RunResources,
): Promise<void> => {
    if (resources.shuttingDown) {
        throw new BrowserStackShutdownError('Cannot start BrowserStack tunnel after shutdown');
    }
    resources.tunnel = tunnel;
    maskConsoleError(resources, key);
    let timedOut = false;
    let lateCallbackHandled = false;
    const startPromise = withRetries(async (attempt) => {
        if (resources.shuttingDown) {
            throw new BrowserStackShutdownError(
                `Cannot start BrowserStack tunnel after shutdown (attempt ${attempt})`,
            );
        }
        await new Promise<void>((resolve, reject) => {
            let done = false;
            let timer: NodeJS.Timeout | null = null;
            let capturedProcess: ChildProcess | null = null;
            const capturePendingProcess = (): ChildProcess | null => {
                const pending: unknown = Reflect.get(tunnel, 'tunnel');
                if (pending instanceof ChildProcess) {
                    capturedProcess = pending;
                    resources.pendingTunnelProcess = pending;
                }
                return capturedProcess;
            };
            const finishPending = () => {
                if (capturedProcess && resources.pendingTunnelProcess === capturedProcess) {
                    resources.pendingTunnelProcess = null;
                }
                if (timer) {
                    clearTimeout(timer);
                    timer = null;
                }
                done = true;
            };
            const callback = (error?: Error) => {
                if (done) {
                    if (timedOut && !lateCallbackHandled) {
                        lateCallbackHandled = true;
                        handleLateTunnelCallback(tunnel, resources, error).catch(() => {
                            // Best-effort cleanup after the timeout was reported.
                        });
                    }
                    return;
                }
                finishPending();
                if (error) {
                    reject(new BrowserStackTunnelError(
                        `BrowserStack Local failed to start: ${getTunnelErrorMessage(error, key)}`,
                    ));
                    return;
                }
                let running = false;
                try {
                    running = tunnel.isRunning();
                } catch (caught) {
                    reject(new BrowserStackTunnelError(
                        `BrowserStack Local state check failed: ${getTunnelErrorMessage(caught, key)}`,
                    ));
                    return;
                }
                if (running !== true) {
                    reject(new BrowserStackTunnelError(
                        'BrowserStack Local tunnel is not running after start',
                    ));
                    return;
                }
                resolve();
            };
            try {
                tunnel.start({
                    key,
                    localIdentifier,
                    forceLocal: true,
                }, callback);
                if (!done) {
                    capturePendingProcess();
                    timer = setTimeout(() => {
                        if (done) {
                            return;
                        }
                        timedOut = true;
                        beginPendingLateTunnel(resources);
                        // Stop browserstack-local from retrying and capture a
                        // process which appeared after the initial check, as
                        // killPendingTunnelStart() does.
                        Reflect.set(tunnel, 'retriesLeft', 0);
                        const timedOutProcess = capturePendingProcess();
                        finishPending();
                        if (
                            timedOutProcess
                            && timedOutProcess.exitCode === null
                            && timedOutProcess.signalCode === null
                        ) {
                            try {
                                timedOutProcess.kill('SIGKILL');
                            } catch {
                                // The timeout error below reports the failure.
                            }
                        }
                        reject(new BrowserStackTunnelTimeoutError(
                            'Timed out starting BrowserStack Local tunnel after '
                            + `${TUNNEL_START_TIMEOUT_MS} ms`,
                        ));
                    }, TUNNEL_START_TIMEOUT_MS);
                }
            } catch (caught) {
                finishPending();
                reject(new BrowserStackTunnelError(
                    `BrowserStack Local failed to start: ${getTunnelErrorMessage(caught, key)}`,
                ));
            }
        });
    }, {
        maxAttempts: MAX_ATTEMPTS,
        shouldContinue: () => !resources.shuttingDown,
    });
    resources.tunnelStartPromise = startPromise;
    try {
        await startPromise;
    } finally {
        if (resources.tunnelStartPromise === startPromise) {
            resources.tunnelStartPromise = null;
        }
        if (!timedOut) {
            restoreConsoleError(resources);
        }
    }
};

/**
 * Lists HTML test pages in tests/dist, rejects an empty run, and requires the
 * smoke page.
 *
 * @param testsDist Directory with built HTML test pages.
 * @returns Sorted file names.
 * @throws When the directory has no HTML files or misses the smoke page.
 */
export const getTestFiles = (
    testsDist: string = path.resolve('tests/dist'),
): string[] => {
    const dirPath = path.resolve(testsDist);
    if (!fs.existsSync(dirPath)) {
        throw new Error(`Test directory does not exist: ${dirPath}`);
    }
    const files = fs.readdirSync(dirPath, { encoding: 'utf8' })
        .filter((name) => name.endsWith('.html'))
        .sort();
    if (files.length === 0) {
        throw new Error(`No HTML test files found in ${dirPath}`);
    }
    if (!files.includes(SMOKE_TEST_FILE)) {
        throw new Error(`Smoke test page ${SMOKE_TEST_FILE} is missing in ${dirPath}`);
    }
    return files;
};

/**
 * Requests shutdown; idempotent.
 *
 * @param resources Shared run resources.
 */
export const requestShutdown = (resources: RunResources): void => {
    resources.shuttingDown = true;
};

/**
 * Cleans up active drivers, the test server, and the tunnel.
 *
 * Cleanup is idempotent and bounded for tunnel shutdown. Primary and cleanup
 * errors are aggregated rather than hidden.
 *
 * @param resources Shared run resources.
 * @param primaryError Optional run error to aggregate with cleanup errors.
 * @returns Resolved cleanup promise.
 * @throws The aggregated error when primary or cleanup work failed.
 */
export const cleanupResources = (
    resources: RunResources,
    primaryError?: unknown,
): Promise<void> => {
    requestShutdown(resources);
    const state = getCleanupState(resources);
    if (primaryError !== undefined) {
        state.primaryErrors.push(primaryError);
    }
    if (resources.cleanupPromise) {
        const existing = resources.cleanupPromise;
        if (primaryError === undefined) {
            return existing;
        }
        const chained = existing.then(
            () => {
                const stateErrors = getStateErrors(state);
                if (stateErrors.length === 1) {
                    return Promise.reject(stateErrors[0]);
                }
                return Promise.reject(new AggregateError(
                    stateErrors,
                    'BrowserStack cleanup failed',
                ));
            },
            (cleanupError) => {
                const collected: unknown[] = [];
                if (cleanupError instanceof AggregateError) {
                    collected.push(...cleanupError.errors);
                } else {
                    collected.push(cleanupError);
                }
                getStateErrors(state).forEach((error) => {
                    if (!collected.includes(error)) {
                        collected.push(error);
                    }
                });
                if (collected.length === 1) {
                    return Promise.reject(collected[0]);
                }
                return Promise.reject(new AggregateError(
                    collected,
                    'BrowserStack cleanup failed',
                ));
            },
        );
        resources.cleanupPromise = chained;
        return chained;
    }

    const runCleanup = async (): Promise<void> => {
        const errors: unknown[] = [];
        let deadline = Date.now() + TUNNEL_STOP_TIMEOUT_MS;
        const remaining = () => Math.max(0, deadline - Date.now());

        const tunnelCleanup = (async () => {
            const pendingLate = pendingLateTunnelCallbacks.get(resources);
            let lateCallbackTimedOut = false;
            if (pendingLate) {
                const completed = await waitForPendingLateTunnel(
                    pendingLate,
                    TUNNEL_STOP_TIMEOUT_MS,
                );
                lateCallbackTimedOut = !completed;
                // Forced cleanup gets its own bounded deadline after waiting
                // for a late callback which may never arrive.
                deadline = Date.now() + TUNNEL_STOP_TIMEOUT_MS;
            }
            try {
                const pendingStart = resources.tunnelStartPromise;
                if (pendingStart) {
                    pendingStart.then(
                        () => {},
                        (error) => {
                            errors.push(error);
                        },
                    );
                }
                const { tunnel } = resources;
                if (!tunnel) {
                    return;
                }
                try {
                    await killPendingTunnelStart(tunnel, resources, remaining());
                } catch (caught) {
                    errors.push(caught);
                }
                let stopped = true;
                try {
                    await stopTunnelWithTimeout(tunnel, remaining());
                } catch (caught) {
                    stopped = false;
                    errors.push(caught);
                }
                if (stopped && resources.tunnel === tunnel) {
                    resources.tunnel = null;
                }
            } finally {
                if (lateCallbackTimedOut && pendingLateTunnelCallbacks.has(resources)) {
                    // The late callback did not finish in time: cleanup takes
                    // over stopping the tunnel and restoring console.error.
                    finishPendingLateTunnel(resources);
                    restoreConsoleError(resources);
                }
            }
        })();

        const drivers = Array.from(resources.activeDrivers);
        resources.activeDrivers.clear();
        const driversCleanup = (async () => {
            await Promise.all(drivers.map(async (driver) => {
                try {
                    await quitDriver(driver);
                } catch (caught) {
                    errors.push(caught);
                }
            }));
        })();

        const serverCleanup = (async () => {
            const currentServer = resources.server;
            resources.server = null;
            if (!currentServer) {
                return;
            }
            try {
                await stopTestServer(currentServer);
            } catch (caught) {
                errors.push(caught);
            }
        })();

        await Promise.all([tunnelCleanup, driversCleanup, serverCleanup]);

        const allErrors = [...getStateErrors(state), ...errors];
        if (allErrors.length === 1) {
            throw allErrors[0];
        }
        if (allErrors.length > 1) {
            throw new AggregateError(allErrors, 'BrowserStack cleanup failed');
        }
    };

    const cleanupPromise = runCleanup().finally(() => {
        if (!pendingLateTunnelCallbacks.has(resources)) {
            restoreConsoleError(resources);
        }
    });
    resources.cleanupPromise = cleanupPromise;
    return cleanupPromise;
};

type SignalHandler = () => void;

/**
 * Installs one-shot SIGINT and SIGTERM handlers which stop the run, clean up
 * resources, and exit with a non-zero code after bounded cleanup.
 *
 * @param resources Shared run resources.
 * @param onCleanupError Optional callback for cleanup failures.
 * @returns Function which removes the handlers.
 */
export const installShutdownSignalHandlers = (
    resources: RunResources,
    onCleanupError?: (caught: unknown) => void,
): (() => void) => {
    let handled = false;
    const signals: readonly NodeJS.Signals[] = ['SIGINT', 'SIGTERM'];
    const handlers = new Map<NodeJS.Signals, SignalHandler>();
    const reportError = onCleanupError ?? ((caught: unknown) => {
        const message = getErrorMessage(caught);
        process.stderr.write(`BrowserStack signal cleanup failed: ${message}\n`);
    });

    signals.forEach((signal) => {
        const handler = () => {
            if (handled) {
                return;
            }
            handled = true;
            process.exitCode = 1;
            requestShutdown(resources);
            const hardExitTimer = setTimeout(() => {
                process.exit(1);
            }, WATCHDOG_HARD_EXIT_MS);
            cleanupResources(resources)
                .catch(reportError)
                .finally(() => {
                    clearTimeout(hardExitTimer);
                    process.exit(1);
                });
        };
        handlers.set(signal, handler);
        process.once(signal, handler);
    });

    return () => {
        handlers.forEach((handler, signal) => {
            process.removeListener(signal, handler);
        });
        handlers.clear();
    };
};

/**
 * Starts a one-shot watchdog timer.
 *
 * @param timeoutMs Watchdog timeout.
 * @param onTimeout Called once on timeout.
 * @returns Cancel function.
 */
export const startWatchdog = (
    timeoutMs: number,
    onTimeout: () => Promise<void> | void,
): (() => void) => {
    let fired = false;
    const timer = setTimeout(() => {
        if (fired) {
            return;
        }
        fired = true;
        Promise.resolve(onTimeout()).catch((caught) => {
            const message = getErrorMessage(caught);
            process.stderr.write(`BrowserStack watchdog callback failed: ${message}\n`);
        });
    }, timeoutMs);
    return () => {
        clearTimeout(timer);
    };
};
