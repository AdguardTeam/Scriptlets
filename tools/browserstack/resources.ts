import { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { type Local } from 'browserstack-local';
import { Builder, type WebDriver } from 'selenium-webdriver';

import { stop as stopTestServer } from '../../tests/server';
import { MAX_ATTEMPTS, SMOKE_TEST_FILE, TUNNEL_STOP_TIMEOUT_MS } from './config';
import { BrowserStackShutdownError, BrowserStackTunnelError, withRetries } from './scheduler';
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
}

const cleanupStates = new WeakMap<RunResources, CleanupState>();

const getCleanupState = (resources: RunResources): CleanupState => {
    let state = cleanupStates.get(resources);
    if (!state) {
        state = { primaryErrors: [] };
        cleanupStates.set(resources, state);
    }
    return state;
};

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
    const driver = await builder.build();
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
    let closed = false;
    return {
        driver,
        async close(): Promise<void> {
            if (closed) {
                return;
            }
            closed = true;
            resources.activeDrivers.delete(driver);
            await driver.quit();
        },
    };
};

/**
 * Sanitizes a tunnel error message by hiding the access key.
 *
 * @param error Thrown error.
 * @param key BrowserStack access key.
 * @returns Sanitized message.
 */
const getTunnelErrorMessage = (error: unknown, key: string): string => {
    const message = error instanceof Error ? error.message : String(error);
    return key ? message.split(key).join('[REDACTED]') : message;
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
    const startPromise = withRetries(async (attempt) => {
        if (resources.shuttingDown) {
            throw new BrowserStackShutdownError(
                `Cannot start BrowserStack tunnel after shutdown (attempt ${attempt})`,
            );
        }
        await new Promise<void>((resolve, reject) => {
            let done = false;
            let capturedProcess: ChildProcess | null = null;
            const finishPending = () => {
                if (capturedProcess && resources.pendingTunnelProcess === capturedProcess) {
                    resources.pendingTunnelProcess = null;
                }
                done = true;
            };
            const callback = (error?: Error) => {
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
                    const pending: unknown = Reflect.get(tunnel, 'tunnel');
                    if (pending instanceof ChildProcess) {
                        capturedProcess = pending;
                        resources.pendingTunnelProcess = pending;
                    }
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
                const { primaryErrors } = state;
                if (primaryErrors.length === 1) {
                    return Promise.reject(primaryErrors[0]);
                }
                return Promise.reject(new AggregateError(
                    primaryErrors,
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
                state.primaryErrors.forEach((error) => {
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
        const deadline = Date.now() + TUNNEL_STOP_TIMEOUT_MS;
        const remaining = () => Math.max(0, deadline - Date.now());

        const tunnelCleanup = (async () => {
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
            try {
                await stopTunnelWithTimeout(tunnel, remaining());
            } catch (caught) {
                errors.push(caught);
            }
        })();

        const drivers = Array.from(resources.activeDrivers);
        resources.activeDrivers.clear();
        const driversCleanup = (async () => {
            await Promise.all(drivers.map(async (driver) => {
                try {
                    await driver.quit();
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

        const allErrors = [...state.primaryErrors, ...errors];
        if (allErrors.length === 1) {
            throw allErrors[0];
        }
        if (allErrors.length > 1) {
            throw new AggregateError(allErrors, 'BrowserStack cleanup failed');
        }
    };

    const cleanupPromise = runCleanup();
    resources.cleanupPromise = cleanupPromise;
    return cleanupPromise;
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
            const message = caught instanceof Error ? caught.message : String(caught);
            process.stderr.write(`BrowserStack watchdog callback failed: ${message}\n`);
        });
    }, timeoutMs);
    return () => {
        clearTimeout(timer);
    };
};
