import { spawn } from 'node:child_process';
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

import { BROWSERSTACK_TARGETS, TUNNEL_STOP_TIMEOUT_MS } from '../../tools/browserstack/config';
import {
    cleanupResources,
    createCapabilities,
    createDriverFactory,
    getTestFiles,
    requestShutdown,
    startTunnel,
    startWatchdog,
    stopTunnelWithTimeout,
    BROWSERSTACK_HUB_URL,
    type RunResources,
} from '../../tools/browserstack/resources';
import {
    assertRunPassed,
    formatRunReport,
    formatTargetReport,
    getInitialFullTimeouts,
    writeRunReport,
} from '../../tools/browserstack/results';
import { runTarget, runTargets } from '../../tools/browserstack/runner';
import { BrowserStackShutdownError } from '../../tools/browserstack/scheduler';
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
    status: 'passed' | 'failed' = 'passed',
): TargetReport => ({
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
            status: status === 'passed' ? 'passed' : 'failed',
            runtime: 1,
            errors: [],
        }],
        tests: {
            test: {
                name: 'test',
                status: status === 'passed' ? 'passed' : 'failed',
                runtime: 1,
                errors: [],
            },
        },
        error: status === 'passed'
            ? null
            : `Failed for ${credentials.user} ${credentials.key}`,
    }],
    error: status === 'passed'
        ? null
        : `Target failed for ${credentials.user} ${credentials.key}`,
});

const tempDirs: string[] = [];

const makeTempDir = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserstack-resources-'));
    tempDirs.push(dir);
    return dir;
};

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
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
            2,
            (result) => {
                results.push(result);
            },
            () => false,
        );
        expect(createDriver).not.toHaveBeenCalled();
        expect(reports).toHaveLength(3);
        reports.forEach((report) => {
            expect(report.status).toBe('failed');
            expect(report.attempts).toBe(0);
            expect(report.pages).toEqual([]);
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
        expect(singleResult.status).toBe('failed');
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

    it('redacts both credentials from target errors and formatted reports', async () => {
        const targetReport = createTargetReport(BROWSERSTACK_TARGETS[0], 'failed');
        const runReport: RunReport = {
            mode: 'smoke',
            durationMs: 60000,
            pageCount: 10,
            concurrency: 3,
            targets: [targetReport],
        };

        const targetText = formatTargetReport(targetReport, credentials);
        const runText = formatRunReport(runReport, credentials);
        [targetText, runText].forEach((text) => {
            expect(text).not.toContain(credentials.user);
            expect(text).not.toContain(credentials.key);
            expect(text).toContain('[REDACTED]');
        });
        expect(targetText).toContain(targetReport.target.id);
        expect(targetText).toContain('helpers-noop.html');
        expect(runText).toContain('BrowserStack smoke run');

        const outputDir = makeTempDir();
        await writeRunReport(runReport, outputDir, credentials);
        const reportPath = path.join(outputDir, 'browserstack-smoke.json');
        const raw = fs.readFileSync(reportPath, 'utf8');
        expect(raw).not.toContain(credentials.user);
        expect(raw).not.toContain(credentials.key);
        const parsed = JSON.parse(raw);
        expect(parsed.mode).toBe('smoke');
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
