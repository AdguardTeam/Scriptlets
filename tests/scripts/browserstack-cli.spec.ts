import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import { BROWSERSTACK_TARGETS, SMOKE_TEST_FILE, SMOKE_WATCHDOG_MINUTES } from '../../tools/browserstack/config';
import type * as ResourcesModule from '../../tools/browserstack/resources';
import { getInitialFullTimeouts } from '../../tools/browserstack/results';
import type * as ResultsModule from '../../tools/browserstack/results';
import type * as RunnerModule from '../../tools/browserstack/runner';
import type { DriverFactory, TargetReport } from '../../tools/browserstack/types';
import { server, start } from '../server';
import {
    cleanupResources,
    createDriverFactory,
    getTestFiles,
    requestShutdown,
    startTunnel,
    startWatchdog,
} from '../../tools/browserstack/resources';
import { runTargets } from '../../tools/browserstack/runner';
import { executeRun } from '../../tools/browserstack/index';

vi.mock('../../tests/server', () => ({
    server: { init: vi.fn() },
    start: vi.fn(),
    stop: vi.fn(),
}));

vi.mock('../../tools/browserstack/resources', async (importOriginal) => {
    const actual = await importOriginal<typeof ResourcesModule>();
    return {
        ...actual,
        getTestFiles: vi.fn(),
        startTunnel: vi.fn(),
        createDriverFactory: vi.fn(),
        cleanupResources: vi.fn(),
        requestShutdown: vi.fn(),
        startWatchdog: vi.fn(actual.startWatchdog),
    };
});

vi.mock('../../tools/browserstack/runner', async (importOriginal) => {
    const actual = await importOriginal<typeof RunnerModule>();
    return {
        ...actual,
        runTargets: vi.fn(),
    };
});

vi.mock('../../tools/browserstack/results', async (importOriginal) => {
    const actual = await importOriginal<typeof ResultsModule>();
    return {
        ...actual,
        getInitialFullTimeouts: vi.fn(actual.getInitialFullTimeouts),
    };
});

vi.mock('browserstack-local', () => ({
    Local: class Local {},
}));

const credentials = {
    user: 'user-secret',
    key: 'key-secret',
};

const originalEnv = {
    GITHUB_ACTIONS: process.env.GITHUB_ACTIONS,
    BROWSERSTACK_USER: process.env.BROWSERSTACK_USER,
    BROWSERSTACK_KEY: process.env.BROWSERSTACK_KEY,
};

const restoreEnvVar = (name: string, value: string | undefined): void => {
    if (value === undefined) {
        delete process.env[name];
    } else {
        process.env[name] = value;
    }
};

const tempDirs: string[] = [];
const makeTempDir = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserstack-cli-'));
    tempDirs.push(dir);
    return dir;
};

const makeTargetReport = (
    target: typeof BROWSERSTACK_TARGETS[number],
    status: 'passed' | 'failed',
    fileName: string,
): TargetReport => ({
    target,
    status,
    sessionIds: [`session-${target.id}`],
    actualBrowserVersion: target.browserVersion === 'latest' ? '131.0' : `${target.browserVersion}.0`,
    attempts: 1,
    durationMs: 100,
    pages: [{
        fileName,
        status,
        modules: [{
            name: 'module',
            status,
            runtime: 1,
            errors: [],
        }],
        tests: {
            test: {
                name: 'test',
                status,
                runtime: 1,
                errors: [],
            },
        },
        error: status === 'passed' ? null : 'QUnit test failed',
    }],
    error: status === 'passed' ? null : 'Target failed',
});

const defaultRunTargets: typeof runTargets = async (
    targets,
    files,
    _baseUrl,
    _createDriver,
    _concurrency,
    onTargetResult,
) => {
    const reports = targets.map((target) => makeTargetReport(
        target,
        'passed',
        files[0],
    ));
    reports.forEach((report) => {
        onTargetResult(report);
    });
    await new Promise((resolve) => {
        setTimeout(resolve, 10);
    });
    return reports;
};

beforeEach(() => {
    delete process.env.GITHUB_ACTIONS;
    process.env.BROWSERSTACK_USER = credentials.user;
    process.env.BROWSERSTACK_KEY = credentials.key;
    process.exitCode = undefined;

    vi.mocked(server.init).mockReturnValue({
        close: vi.fn((callback: () => void) => callback()),
    } as never);
    vi.mocked(start).mockResolvedValue(4567);
    vi.mocked(getTestFiles).mockReturnValue([
        'helpers-noop.html',
        'a.html',
        'b.html',
    ]);
    vi.mocked(startTunnel).mockResolvedValue(undefined);
    vi.mocked(createDriverFactory).mockReturnValue(vi.fn() as unknown as DriverFactory);
    vi.mocked(cleanupResources).mockResolvedValue(undefined);
    vi.mocked(requestShutdown).mockImplementation((resources) => {
        (resources as { shuttingDown: boolean }).shuttingDown = true;
    });
    vi.mocked(runTargets).mockImplementation(defaultRunTargets);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    restoreEnvVar('GITHUB_ACTIONS', originalEnv.GITHUB_ACTIONS);
    restoreEnvVar('BROWSERSTACK_USER', originalEnv.BROWSERSTACK_USER);
    restoreEnvVar('BROWSERSTACK_KEY', originalEnv.BROWSERSTACK_KEY);
    process.exitCode = undefined;
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir) {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }
});

describe('BrowserStack smoke CLI', () => {
    it('prints a warning and returns success for CI without secrets', async () => {
        process.env.GITHUB_ACTIONS = 'true';
        delete process.env.BROWSERSTACK_USER;
        delete process.env.BROWSERSTACK_KEY;
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

        const result = await executeRun({
            mode: 'smoke',
            concurrency: 3,
            outputDir: makeTempDir(),
        });

        expect(result).toBeNull();
        expect(log.mock.calls.flat().join('\n')).toMatch(/::warning::BrowserStack tests skipped/);
        expect(getTestFiles).not.toHaveBeenCalled();
        expect(startTunnel).not.toHaveBeenCalled();
        expect(createDriverFactory).not.toHaveBeenCalled();
        expect(runTargets).not.toHaveBeenCalled();
        expect(startWatchdog).not.toHaveBeenCalled();
        expect(server.init).not.toHaveBeenCalled();
    });

    it('throws before reading test files for local runs without secrets', async () => {
        delete process.env.GITHUB_ACTIONS;
        delete process.env.BROWSERSTACK_USER;
        delete process.env.BROWSERSTACK_KEY;
        vi.spyOn(console, 'log').mockImplementation(() => undefined);

        await expect(executeRun({
            mode: 'smoke',
            concurrency: 3,
            outputDir: makeTempDir(),
        })).rejects.toThrow(/Missing BrowserStack credentials/);

        expect(getTestFiles).not.toHaveBeenCalled();
        expect(startTunnel).not.toHaveBeenCalled();
        expect(createDriverFactory).not.toHaveBeenCalled();
        expect(runTargets).not.toHaveBeenCalled();
        expect(startWatchdog).not.toHaveBeenCalled();
        expect(server.init).not.toHaveBeenCalled();
    });

    it('runs only the smoke page in smoke mode', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const outputDir = makeTempDir();

        const report = await executeRun({
            mode: 'smoke',
            targetId: 'chrome-55',
            concurrency: 2,
            outputDir,
        });

        expect(report).not.toBeNull();
        expect(vi.mocked(runTargets)).toHaveBeenCalledTimes(1);
        const call = vi.mocked(runTargets).mock.calls[0];
        expect(call[0].map((target) => target.id)).toEqual(['chrome-55']);
        expect(call[1]).toEqual([SMOKE_TEST_FILE]);
        expect(call[2]).toBe('http://127.0.0.1:4567');
        expect(call[4]).toBe(2);
        expect(getTestFiles).toHaveBeenCalledTimes(1);
        expect(report?.pageCount).toBe(3);
    });

    it('starts the watchdog before server and tunnel startup', async () => {
        vi.useFakeTimers();
        let rejectStart: (error: Error) => void = () => undefined;
        const startPromise = new Promise<number>((_resolve, reject) => {
            rejectStart = reject;
        });
        vi.mocked(start).mockReturnValue(startPromise);
        const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        const runPromise = executeRun({
            mode: 'smoke',
            concurrency: 3,
            outputDir: makeTempDir(),
        });

        const watchdogOrder = vi.mocked(startWatchdog).mock.invocationCallOrder[0];
        const serverOrder = vi.mocked(server.init).mock.invocationCallOrder[0];
        const startOrder = vi.mocked(start).mock.invocationCallOrder[0];
        expect(watchdogOrder).toBeLessThan(serverOrder);
        expect(watchdogOrder).toBeLessThan(startOrder);
        expect(startTunnel).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(SMOKE_WATCHDOG_MINUTES * 60 * 1000);
        expect(requestShutdown).toHaveBeenCalledTimes(1);
        expect(cleanupResources).toHaveBeenCalledTimes(1);
        expect(exit).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(10000);
        expect(exit).toHaveBeenCalledWith(1);

        rejectStart(new Error('start aborted'));
        await expect(runPromise).rejects.toThrow(/start aborted/);
    });

    it('writes smoke timeout files and the named JSON report', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const outputDir = makeTempDir();

        const report = await executeRun({
            mode: 'smoke',
            concurrency: 3,
            outputDir,
        });

        expect(report).not.toBeNull();
        const reportPath = path.join(outputDir, 'browserstack-smoke.json');
        expect(fs.existsSync(reportPath)).toBe(true);
        const parsed = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        expect(parsed.mode).toBe('smoke');
        expect(parsed.pageCount).toBe(3);
        expect(parsed.concurrency).toBe(3);
        expect(parsed.targets).toHaveLength(BROWSERSTACK_TARGETS.length);
        expect(parsed['watchdog-minutes']).toBe(180);
        expect(parsed['job-timeout-minutes']).toBe(210);
    });

    it('saves the base smoke report before full timeout calculation', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(getInitialFullTimeouts).mockImplementationOnce(() => {
            throw new Error('full timeout calculation failed');
        });
        const outputDir = makeTempDir();

        await expect(executeRun({
            mode: 'smoke',
            concurrency: 3,
            outputDir,
        })).rejects.toThrow(/full timeout calculation failed/);

        const reportPath = path.join(outputDir, 'browserstack-smoke.json');
        expect(fs.existsSync(reportPath)).toBe(true);
        const parsed = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        expect(parsed.targets).toHaveLength(BROWSERSTACK_TARGETS.length);
        expect(parsed.targets.every((target: TargetReport) => target.status === 'passed')).toBe(true);
        expect(parsed).not.toHaveProperty('watchdog-minutes');
        expect(parsed).not.toHaveProperty('job-timeout-minutes');
    });

    it('prints a result for every completed target before failing the run', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(runTargets).mockImplementation(async (
            targets,
            files,
            _baseUrl,
            _createDriver,
            _concurrency,
            onTargetResult,
        ) => {
            const reports = targets.map((target, index) => makeTargetReport(
                target,
                index === targets.length - 1 ? 'failed' : 'passed',
                files[0],
            ));
            reports.forEach((targetReport) => {
                onTargetResult(targetReport);
            });
            await new Promise((resolve) => {
                setTimeout(resolve, 10);
            });
            return reports;
        });
        const outputDir = makeTempDir();

        await expect(executeRun({
            mode: 'smoke',
            concurrency: 3,
            outputDir,
        })).rejects.toThrow(/BrowserStack run failed/);

        const reportPath = path.join(outputDir, 'browserstack-smoke.json');
        expect(fs.existsSync(reportPath)).toBe(true);
        const parsed = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        expect(parsed.targets).toHaveLength(BROWSERSTACK_TARGETS.length);
        expect(parsed.targets[parsed.targets.length - 1].status).toBe('failed');
        expect(parsed).not.toHaveProperty('watchdog-minutes');
        expect(parsed).not.toHaveProperty('job-timeout-minutes');

        const logText = log.mock.calls.flat().join('\n');
        BROWSERSTACK_TARGETS.forEach((target) => {
            expect(logText).toContain(target.id);
        });
    });

    it('forces watchdog exit after ten seconds of stalled cleanup', async () => {
        vi.useFakeTimers();
        vi.mocked(runTargets).mockReturnValue(new Promise<TargetReport[]>(() => {}));
        vi.mocked(cleanupResources).mockReturnValue(new Promise<void>(() => {}));
        const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        executeRun({
            mode: 'smoke',
            concurrency: 3,
            outputDir: makeTempDir(),
        }).catch(() => undefined);
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(SMOKE_WATCHDOG_MINUTES * 60 * 1000);
        expect(requestShutdown).toHaveBeenCalledTimes(1);
        expect(cleanupResources).toHaveBeenCalledTimes(1);
        expect(exit).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(10000);
        expect(exit).toHaveBeenCalledWith(1);
    });
});
