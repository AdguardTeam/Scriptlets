/* eslint-disable no-console */
import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Local } from 'browserstack-local';
import { Builder, type ThenableWebDriver, type WebDriver } from 'selenium-webdriver';
import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import {
    BROWSERSTACK_TARGETS,
    TUNNEL_START_TIMEOUT_MS,
    TUNNEL_STOP_TIMEOUT_MS,
    WATCHDOG_HARD_EXIT_MS,
} from '../../tools/browserstack/config';
import {
    RUN_MODE,
    STATUS,
    getReportFileName,
    type Status,
} from '../../tools/browserstack/constants';
import {
    cleanupResources,
    createCapabilities,
    createDriverFactory,
    getTestFiles,
    installShutdownSignalHandlers,
    requestShutdown,
    startTunnel,
    startWatchdog,
    stopTunnelWithTimeout,
    BROWSERSTACK_HUB_URL,
    type RunResources,
} from '../../tools/browserstack/resources';
import {
    assertRunPassed,
    buildRunSummary,
    formatRunReport,
    formatTargetReport,
    getInitialFullTimeouts,
    writeRunReport,
} from '../../tools/browserstack/results';
import { runTarget, runTargets } from '../../tools/browserstack/runner';
import {
    BrowserStackShutdownError,
    BrowserStackTunnelError,
    BrowserStackTunnelTimeoutError,
} from '../../tools/browserstack/scheduler';
import { type DriverFactory, type RunReport, type TargetReport } from '../../tools/browserstack/types';

const credentials = {
    user: 'user-secret-123',
    key: 'key-secret-456',
};

const createResources = (): RunResources => ({
    activeDrivers: new Set(),
    server: null,
    tunnel: null,
    tunnelStartPromise: null,
    pendingTunnelProcess: null,
    cleanupPromise: null,
    shuttingDown: false,
});

const createFakeTunnel = (options: {
    pid?: number;
    start?: (opts: unknown, callback: (error?: Error) => void) => void;
    stop?: (callback: (error?: Error) => void) => void;
    isRunning?: () => boolean;
} = {}) => {
    const start = vi.fn(options.start ?? ((_opts, callback) => callback()));
    const stop = vi.fn(options.stop ?? ((callback) => callback()));
    const isRunning = vi.fn(options.isRunning ?? (() => true));
    const local = {
        start,
        stop,
        isRunning,
        pid: options.pid,
        retriesLeft: 5,
    } as unknown as Local;
    return {
        local,
        start,
        stop,
        isRunning,
    };
};

const createTargetReport = (
    target = BROWSERSTACK_TARGETS[0],
    status: Status = STATUS.PASSED,
): TargetReport => {
    const accepted = status === STATUS.PASSED || status === STATUS.SKIPPED;
    let itemStatus: Status = STATUS.FAILED;
    if (status === STATUS.PASSED) {
        itemStatus = STATUS.PASSED;
    } else if (status === STATUS.SKIPPED) {
        itemStatus = STATUS.SKIPPED;
    }
    let testSummary = { passed: 0, failed: 1, skipped: 0 };
    if (itemStatus === STATUS.PASSED) {
        testSummary = { passed: 1, failed: 0, skipped: 0 };
    } else if (itemStatus === STATUS.SKIPPED) {
        testSummary = { passed: 0, failed: 0, skipped: 1 };
    }
    const skipReason = itemStatus === STATUS.SKIPPED ? 'skipped reason' : null;
    return {
        target,
        status,
        sessionIds: ['session-1'],
        actualBrowserVersion: '131.0',
        attempts: 1,
        durationMs: 1000,
        pages: [{
            fileName: 'helpers-noop.html',
            status,
            modules: [{
                name: 'module',
                status: itemStatus === STATUS.SKIPPED ? STATUS.PASSED : itemStatus,
                runtime: 1,
                errors: [],
            }],
            tests: {
                test: {
                    name: 'test',
                    fullName: ['module', 'test'],
                    status: itemStatus,
                    runtime: 1,
                    errors: [],
                    skipReason,
                },
            },
            summary: testSummary,
            skipReason,
            error: accepted
                ? null
                : `Failed for ${credentials.user} ${credentials.key}`,
        }],
        summary: {
            pages: {
                passed: status === STATUS.PASSED ? 1 : 0,
                failed: status === STATUS.PASSED || status === STATUS.SKIPPED ? 0 : 1,
                skipped: status === STATUS.SKIPPED ? 1 : 0,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            tests: testSummary,
        },
        error: accepted
            ? null
            : `Target failed for ${credentials.user} ${credentials.key}`,
    };
};

const originalExitCode = process.exitCode;

const tempDirs: string[] = [];

const makeTempDir = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserstack-resources-'));
    tempDirs.push(dir);
    return dir;
};

const makeFakeBinary = (scriptBody: string): string => {
    const dir = makeTempDir();
    const scriptPath = path.join(dir, 'browserstack-local-fake.sh');
    fs.writeFileSync(scriptPath, `#!/bin/sh\n${scriptBody}\n`, { mode: 0o755 });
    fs.chmodSync(scriptPath, 0o755);
    return scriptPath;
};

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    process.exitCode = originalExitCode;
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir) {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }
});

describe('BrowserStack resources', () => {
    it('starts the tunnel with retry and requires a running state', async () => {
        const successful = createFakeTunnel({
            start: (_opts, callback) => {
                if (successful.start.mock.calls.length === 1) {
                    callback(new Error('temporary failure with key-secret-456'));
                } else {
                    callback();
                }
            },
            isRunning: () => successful.start.mock.calls.length >= 2,
        });
        const resources = createResources();
        await startTunnel(successful.local, credentials.key, 'local-id', resources);

        expect(successful.start).toHaveBeenCalledTimes(2);
        expect(successful.start.mock.calls[0][0]).toEqual({
            key: credentials.key,
            localIdentifier: 'local-id',
            forceLocal: true,
        });
        expect(resources.tunnel).toBe(successful.local);
        expect(resources.tunnelStartPromise).toBeNull();

        const notRunning = createFakeTunnel({
            isRunning: () => false,
        });
        const notRunningResources = createResources();
        let caught: unknown;
        try {
            await startTunnel(notRunning.local, credentials.key, 'local-2', notRunningResources);
        } catch (error) {
            caught = error;
        }
        expect(caught).toBeInstanceOf(Error);
        expect((caught as Error).message).toMatch(/not running/);
        expect(notRunning.start).toHaveBeenCalledTimes(3);
        expect(notRunningResources.tunnelStartPromise).toBeNull();
    });

    it('rejects an empty test directory or a missing smoke page', () => {
        const emptyDir = makeTempDir();
        expect(() => getTestFiles(emptyDir)).toThrow(/No HTML test files/);

        const missingSmokeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserstack-smoke-'));
        tempDirs.push(missingSmokeDir);
        fs.writeFileSync(path.join(missingSmokeDir, 'a.html'), '');
        fs.writeFileSync(path.join(missingSmokeDir, 'notes.txt'), '');
        expect(() => getTestFiles(missingSmokeDir)).toThrow(/helpers-noop\.html/);

        const validDir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserstack-valid-'));
        tempDirs.push(validDir);
        ['b.html', 'a.html', 'helpers-noop.html', 'readme.txt'].forEach((name) => {
            fs.writeFileSync(path.join(validDir, name), '');
        });
        expect(getTestFiles(validDir)).toEqual(['a.html', 'b.html', 'helpers-noop.html']);
        expect(() => getTestFiles(path.join(validDir, 'missing'))).toThrow(/does not exist/);
    });

    it('times out a hung tunnel start once, disables retries, and kills a late process', async () => {
        vi.useFakeTimers();
        try {
            const kill = vi.fn();
            const lateProcess = Object.assign(Object.create(ChildProcess.prototype), {
                exitCode: null,
                signalCode: null,
                kill,
            }) as ChildProcess;
            const savedCallback: { callback: ((error?: Error) => void) | null } = {
                callback: null,
            };
            const tunnel = createFakeTunnel({
                start: (_options, callback) => {
                    savedCallback.callback = callback;
                },
            });
            const resources = createResources();
            const startPromise = startTunnel(
                tunnel.local,
                credentials.key,
                'local-timeout',
                resources,
            );
            const outcome = startPromise.then(
                () => new Error('startTunnel resolved unexpectedly'),
                (error: unknown) => error,
            );

            (tunnel.local as unknown as { tunnel: ChildProcess }).tunnel = lateProcess;
            await vi.advanceTimersByTimeAsync(TUNNEL_START_TIMEOUT_MS);
            const caught = await outcome;
            expect(caught).toBeInstanceOf(BrowserStackTunnelTimeoutError);
            expect(caught).toBeInstanceOf(BrowserStackTunnelError);
            expect((caught as Error).message).toMatch(
                new RegExp(`Timed out starting BrowserStack Local tunnel after ${TUNNEL_START_TIMEOUT_MS} ms`),
            );
            expect(tunnel.start).toHaveBeenCalledTimes(1);
            expect((tunnel.local as unknown as { retriesLeft: number }).retriesLeft).toBe(0);
            expect(kill).toHaveBeenCalledWith('SIGKILL');
            expect(resources.pendingTunnelProcess).toBeNull();
            expect(vi.getTimerCount()).toBe(0);
            expect(resources.tunnelStartPromise).toBeNull();
            if (savedCallback.callback) {
                savedCallback.callback(new Error('late callback'));
            }
            await cleanupResources(resources);
            expect(resources.tunnel).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it('redacts the access key from console.error during the tunnel start and late callback', async () => {
        vi.useFakeTimers();
        const originalError = console.error;
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            const savedCallback: { callback: ((error?: Error) => void) | null } = {
                callback: null,
            };
            const tunnel = createFakeTunnel({
                start: (_options, callback) => {
                    savedCallback.callback = callback;
                    console.error(
                        'Error while trying to execute binary',
                        new Error(`Command failed: local --key ${credentials.key}`),
                    );
                },
            });
            const resources = createResources();
            const startPromise = startTunnel(
                tunnel.local,
                credentials.key,
                'local-redact',
                resources,
            );
            const outcome = startPromise.then(
                () => new Error('startTunnel resolved unexpectedly'),
                (error: unknown) => error,
            );

            await vi.advanceTimersByTimeAsync(TUNNEL_START_TIMEOUT_MS);
            await outcome;
            expect(consoleError).toHaveBeenCalled();
            expect(consoleError.mock.calls.flat().join('\n')).not.toContain(credentials.key);
            expect(consoleError.mock.calls.flat().join('\n')).toContain('[REDACTED]');
            expect(console.error).not.toBe(consoleError);

            const lateError = new Error(`late failure --key ${credentials.key}`);
            console.error('Error while trying to execute binary', lateError);
            if (savedCallback.callback) {
                savedCallback.callback(lateError);
            }

            const output = consoleError.mock.calls.flat().join('\n');
            expect(output).not.toContain(credentials.key);
            expect(output).toContain('[REDACTED]');
            expect(console.error).toBe(consoleError);
            expect(consoleError).not.toBe(originalError);
        } finally {
            vi.useRealTimers();
        }
    });

    it('redacts the access key from a failed fake browserstack-local binary', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const local = new Local();
        const tempDir = makeTempDir();
        (local as unknown as { retriesLeft: number }).retriesLeft = 0;
        (local as unknown as { logfile: string }).logfile = path.join(tempDir, 'local.log');
        const fakeBinary = makeFakeBinary([
            'echo \'{"state":"error","message":{"message":"fake failure"}}\'',
            'exit 7',
        ].join('\n'));
        (local as unknown as { getBinaryPath: (cb: (binaryPath: string) => void) => void })
            .getBinaryPath = (cb) => cb(fakeBinary);
        const resources = createResources();

        await expect(startTunnel(
            local,
            credentials.key,
            'local-fake-binary',
            resources,
        )).rejects.toThrow(/BrowserStack Local failed to start/);

        expect(console.error).toBe(consoleError);
        const output = consoleError.mock.calls.flat().join('\n');
        expect(output).toContain('[REDACTED]');
        expect(output).not.toContain(credentials.key);
    });

    it('bounds cleanup when a late tunnel callback never arrives and restores console.error', async () => {
        vi.useFakeTimers();
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            const tunnel = createFakeTunnel({
                pid: 1234,
                start: () => {
                    console.error(`Command failed: local --key ${credentials.key}`);
                },
            });
            const resources = createResources();
            const startPromise = startTunnel(
                tunnel.local,
                credentials.key,
                'local-never-arrives',
                resources,
            );
            const outcome = startPromise.then(
                () => new Error('startTunnel resolved unexpectedly'),
                (error: unknown) => error,
            );

            await vi.advanceTimersByTimeAsync(TUNNEL_START_TIMEOUT_MS);
            expect(await outcome).toBeInstanceOf(BrowserStackTunnelTimeoutError);
            expect(console.error).not.toBe(consoleError);

            const cleanupPromise = cleanupResources(resources);
            await Promise.resolve();
            expect(tunnel.stop).not.toHaveBeenCalled();
            expect(console.error).not.toBe(consoleError);
            console.error(`Still waiting --key ${credentials.key}`);
            expect(consoleError.mock.calls.flat().join('\n')).not.toContain(credentials.key);
            expect(consoleError.mock.calls.flat().join('\n')).toContain('[REDACTED]');

            await vi.advanceTimersByTimeAsync(TUNNEL_STOP_TIMEOUT_MS);
            await cleanupPromise;
            expect(tunnel.stop).toHaveBeenCalledTimes(1);
            expect(console.error).toBe(consoleError);
            expect(resources.tunnel).toBeNull();
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('stops a tunnel which connects from a delayed fake binary while cleanup waits', async () => {
        vi.useFakeTimers();
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            const local = new Local();
            const tempDir = makeTempDir();
            (local as unknown as { logfile: string }).logfile = path.join(tempDir, 'local.log');
            const saved: { binaryPath: ((binaryPath: string) => void) | null } = {
                binaryPath: null,
            };
            (local as unknown as { getBinaryPath: (cb: (binaryPath: string) => void) => void })
                .getBinaryPath = (cb) => {
                    saved.binaryPath = cb;
                };
            const stopCallback: { callback: (() => void) | null } = { callback: null };
            const stop = vi.fn((callback: () => void) => {
                stopCallback.callback = callback;
            });
            (local as unknown as { stop: typeof stop }).stop = stop;
            const fakeBinary = makeFakeBinary('echo \'{"state":"connected","pid":424242}\'');
            const resources = createResources();
            const startPromise = startTunnel(
                local,
                credentials.key,
                'local-late-connect',
                resources,
            );
            const outcome = startPromise.then(
                () => new Error('startTunnel resolved unexpectedly'),
                (error: unknown) => error,
            );

            await vi.advanceTimersByTimeAsync(TUNNEL_START_TIMEOUT_MS);
            expect(await outcome).toBeInstanceOf(BrowserStackTunnelTimeoutError);
            vi.useRealTimers();

            const cleanupPromise = cleanupResources(resources);
            expect(console.error).not.toBe(consoleError);
            expect(resources.tunnel).toBe(local);

            if (saved.binaryPath) {
                saved.binaryPath(fakeBinary);
            }
            await vi.waitFor(() => {
                expect(stop).toHaveBeenCalledTimes(1);
            }, { timeout: 5000 });
            expect(console.error).not.toBe(consoleError);
            if (stopCallback.callback) {
                stopCallback.callback();
            }
            await cleanupPromise;
            expect(stop).toHaveBeenCalledTimes(1);
            expect(console.error).toBe(consoleError);
            expect(resources.tunnel).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it('preserves a late tunnel stop failure for cleanup and retries stop', async () => {
        vi.useFakeTimers();
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            const savedCallback: { callback: ((error?: Error) => void) | null } = {
                callback: null,
            };
            let stopCalls = 0;
            const tunnel = createFakeTunnel({
                pid: 1234,
                start: (_options, callback) => {
                    savedCallback.callback = callback;
                },
                stop: (callback) => {
                    stopCalls += 1;
                    if (stopCalls === 1) {
                        callback(new Error('late stop failed'));
                    } else {
                        callback();
                    }
                },
            });
            const resources = createResources();
            const startPromise = startTunnel(
                tunnel.local,
                credentials.key,
                'local-late-stop-failure',
                resources,
            );
            const outcome = startPromise.then(
                () => new Error('startTunnel resolved unexpectedly'),
                (error: unknown) => error,
            );

            await vi.advanceTimersByTimeAsync(TUNNEL_START_TIMEOUT_MS);
            expect(await outcome).toBeInstanceOf(BrowserStackTunnelTimeoutError);
            const cleanupPromise = cleanupResources(resources);
            const cleanupOutcome = cleanupPromise.then(
                () => new Error('cleanup resolved unexpectedly'),
                (error: unknown) => error,
            );
            if (savedCallback.callback) {
                savedCallback.callback();
            }

            const caught = await cleanupOutcome;
            expect(caught).toBeInstanceOf(BrowserStackTunnelError);
            expect((caught as Error).message).toMatch(/late stop failed/);
            expect(tunnel.stop).toHaveBeenCalledTimes(2);
            expect(resources.tunnel).toBeNull();
            expect(console.error).toBe(consoleError);
        } finally {
            vi.useRealTimers();
        }
    });

    it('installs one-shot SIGINT and SIGTERM handlers that clean up and exit non-zero', async () => {
        vi.useFakeTimers();
        process.exitCode = 0;
        const driver = {
            quit: vi.fn(async () => {}),
        } as unknown as WebDriver;
        const resources = createResources();
        resources.activeDrivers.add(driver);
        const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
        const once = vi.spyOn(process, 'once').mockImplementation((() => process) as never);
        const removeListener = vi.spyOn(process, 'removeListener')
            .mockImplementation((() => process) as never);

        const remove = installShutdownSignalHandlers(resources);
        expect(once).toHaveBeenCalledTimes(2);
        const sigint = once.mock.calls.find(([signal]) => signal === 'SIGINT')?.[1] as (() => void);
        const sigterm = once.mock.calls.find(([signal]) => signal === 'SIGTERM')?.[1] as (() => void);
        expect(sigint).toBeTypeOf('function');
        expect(sigterm).toBeTypeOf('function');

        sigint();
        sigint();
        sigterm();
        expect(resources.shuttingDown).toBe(true);
        expect(resources.cleanupPromise).not.toBeNull();
        expect(process.exitCode).toBe(1);
        expect(exit).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(0);
        expect(driver.quit).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledWith(1);
        expect(vi.getTimerCount()).toBe(0);

        remove();
        expect(removeListener).toHaveBeenCalledWith('SIGINT', sigint);
        expect(removeListener).toHaveBeenCalledWith('SIGTERM', sigterm);
    });

    it('forces signal exit when cleanup does not finish within the hard-exit timeout', async () => {
        vi.useFakeTimers();
        const driver = {
            quit: vi.fn(() => new Promise<void>(() => {})),
        } as unknown as WebDriver;
        const resources = createResources();
        resources.activeDrivers.add(driver);
        const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
        const once = vi.spyOn(process, 'once').mockImplementation((() => process) as never);
        vi.spyOn(process, 'removeListener').mockImplementation((() => process) as never);

        const remove = installShutdownSignalHandlers(resources);
        const sigint = once.mock.calls.find(([signal]) => signal === 'SIGINT')?.[1] as (() => void);
        sigint();
        expect(resources.shuttingDown).toBe(true);
        expect(process.exitCode).toBe(1);

        await vi.advanceTimersByTimeAsync(WATCHDOG_HARD_EXIT_MS - 1);
        expect(exit).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(exit).toHaveBeenCalledWith(1);
        remove();
    });

    it('bounds tunnel shutdown by ten seconds', async () => {
        vi.useFakeTimers();
        const tunnel = createFakeTunnel({
            pid: 999999,
            stop: () => {
                // Never invokes the callback: simulates a hung tunnel stop.
            },
        });
        const stopPromise = stopTunnelWithTimeout(tunnel.local);
        const rejection = expect(stopPromise).rejects.toThrow(
            new RegExp(`Timed out stopping BrowserStack Local tunnel after ${TUNNEL_STOP_TIMEOUT_MS} ms`),
        );
        await vi.advanceTimersByTimeAsync(TUNNEL_STOP_TIMEOUT_MS - 1);
        await vi.advanceTimersByTimeAsync(1);
        await rejection;
        expect(tunnel.stop).toHaveBeenCalledTimes(1);

        const noPid = createFakeTunnel({
            stop: () => {
                throw new Error('stop must not be called without pid');
            },
        });
        await expect(stopTunnelWithTimeout(noPid.local)).resolves.toBeUndefined();
        expect(noPid.stop).not.toHaveBeenCalled();
    });

    it('closes drivers server and tunnel after success and failure', async () => {
        const driver = {
            quit: vi.fn(async () => {}),
        } as unknown as WebDriver;
        const closeServer = vi.fn((callback: () => void) => callback());
        const server = {
            close: closeServer,
        } as unknown as http.Server;
        const tunnel = createFakeTunnel({ pid: 1234 });
        const resources = createResources();
        resources.activeDrivers.add(driver);
        resources.server = server;
        resources.tunnel = tunnel.local;

        await cleanupResources(resources);
        expect(driver.quit).toHaveBeenCalledTimes(1);
        expect(closeServer).toHaveBeenCalledTimes(1);
        expect(tunnel.stop).toHaveBeenCalledTimes(1);
        expect(resources.cleanupPromise).not.toBeNull();

        await cleanupResources(resources);
        expect(driver.quit).toHaveBeenCalledTimes(1);
        expect(closeServer).toHaveBeenCalledTimes(1);
        expect(tunnel.stop).toHaveBeenCalledTimes(1);

        const primaryError = new Error('primary failure');
        const failingDriver = {
            quit: vi.fn(async () => {
                throw new Error('driver quit failed');
            }),
        } as unknown as WebDriver;
        const failingServer = {
            close: vi.fn(() => {
                throw new Error('server close failed');
            }),
        } as unknown as http.Server;
        const failingResources = createResources();
        failingResources.activeDrivers.add(failingDriver);
        failingResources.server = failingServer;

        let cleanupError: unknown;
        try {
            await cleanupResources(failingResources, primaryError);
        } catch (error) {
            cleanupError = error;
        }
        expect(cleanupError).toBeInstanceOf(AggregateError);
        const aggregated = (cleanupError as AggregateError).errors;
        expect(aggregated).toContain(primaryError);
        expect(aggregated).toHaveLength(3);
    });

    it('fires the watchdog with cleanup and stops it after normal completion', async () => {
        vi.useFakeTimers();
        const onTimeout = vi.fn(() => Promise.resolve());
        const cancel = startWatchdog(1000, onTimeout);
        await vi.advanceTimersByTimeAsync(999);
        expect(onTimeout).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(onTimeout).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1000);
        expect(onTimeout).toHaveBeenCalledTimes(1);
        cancel();

        const cancelled = vi.fn();
        const cancelEarly = startWatchdog(1000, cancelled);
        cancelEarly();
        await vi.advanceTimersByTimeAsync(2000);
        expect(cancelled).not.toHaveBeenCalled();
    });

    it('terminates a pending tunnel process and disables library retries', async () => {
        const local = new Local();
        const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
            stdio: 'ignore',
        });
        const savedCallback: { callback: ((error?: Error) => void) | null } = {
            callback: null,
        };
        const start = vi.fn((_options: unknown, callback: (error?: Error) => void) => {
            savedCallback.callback = callback;
        });
        (local as unknown as { start: typeof start }).start = start;
        (local as unknown as { tunnel?: unknown }).tunnel = child;
        const resources = createResources();
        try {
            const startPromise = startTunnel(local, credentials.key, 'local-pending', resources);
            expect(start).toHaveBeenCalledTimes(1);
            expect(resources.pendingTunnelProcess).toBe(child);

            const cleanupPromise = cleanupResources(resources);
            await expect(cleanupPromise).resolves.toBeUndefined();
            expect(child.signalCode).toBe('SIGKILL');
            expect((local as unknown as { retriesLeft: number }).retriesLeft).toBe(0);
            expect(start).toHaveBeenCalledTimes(1);
            expect(resources.pendingTunnelProcess).toBeNull();

            const startFailure = expect(startPromise).rejects.toThrow(/killed/);
            if (savedCallback.callback) {
                savedCallback.callback(new Error('killed'));
            }
            await startFailure;
            expect(start).toHaveBeenCalledTimes(1);
        } finally {
            if (child.exitCode === null && child.signalCode === null) {
                child.kill('SIGKILL');
            }
        }
    });

    it('stops queued targets new drivers and retries after shutdown', async () => {
        const shutdownResources = createResources();
        requestShutdown(shutdownResources);
        expect(shutdownResources.shuttingDown).toBe(true);
        const factory = createDriverFactory(
            credentials,
            'local-id',
            'build-name',
            shutdownResources,
        );
        await expect(factory(BROWSERSTACK_TARGETS[0])).rejects.toBeInstanceOf(
            BrowserStackShutdownError,
        );

        const tunnel = createFakeTunnel();
        await expect(startTunnel(
            tunnel.local,
            credentials.key,
            'local-id',
            shutdownResources,
        )).rejects.toBeInstanceOf(BrowserStackShutdownError);
        expect(tunnel.start).not.toHaveBeenCalled();

        const retryResources = createResources();
        const retryTunnel = createFakeTunnel({
            start: (_opts, callback) => {
                callback(new Error('tunnel failed'));
                retryResources.shuttingDown = true;
            },
        });
        await expect(startTunnel(
            retryTunnel.local,
            credentials.key,
            'local-id',
            retryResources,
        )).rejects.toThrow(/tunnel failed/);
        expect(retryTunnel.start).toHaveBeenCalledTimes(1);

        const targets = BROWSERSTACK_TARGETS.slice(0, 3);
        const createDriver = vi.fn();
        const results: TargetReport[] = [];
        const reports = await runTargets(
            targets,
            ['helpers-noop.html'],
            'http://127.0.0.1:1234',
            createDriver as unknown as DriverFactory,
            1,
            (result) => {
                results.push(result);
            },
            () => false,
        );
        expect(createDriver).not.toHaveBeenCalled();
        expect(reports).toHaveLength(3);
        reports.forEach((report) => {
            expect(report.status).toBe(STATUS.NOT_RUN);
            expect(report.attempts).toBe(0);
            expect(report.pages).toHaveLength(1);
            expect(report.pages[0]).toEqual({
                fileName: 'helpers-noop.html',
                status: STATUS.NOT_RUN,
                modules: [],
                tests: {},
                summary: { passed: 0, failed: 0, skipped: 0 },
                skipReason: null,
                error: null,
            });
            expect(report.summary).toEqual({
                pages: {
                    passed: 0,
                    failed: 0,
                    skipped: 0,
                    infra: 0,
                    timeout: 0,
                    notRun: 1,
                },
                tests: { passed: 0, failed: 0, skipped: 0 },
            });
            expect(report.error).toMatch(/shut down/);
        });
        expect(results).toHaveLength(3);

        const singleResult = await runTarget(
            targets[0],
            ['helpers-noop.html'],
            'http://127.0.0.1:1234',
            createDriver as unknown as DriverFactory,
            () => false,
        );
        expect(createDriver).not.toHaveBeenCalled();
        expect(singleResult.attempts).toBe(0);
        expect(singleResult.status).toBe(STATUS.NOT_RUN);
        expect(singleResult.pages).toHaveLength(1);
        expect(singleResult.pages[0].status).toBe(STATUS.NOT_RUN);
        expect(singleResult.pages[0].error).toBeNull();
        expect(singleResult.summary.pages.notRun).toBe(1);
        expect(singleResult.error).toMatch(/shut down/);
    });

    it('creates local capabilities with unique build metadata', async () => {
        expect(BROWSERSTACK_HUB_URL).toBe('https://hub.browserstack.com/wd/hub');
        const target = BROWSERSTACK_TARGETS.find((item) => item.id === 'edge-80');
        expect(target).toBeDefined();
        if (!target) {
            return;
        }
        const capabilities = createCapabilities(
            target,
            credentials,
            'scriptlets-one',
            'Scriptlets smoke one',
        );
        expect(capabilities).toEqual({
            browserName: target.browserName,
            browserVersion: target.browserVersion,
            'bstack:options': {
                os: target.os,
                osVersion: target.osVersion,
                projectName: 'Scriptlets',
                buildName: 'Scriptlets smoke one',
                sessionName: `${target.id} Scriptlets`,
                local: true,
                localIdentifier: 'scriptlets-one',
                userName: credentials.user,
                accessKey: credentials.key,
                debug: true,
            },
        });
        expect(capabilities).not.toHaveProperty('browserstack.selenium_version');
        expect((capabilities['bstack:options'] as Record<string, unknown>))
            .not.toHaveProperty('seleniumVersion');

        const other = createCapabilities(
            BROWSERSTACK_TARGETS[0],
            credentials,
            'scriptlets-two',
            'Scriptlets smoke two',
        );
        expect(other['bstack:options']).not.toEqual(capabilities['bstack:options']);

        const fakeDriver = {
            quit: vi.fn(async () => {}),
        } as unknown as WebDriver;
        const usingServer = vi.spyOn(Builder.prototype, 'usingServer');
        const withCapabilities = vi.spyOn(Builder.prototype, 'withCapabilities');
        const build = vi.spyOn(Builder.prototype, 'build').mockResolvedValue(
            fakeDriver as unknown as ThenableWebDriver,
        );
        const resources = createResources();
        const factory = createDriverFactory(
            credentials,
            'scriptlets-one',
            'Scriptlets smoke one',
            resources,
        );
        const session = await factory(BROWSERSTACK_TARGETS[0]);
        expect(usingServer).toHaveBeenCalledWith(BROWSERSTACK_HUB_URL);
        expect(withCapabilities).toHaveBeenCalledWith(createCapabilities(
            BROWSERSTACK_TARGETS[0],
            credentials,
            'scriptlets-one',
            'Scriptlets smoke one',
        ));
        expect(build).toHaveBeenCalledTimes(1);
        expect(session.driver).toBe(fakeDriver);
        expect(resources.activeDrivers.has(fakeDriver)).toBe(true);
        await session.close();
        await session.close();
        expect(resources.activeDrivers.has(fakeDriver)).toBe(false);
        expect(fakeDriver.quit).toHaveBeenCalledTimes(1);
    });

    it('removes a driver from activeDrivers even when close fails and cleanup does not retry quit', async () => {
        const quitError = new Error('quit failed');
        const secondQuitError = new Error('unexpected second quit');
        const fakeDriver = {
            quit: vi.fn()
                .mockRejectedValueOnce(quitError)
                .mockRejectedValueOnce(secondQuitError),
        } as unknown as WebDriver;
        vi.spyOn(Builder.prototype, 'build').mockResolvedValue(
            fakeDriver as unknown as ThenableWebDriver,
        );
        const resources = createResources();
        const factory = createDriverFactory(
            credentials,
            'scriptlets-close-failure',
            'Scriptlets smoke close failure',
            resources,
        );
        const session = await factory(BROWSERSTACK_TARGETS[0]);

        await expect(session.close()).rejects.toBe(quitError);
        expect(resources.activeDrivers.has(fakeDriver)).toBe(false);

        await expect(cleanupResources(resources)).resolves.toBeUndefined();
        expect(fakeDriver.quit).toHaveBeenCalledTimes(1);
    });

    it('waits in cleanup for a quit started by close', async () => {
        let resolveQuit: () => void = () => undefined;
        const quit = vi.fn(() => new Promise<void>((resolve) => {
            resolveQuit = resolve;
        }));
        const fakeDriver = { quit } as unknown as WebDriver;
        vi.spyOn(Builder.prototype, 'build').mockResolvedValue(
            fakeDriver as unknown as ThenableWebDriver,
        );
        const resources = createResources();
        const factory = createDriverFactory(
            credentials,
            'scriptlets-shared-quit',
            'Scriptlets smoke shared quit',
            resources,
        );
        const session = await factory(BROWSERSTACK_TARGETS[0]);
        const closePromise = session.close();
        expect(quit).toHaveBeenCalledTimes(1);

        let cleanupSettled = false;
        const cleanupPromise = cleanupResources(resources).then(() => {
            cleanupSettled = true;
        });
        await Promise.resolve();
        await Promise.resolve();
        expect(cleanupSettled).toBe(false);

        resolveQuit();
        await Promise.all([closePromise, cleanupPromise]);
        expect(cleanupSettled).toBe(true);
        expect(quit).toHaveBeenCalledTimes(1);
        expect(resources.activeDrivers.has(fakeDriver)).toBe(false);
    });

    it('shares a quit started by cleanup with close', async () => {
        let resolveQuit: () => void = () => undefined;
        const quit = vi.fn(() => new Promise<void>((resolve) => {
            resolveQuit = resolve;
        }));
        const fakeDriver = { quit } as unknown as WebDriver;
        vi.spyOn(Builder.prototype, 'build').mockResolvedValue(
            fakeDriver as unknown as ThenableWebDriver,
        );
        const resources = createResources();
        const factory = createDriverFactory(
            credentials,
            'scriptlets-cleanup-quit',
            'Scriptlets smoke cleanup quit',
            resources,
        );
        const session = await factory(BROWSERSTACK_TARGETS[0]);
        const cleanupPromise = cleanupResources(resources);
        expect(quit).toHaveBeenCalledTimes(1);

        let closeSettled = false;
        const closePromise = session.close().then(() => {
            closeSettled = true;
        });
        await Promise.resolve();
        await Promise.resolve();
        expect(closeSettled).toBe(false);

        resolveQuit();
        await Promise.all([cleanupPromise, closePromise]);
        expect(closeSettled).toBe(true);
        expect(quit).toHaveBeenCalledTimes(1);
    });

    it('reports a clear error when the BrowserStack session limit is busy', async () => {
        const build = vi.spyOn(Builder.prototype, 'build').mockRejectedValueOnce(
            new Error('All parallel tests are currently in use, including the queued tests.'),
        );
        const resources = createResources();
        const factory = createDriverFactory(
            credentials,
            'scriptlets-busy',
            'Scriptlets smoke busy',
            resources,
        );

        await expect(factory(BROWSERSTACK_TARGETS[0])).rejects.toThrow(
            /BrowserStack session limit is busy for target chrome-latest/,
        );
        expect(build).toHaveBeenCalledTimes(1);
        expect(resources.activeDrivers.size).toBe(0);
    });

    it('redacts both credentials from target errors and formatted reports', async () => {
        const targetReport = createTargetReport(BROWSERSTACK_TARGETS[0], STATUS.FAILED);
        const runReport: RunReport = {
            mode: RUN_MODE.SMOKE,
            durationMs: 60000,
            pageCount: 10,
            concurrency: 1,
            targets: [targetReport],
            summary: buildRunSummary([targetReport]),
        };

        const targetText = formatTargetReport(targetReport, credentials);
        const runText = formatRunReport(runReport);
        expect(targetText).not.toContain(credentials.user);
        expect(targetText).not.toContain(credentials.key);
        expect(targetText).toContain('[REDACTED]');
        expect(targetText).toContain(targetReport.target.id);
        expect(targetText).toContain('helpers-noop.html');
        expect(runText).toContain('BrowserStack smoke run');
        expect(runText).not.toContain(targetReport.target.id);

        const outputDir = makeTempDir();
        await writeRunReport(runReport, outputDir, credentials);
        const reportPath = path.join(outputDir, getReportFileName(RUN_MODE.SMOKE));
        const raw = fs.readFileSync(reportPath, 'utf8');
        expect(raw).not.toContain(credentials.user);
        expect(raw).not.toContain(credentials.key);
        const parsed = JSON.parse(raw);
        expect(parsed.mode).toBe(RUN_MODE.SMOKE);
        expect(parsed).not.toHaveProperty('watchdog-minutes');
        expect(parsed).not.toHaveProperty('job-timeout-minutes');
        expect(() => assertRunPassed(runReport)).toThrow(/BrowserStack run failed/);

        const timeouts = getInitialFullTimeouts();
        expect(timeouts).toEqual({
            watchdogMinutes: 180,
            jobTimeoutMinutes: 210,
        });
        await writeRunReport(runReport, outputDir, credentials, timeouts);
        const withTimeouts = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        expect(withTimeouts['watchdog-minutes']).toBe(180);
        expect(withTimeouts['job-timeout-minutes']).toBe(210);
    });
});
