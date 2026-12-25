import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import {
    BROWSERSTACK_TARGETS,
    SMOKE_TEST_FILE,
    SMOKE_WATCHDOG_MINUTES,
    WATCHDOG_HARD_EXIT_MS,
} from '../../tools/browserstack/config';
import {
    BROWSERSTACK_ENV,
    RUN_MODE,
    STATUS,
    getReportFileName,
    type Status,
} from '../../tools/browserstack/constants';
import type * as ResourcesModule from '../../tools/browserstack/resources';
import type * as ResultsModule from '../../tools/browserstack/results';
import type * as RunnerModule from '../../tools/browserstack/runner';
import type { TargetReport, TestSummary } from '../../tools/browserstack/types';
import { server, start } from '../server';
import {
    cleanupResources,
    createDriverFactory,
    getTestFiles,
    requestShutdown,
    startTunnel,
    startWatchdog,
} from '../../tools/browserstack/resources';
import { buildTargetSummary, writeRunReport } from '../../tools/browserstack/results';
import { runTargets } from '../../tools/browserstack/runner';
import { executeRun, main } from '../../tools/browserstack/index';

const SMOKE_REPORT_FILE = getReportFileName(RUN_MODE.SMOKE);
const FULL_REPORT_FILE = getReportFileName(RUN_MODE.FULL);

vi.mock('dotenv', () => ({
    default: {
        config: vi.fn(),
    },
}));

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

vi.mock('../../tools/browserstack/results', async (importOriginal) => {
    const actual = await importOriginal<typeof ResultsModule>();
    return {
        ...actual,
        writeRunReport: vi.fn(actual.writeRunReport),
    };
});

vi.mock('../../tools/browserstack/runner', async (importOriginal) => {
    const actual = await importOriginal<typeof RunnerModule>();
    return {
        ...actual,
        runTargets: vi.fn(),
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
    [BROWSERSTACK_ENV.USER]: process.env[BROWSERSTACK_ENV.USER],
    [BROWSERSTACK_ENV.KEY]: process.env[BROWSERSTACK_ENV.KEY],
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

const makeTestSummary = (
    status: Status,
): TestSummary => ({
    passed: status === STATUS.PASSED ? 1 : 0,
    failed: status === STATUS.FAILED ? 1 : 0,
    skipped: status === STATUS.SKIPPED ? 1 : 0,
});

const makeTargetReport = (
    target: typeof BROWSERSTACK_TARGETS[number],
    status: Status,
    fileNames: readonly string[],
): TargetReport => {
    const testsSummary = makeTestSummary(status);
    const allowedStatus = status === STATUS.PASSED || status === STATUS.SKIPPED;
    const skipReason = status === STATUS.SKIPPED ? 'QUnit test skipped' : null;
    const pages = fileNames.map((fileName) => ({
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
                fullName: ['module', 'test'],
                status,
                runtime: 1,
                errors: [],
                skipReason,
            },
        },
        summary: testsSummary,
        skipReason,
        error: allowedStatus ? null : 'QUnit test failed',
    }));
    return {
        target,
        status,
        sessionIds: [`session-${target.id}`],
        actualBrowserVersion: target.browserVersion === 'latest' ? '131.0' : `${target.browserVersion}.0`,
        attempts: 1,
        durationMs: 100,
        pages,
        summary: buildTargetSummary(pages),
        error: allowedStatus ? null : 'Target failed',
    };
};

type RunTargetsStatus = Status | ((
    index: number,
    targets: typeof BROWSERSTACK_TARGETS,
) => Status);

const createRunTargetsMock = (
    status: RunTargetsStatus,
    delayMs = 0,
): typeof runTargets => async (
    targets,
    files,
    _baseUrl,
    _createDriver,
    _concurrency,
    onTargetResult,
) => {
    const reports = targets.map((target, index) => makeTargetReport(
        target,
        typeof status === 'function' ? status(index, targets) : status,
        files,
    ));
    reports.forEach((report) => {
        onTargetResult(report);
    });
    if (delayMs > 0) {
        await new Promise((resolve) => {
            setTimeout(resolve, delayMs);
        });
    }
    return reports;
};

const defaultRunTargets = createRunTargetsMock(STATUS.PASSED, 10);

const captureWatchdogCallback = (): (() => Promise<void> | void) => {
    let onTimeout: (() => Promise<void> | void) | null = null;
    vi.mocked(startWatchdog).mockImplementationOnce((_minutes, callback) => {
        onTimeout = callback;
        return vi.fn();
    });
    return () => {
        if (!onTimeout) {
            throw new Error('BrowserStack watchdog was not started');
        }
        return onTimeout();
    };
};

beforeEach(() => {
    vi.mocked(dotenv.config).mockClear();
    delete process.env.GITHUB_ACTIONS;
    process.env[BROWSERSTACK_ENV.USER] = credentials.user;
    process.env[BROWSERSTACK_ENV.KEY] = credentials.key;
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
    vi.mocked(createDriverFactory).mockReturnValue(vi.fn());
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
    restoreEnvVar(BROWSERSTACK_ENV.USER, originalEnv[BROWSERSTACK_ENV.USER]);
    restoreEnvVar(BROWSERSTACK_ENV.KEY, originalEnv[BROWSERSTACK_ENV.KEY]);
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
        delete process.env[BROWSERSTACK_ENV.USER];
        delete process.env[BROWSERSTACK_ENV.KEY];
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

        const result = await executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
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
        delete process.env[BROWSERSTACK_ENV.USER];
        delete process.env[BROWSERSTACK_ENV.KEY];
        vi.spyOn(console, 'log').mockImplementation(() => undefined);

        await expect(executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir: makeTempDir(),
        })).rejects.toThrow(/Missing BrowserStack credentials/);

        expect(getTestFiles).not.toHaveBeenCalled();
        expect(startTunnel).not.toHaveBeenCalled();
        expect(createDriverFactory).not.toHaveBeenCalled();
        expect(runTargets).not.toHaveBeenCalled();
        expect(startWatchdog).not.toHaveBeenCalled();
        expect(server.init).not.toHaveBeenCalled();
    });

    it('does not load .env in executeRun', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);

        await executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir: makeTempDir(),
        });

        expect(dotenv.config).not.toHaveBeenCalled();
    });

    it('loads .env in main before parsing CLI arguments', async () => {
        const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        await main(['--unknown-argument']);

        expect(dotenv.config).toHaveBeenCalledTimes(1);
        expect(process.exitCode).toBe(1);
        expect(logError.mock.calls.flat().join('\n')).toMatch(/Unknown argument: --unknown-argument/);
    });

    it('runs only the smoke page in smoke mode', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const outputDir = makeTempDir();

        const report = await executeRun({
            mode: RUN_MODE.SMOKE,
            targetId: 'chrome-55',
            concurrency: 1,
            outputDir,
        });

        expect(report).not.toBeNull();
        expect(vi.mocked(runTargets)).toHaveBeenCalledTimes(1);
        const call = vi.mocked(runTargets).mock.calls[0];
        expect(call[0].map((target) => target.id)).toEqual(['chrome-55']);
        expect(call[1]).toEqual([SMOKE_TEST_FILE]);
        expect(call[2]).toBe('http://localhost:4567');
        expect(call[4]).toBe(1);
        expect(getTestFiles).toHaveBeenCalledTimes(1);
        expect(report?.pageCount).toBe(1);
    });

    it('writes a failed smoke report and rethrows when server startup fails', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(start).mockRejectedValueOnce(new Error('server start failed'));
        const outputDir = makeTempDir();

        await expect(executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
        })).rejects.toThrow(/server start failed/);

        expect(startTunnel).not.toHaveBeenCalled();
        expect(runTargets).not.toHaveBeenCalled();
        const reportPath = path.join(outputDir, SMOKE_REPORT_FILE);
        expect(fs.existsSync(reportPath)).toBe(true);
        const parsed = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        expect(parsed.mode).toBe(RUN_MODE.SMOKE);
        expect(parsed.pageCount).toBe(1);
        expect(parsed.concurrency).toBe(1);
        expect(typeof parsed.durationMs).toBe('number');
        expect(parsed.error).toMatch(/server start failed/);
        expect(parsed.targets).toHaveLength(BROWSERSTACK_TARGETS.length);
        expect(parsed.summary).toEqual({
            targets: {
                passed: 0,
                failed: 0,
                skipped: 0,
                infra: 0,
                timeout: 0,
                notRun: BROWSERSTACK_TARGETS.length,
            },
            pages: {
                passed: 0,
                failed: 0,
                skipped: 0,
                infra: 0,
                timeout: 0,
                notRun: BROWSERSTACK_TARGETS.length,
            },
            tests: { passed: 0, failed: 0, skipped: 0 },
        });
        parsed.targets.forEach((targetReport: TargetReport, index: number) => {
            expect(targetReport.target).toEqual(BROWSERSTACK_TARGETS[index]);
            expect(targetReport.status).toBe(STATUS.NOT_RUN);
            expect(targetReport.sessionIds).toEqual([]);
            expect(targetReport.actualBrowserVersion).toBeNull();
            expect(targetReport.attempts).toBe(0);
            expect(targetReport.durationMs).toBe(0);
            expect(targetReport.pages).toEqual([{
                fileName: SMOKE_TEST_FILE,
                status: STATUS.NOT_RUN,
                modules: [],
                tests: {},
                summary: { passed: 0, failed: 0, skipped: 0 },
                skipReason: null,
                error: null,
            }]);
            expect(targetReport.summary).toEqual({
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
            expect(targetReport.error).toMatch(/server start failed/);
        });
        expect(parsed).not.toHaveProperty('watchdog-minutes');
        expect(parsed).not.toHaveProperty('job-timeout-minutes');
    });

    it('writes a redacted failed full report for a tunnel error when failures are allowed', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(startTunnel).mockRejectedValueOnce(
            new Error(`tunnel failed for ${credentials.key}`),
        );
        const outputDir = makeTempDir();

        const report = await executeRun({
            mode: RUN_MODE.FULL,
            watchdogMinutes: 150,
            concurrency: 1,
            outputDir,
            allowFailures: true,
        });

        expect(report?.error).toMatch(/tunnel failed/);
        expect(process.exitCode).toBe(0);
        expect(runTargets).not.toHaveBeenCalled();
        const reportPath = path.join(outputDir, FULL_REPORT_FILE);
        expect(fs.existsSync(reportPath)).toBe(true);
        const raw = fs.readFileSync(reportPath, 'utf8');
        expect(raw).not.toContain(credentials.key);
        const parsed = JSON.parse(raw);
        expect(parsed.mode).toBe(RUN_MODE.FULL);
        expect(parsed.pageCount).toBe(3);
        expect(parsed.concurrency).toBe(1);
        expect(parsed.error).toMatch(/tunnel failed/);
        expect(parsed.error).toContain('[REDACTED]');
        expect(parsed.targets).toHaveLength(BROWSERSTACK_TARGETS.length);
        parsed.targets.forEach((targetReport: TargetReport) => {
            expect(targetReport.status).toBe(STATUS.NOT_RUN);
            expect(targetReport.attempts).toBe(0);
            expect(targetReport.pages).toHaveLength(3);
            targetReport.pages.forEach((page, index) => {
                expect(page.fileName).toBe([
                    'helpers-noop.html',
                    'a.html',
                    'b.html',
                ][index]);
                expect(page.status).toBe(STATUS.NOT_RUN);
                expect(page.modules).toEqual([]);
                expect(page.tests).toEqual({});
                expect(page.summary).toEqual({ passed: 0, failed: 0, skipped: 0 });
                expect(page.skipReason).toBeNull();
                expect(page.error).toBeNull();
            });
            expect(targetReport.summary).toEqual({
                pages: {
                    passed: 0,
                    failed: 0,
                    skipped: 0,
                    infra: 0,
                    timeout: 0,
                    notRun: 3,
                },
                tests: { passed: 0, failed: 0, skipped: 0 },
            });
            expect(targetReport.error).toMatch(/tunnel failed/);
        });
        expect(parsed.summary.pages.notRun).toBe(BROWSERSTACK_TARGETS.length * 3);
        expect(parsed).not.toHaveProperty('watchdog-minutes');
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
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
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

        await vi.advanceTimersByTimeAsync(WATCHDOG_HARD_EXIT_MS);
        expect(exit).toHaveBeenCalledWith(1);

        rejectStart(new Error('start aborted'));
        let caught: unknown;
        try {
            await runPromise;
        } catch (error) {
            caught = error;
        }
        expect(caught).toBeInstanceOf(AggregateError);
        const aggregate = caught as AggregateError;
        expect(aggregate.errors).toHaveLength(2);
        expect((aggregate.errors[0] as Error).message).toBe('start aborted');
        expect((aggregate.errors[1] as Error).message).toMatch(
            /BrowserStack watchdog expired after 30 minutes/,
        );
    });

    it('writes smoke timeout files and the named JSON report', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const outputDir = makeTempDir();

        const report = await executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
        });

        expect(report).not.toBeNull();
        const reportPath = path.join(outputDir, SMOKE_REPORT_FILE);
        expect(fs.existsSync(reportPath)).toBe(true);
        const parsed = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        expect(parsed.mode).toBe(RUN_MODE.SMOKE);
        expect(parsed.pageCount).toBe(1);
        expect(parsed.concurrency).toBe(1);
        expect(parsed.targets).toHaveLength(BROWSERSTACK_TARGETS.length);
        expect(parsed['watchdog-minutes']).toBe(180);
        expect(parsed['job-timeout-minutes']).toBe(210);
    });

    it('does not start the full run after a failed smoke target', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(runTargets).mockImplementation(async (
            targets,
            files,
            _baseUrl,
            _createDriver,
            _concurrency,
            onTargetResult,
        ) => {
            const report = makeTargetReport(targets[0], STATUS.FAILED, files);
            onTargetResult(report);
            return [report];
        });
        const outputDir = makeTempDir();

        await expect(executeRun({
            mode: RUN_MODE.COMBINED,
            concurrency: 1,
            outputDir,
        })).rejects.toThrow(/BrowserStack run failed/);

        expect(vi.mocked(runTargets)).toHaveBeenCalledTimes(1);
        expect(vi.mocked(createDriverFactory)).toHaveBeenCalledTimes(1);
        const smokePath = path.join(outputDir, SMOKE_REPORT_FILE);
        const fullPath = path.join(outputDir, FULL_REPORT_FILE);
        expect(fs.existsSync(smokePath)).toBe(true);
        expect(fs.existsSync(fullPath)).toBe(false);
        const parsed = JSON.parse(fs.readFileSync(smokePath, 'utf8'));
        expect(parsed.targets[0].status).toBe(STATUS.FAILED);
        expect(parsed).not.toHaveProperty('watchdog-minutes');
    });

    it('resolves with a failed report when failures are allowed', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(runTargets).mockImplementation(createRunTargetsMock(
            (index, targets) => (index === targets.length - 1 ? STATUS.FAILED : STATUS.PASSED),
        ));
        const outputDir = makeTempDir();

        const report = await executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
            allowFailures: true,
        });

        expect(report).not.toBeNull();
        const lastReportIndex = (report?.targets.length ?? 0) - 1;
        expect(report?.targets[lastReportIndex].status).toBe(STATUS.FAILED);
        const reportPath = path.join(outputDir, SMOKE_REPORT_FILE);
        const parsed = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        expect(parsed.targets[parsed.targets.length - 1].status).toBe(STATUS.FAILED);
        expect(parsed).not.toHaveProperty('watchdog-minutes');
        expect(parsed.error).toBeUndefined();
    });

    it('treats skipped targets and pages as a passing run', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(runTargets).mockImplementation(createRunTargetsMock(STATUS.SKIPPED));
        const outputDir = makeTempDir();

        const report = await executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
        });

        expect(report).not.toBeNull();
        expect(process.exitCode).not.toBe(1);
        expect(report?.targets).toHaveLength(BROWSERSTACK_TARGETS.length);
        report?.targets.forEach((targetReport) => {
            expect(targetReport.status).toBe(STATUS.SKIPPED);
            expect(targetReport.error).toBeNull();
            expect(targetReport.pages[0].status).toBe(STATUS.SKIPPED);
            expect(targetReport.pages[0].error).toBeNull();
            expect(targetReport.pages[0].skipReason).toBe('QUnit test skipped');
            expect(targetReport.pages[0].tests.test.skipReason).toBe('QUnit test skipped');
        });
        expect(report?.summary).toEqual({
            targets: {
                passed: 0,
                failed: 0,
                skipped: BROWSERSTACK_TARGETS.length,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            pages: {
                passed: 0,
                failed: 0,
                skipped: BROWSERSTACK_TARGETS.length,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            tests: {
                passed: 0,
                failed: 0,
                skipped: BROWSERSTACK_TARGETS.length,
            },
        });
        const reportPath = path.join(outputDir, SMOKE_REPORT_FILE);
        expect(fs.existsSync(reportPath)).toBe(true);
        const parsed = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        expect(parsed.targets[0].status).toBe(STATUS.SKIPPED);
        expect(parsed.targets[0].error).toBeNull();
        expect(parsed.targets[0].pages[0].status).toBe(STATUS.SKIPPED);
        expect(parsed.targets[0].pages[0].error).toBeNull();
        expect(parsed.targets[0].pages[0].skipReason).toBe('QUnit test skipped');
        expect(parsed.targets[0].pages[0].tests.test.skipReason).toBe('QUnit test skipped');
        expect(parsed.summary.targets.skipped).toBe(BROWSERSTACK_TARGETS.length);
        expect(parsed.summary.pages.skipped).toBe(BROWSERSTACK_TARGETS.length);
        expect(parsed.summary.tests.skipped).toBe(BROWSERSTACK_TARGETS.length);
    });

    it('records a cleanup error in the report when failures are allowed', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(cleanupResources).mockRejectedValueOnce(
            new Error(`cleanup failed for ${credentials.key}`),
        );
        const outputDir = makeTempDir();

        const report = await executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
            allowFailures: true,
        });

        expect(report?.error).toMatch(/cleanup failed/);
        expect(process.exitCode).toBe(0);
        const reportPath = path.join(outputDir, SMOKE_REPORT_FILE);
        const raw = fs.readFileSync(reportPath, 'utf8');
        expect(raw).not.toContain(credentials.key);
        const parsed = JSON.parse(raw);
        expect(parsed.error).toMatch(/cleanup failed/);
        expect(parsed.error).toContain('[REDACTED]');
        expect(parsed['watchdog-minutes']).toBe(180);
    });

    it('records a cleanup error in the report without --allow-failures', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(cleanupResources).mockRejectedValueOnce(
            new Error('cleanup failed without allow failures'),
        );
        const outputDir = makeTempDir();

        await expect(executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
        })).rejects.toThrow(/cleanup failed without allow failures/);

        const reportPath = path.join(outputDir, SMOKE_REPORT_FILE);
        const parsed = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        expect(parsed.error).toMatch(/cleanup failed without allow failures/);
        expect(parsed.targets.every(
            (targetReport: TargetReport) => targetReport.status === STATUS.PASSED,
        )).toBe(true);
    });

    it('records all aggregate cleanup errors in the report when failures are allowed', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(cleanupResources).mockRejectedValueOnce(
            new AggregateError(
                [
                    new Error('primary cleanup failure'),
                    new Error(`secondary cleanup failure for ${credentials.key}`),
                ],
                'BrowserStack cleanup failed',
            ),
        );
        const outputDir = makeTempDir();

        const report = await executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
            allowFailures: true,
        });

        expect(report?.error).toMatch(/primary cleanup failure/);
        expect(report?.error).toMatch(/secondary cleanup failure/);
        expect(process.exitCode).toBe(0);
        const reportPath = path.join(outputDir, SMOKE_REPORT_FILE);
        const raw = fs.readFileSync(reportPath, 'utf8');
        expect(raw).not.toContain(credentials.key);
        const parsed = JSON.parse(raw);
        expect(parsed.error).toContain('BrowserStack cleanup failed');
        expect(parsed.error).toContain('primary cleanup failure');
        expect(parsed.error).toContain('secondary cleanup failure');
        expect(parsed.error).toContain('[REDACTED]');
    });

    it('requires an explicit watchdog for full-only mode', async () => {
        const outputDir = makeTempDir();

        await expect(executeRun({
            mode: RUN_MODE.FULL,
            concurrency: 1,
            outputDir,
        })).rejects.toThrow(/Full-only mode requires --watchdog-minutes/);

        for (const watchdogMinutes of [0, -1, 1.5, 331]) {
            await expect(executeRun({
                mode: RUN_MODE.FULL,
                concurrency: 1,
                outputDir,
                watchdogMinutes,
            })).rejects.toThrow(/Invalid watchdog minutes/);
        }

        expect(getTestFiles).not.toHaveBeenCalled();
        expect(startWatchdog).not.toHaveBeenCalled();
        expect(server.init).not.toHaveBeenCalled();
        expect(startTunnel).not.toHaveBeenCalled();
        expect(createDriverFactory).not.toHaveBeenCalled();
        expect(runTargets).not.toHaveBeenCalled();
    });

    it('uses the initial full watchdog and identical targets for the full run', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);

        await executeRun({
            mode: RUN_MODE.COMBINED,
            targetId: 'chrome-55',
            concurrency: 1,
            outputDir: makeTempDir(),
        });

        expect(vi.mocked(runTargets)).toHaveBeenCalledTimes(2);
        const smokeCall = vi.mocked(runTargets).mock.calls[0];
        const fullCall = vi.mocked(runTargets).mock.calls[1];
        expect(smokeCall[0].map((target) => target.id)).toEqual(['chrome-55']);
        expect(fullCall[0].map((target) => target.id)).toEqual(['chrome-55']);
        expect(smokeCall[1]).toEqual([SMOKE_TEST_FILE]);
        expect(fullCall[1]).toEqual([
            'helpers-noop.html',
            'a.html',
            'b.html',
        ]);
        expect(smokeCall[4]).toBe(1);
        expect(fullCall[4]).toBe(1);
        expect(vi.mocked(startWatchdog)).toHaveBeenCalledTimes(2);
        expect(vi.mocked(startWatchdog).mock.calls[0][0]).toBe(
            SMOKE_WATCHDOG_MINUTES * 60 * 1000,
        );
        expect(vi.mocked(startWatchdog).mock.calls[1][0]).toBe(180 * 60 * 1000);
        expect(vi.mocked(createDriverFactory)).toHaveBeenCalledTimes(2);
    });

    it('writes both named JSON reports in combined mode', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const outputDir = makeTempDir();

        const report = await executeRun({
            mode: RUN_MODE.COMBINED,
            concurrency: 1,
            outputDir,
        });

        expect(report?.mode).toBe(RUN_MODE.FULL);
        const smokePath = path.join(outputDir, SMOKE_REPORT_FILE);
        const fullPath = path.join(outputDir, FULL_REPORT_FILE);
        expect(fs.existsSync(smokePath)).toBe(true);
        expect(fs.existsSync(fullPath)).toBe(true);
        const smoke = JSON.parse(fs.readFileSync(smokePath, 'utf8'));
        const full = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        expect(smoke.mode).toBe(RUN_MODE.SMOKE);
        expect(smoke.pageCount).toBe(1);
        expect(smoke.targets).toHaveLength(BROWSERSTACK_TARGETS.length);
        expect(smoke['watchdog-minutes']).toBe(180);
        expect(smoke['job-timeout-minutes']).toBe(210);
        expect(full.mode).toBe(RUN_MODE.FULL);
        expect(full.pageCount).toBe(3);
        expect(full.targets).toHaveLength(BROWSERSTACK_TARGETS.length);
    });

    it('uses the same resolved full watchdog for the armed timer and smoke metadata', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const outputDir = makeTempDir();

        await executeRun({
            mode: RUN_MODE.COMBINED,
            watchdogMinutes: 150,
            concurrency: 1,
            outputDir,
        });

        expect(vi.mocked(startWatchdog)).toHaveBeenCalledTimes(2);
        expect(vi.mocked(startWatchdog).mock.calls[1][0]).toBe(150 * 60 * 1000);
        const smoke = JSON.parse(
            fs.readFileSync(path.join(outputDir, SMOKE_REPORT_FILE), 'utf8'),
        );
        expect(smoke['watchdog-minutes']).toBe(150);
        expect(smoke['job-timeout-minutes']).toBe(180);
    });

    it('runs full-only with the requested watchdog and all test files', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const outputDir = makeTempDir();

        const report = await executeRun({
            mode: RUN_MODE.FULL,
            watchdogMinutes: 150,
            concurrency: 1,
            outputDir,
        });

        expect(report?.mode).toBe(RUN_MODE.FULL);
        expect(vi.mocked(runTargets)).toHaveBeenCalledTimes(1);
        const fullCall = vi.mocked(runTargets).mock.calls[0];
        expect(fullCall[1]).toEqual([
            'helpers-noop.html',
            'a.html',
            'b.html',
        ]);
        expect(vi.mocked(startWatchdog).mock.calls[0][0]).toBe(150 * 60 * 1000);
        expect(fs.existsSync(path.join(outputDir, FULL_REPORT_FILE))).toBe(true);
        expect(fs.existsSync(path.join(outputDir, SMOKE_REPORT_FILE))).toBe(false);
        const full = JSON.parse(
            fs.readFileSync(path.join(outputDir, FULL_REPORT_FILE), 'utf8'),
        );
        expect(full.pageCount).toBe(3);
    });

    it('prints a result for every completed target before failing the run', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        let logsBeforeRunTargetsEnded = '';
        const runTargetsMock = createRunTargetsMock(
            (index, targets) => (index === targets.length - 1 ? STATUS.FAILED : STATUS.PASSED),
        );
        vi.mocked(runTargets).mockImplementationOnce(async (...args) => {
            const reports = await runTargetsMock(...args);
            logsBeforeRunTargetsEnded = log.mock.calls.flat().join('\n');
            return reports;
        });
        const outputDir = makeTempDir();

        await expect(executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
        })).rejects.toThrow(/BrowserStack run failed/);

        const reportPath = path.join(outputDir, SMOKE_REPORT_FILE);
        expect(fs.existsSync(reportPath)).toBe(true);
        const parsed = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        expect(parsed.targets).toHaveLength(BROWSERSTACK_TARGETS.length);
        expect(parsed.targets[parsed.targets.length - 1].status).toBe(STATUS.FAILED);
        expect(parsed).not.toHaveProperty('watchdog-minutes');
        expect(parsed).not.toHaveProperty('job-timeout-minutes');

        BROWSERSTACK_TARGETS.forEach((target) => {
            expect(logsBeforeRunTargetsEnded).toContain(target.id);
        });
    });

    it('writes the smoke report once with timeouts after a passing phase', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const outputDir = makeTempDir();

        await executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
        });

        expect(writeRunReport).toHaveBeenCalledTimes(1);
        const call = vi.mocked(writeRunReport).mock.calls[0];
        expect(call[0].mode).toBe(RUN_MODE.SMOKE);
        expect(call[3]).toEqual({
            watchdogMinutes: 180,
            jobTimeoutMinutes: 210,
        });
    });

    it('writes a failed smoke report once before throwing the assertion error', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(runTargets).mockImplementation(createRunTargetsMock(STATUS.FAILED));
        const outputDir = makeTempDir();

        await expect(executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
        })).rejects.toThrow(/BrowserStack run failed/);

        expect(writeRunReport).toHaveBeenCalledTimes(1);
        expect(vi.mocked(writeRunReport).mock.calls[0][3]).toBeUndefined();
        expect(fs.existsSync(path.join(outputDir, SMOKE_REPORT_FILE))).toBe(true);
    });

    it('writes a failed smoke report once when cleanup rethrows the primary error', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(runTargets).mockImplementation(createRunTargetsMock(STATUS.FAILED));
        vi.mocked(cleanupResources).mockImplementationOnce(async (_resources, primaryError) => {
            throw primaryError;
        });
        const outputDir = makeTempDir();

        await expect(executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
        })).rejects.toThrow(/BrowserStack run failed/);

        expect(writeRunReport).toHaveBeenCalledTimes(1);
        const parsed = JSON.parse(
            fs.readFileSync(path.join(outputDir, SMOKE_REPORT_FILE), 'utf8'),
        );
        expect(parsed.error).toBeUndefined();
    });

    it('does not repeat the primary error when cleanup rejects with it in an AggregateError', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(runTargets).mockImplementation(createRunTargetsMock(STATUS.FAILED));
        const cleanupError = new Error('cleanup side failure');
        vi.mocked(cleanupResources).mockImplementationOnce(async (_resources, primaryError) => {
            throw new AggregateError(
                [primaryError, cleanupError],
                'BrowserStack cleanup failed',
            );
        });
        const outputDir = makeTempDir();

        let caught: unknown;
        try {
            await executeRun({
                mode: RUN_MODE.SMOKE,
                concurrency: 1,
                outputDir,
            });
        } catch (error) {
            caught = error;
        }

        expect(caught).toBeInstanceOf(AggregateError);
        const aggregate = caught as AggregateError;
        expect(aggregate.errors).toHaveLength(2);
        expect((aggregate.errors[0] as Error).message).toMatch(/BrowserStack run failed/);
        expect(aggregate.errors[1]).toBe(cleanupError);
        expect(aggregate.message).toBe('BrowserStack cleanup failed');
        const parsed = JSON.parse(
            fs.readFileSync(path.join(outputDir, SMOKE_REPORT_FILE), 'utf8'),
        );
        expect(parsed.error.match(/BrowserStack run failed/g)).toHaveLength(1);
        expect(parsed.error).toMatch(/cleanup side failure/);
    });

    it('writes a failed smoke report again when cleanup fails with another error', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.mocked(runTargets).mockImplementation(createRunTargetsMock(STATUS.FAILED));
        vi.mocked(cleanupResources).mockRejectedValueOnce(new Error('cleanup failed after assertion'));
        const outputDir = makeTempDir();

        let caught: unknown;
        try {
            await executeRun({
                mode: RUN_MODE.SMOKE,
                concurrency: 1,
                outputDir,
            });
        } catch (error) {
            caught = error;
        }

        expect(caught).toBeInstanceOf(AggregateError);
        const aggregate = caught as AggregateError;
        expect(aggregate.errors).toHaveLength(2);
        expect((aggregate.errors[0] as Error).message).toMatch(/BrowserStack run failed/);
        expect((aggregate.errors[1] as Error).message).toBe('cleanup failed after assertion');
        expect(writeRunReport).toHaveBeenCalledTimes(2);
        const parsed = JSON.parse(
            fs.readFileSync(path.join(outputDir, SMOKE_REPORT_FILE), 'utf8'),
        );
        expect(parsed.error).toMatch(/BrowserStack run failed/);
        expect(parsed.error).toMatch(/cleanup failed after assertion/);
    });

    it('aggregates a report write error with the cleanup error', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const cleanupError = new Error('cleanup failed before report write');
        const writeError = new Error('report write failed');
        vi.mocked(writeRunReport)
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(writeError);
        vi.mocked(cleanupResources).mockRejectedValueOnce(cleanupError);

        let caught: unknown;
        try {
            await executeRun({
                mode: RUN_MODE.SMOKE,
                concurrency: 1,
                outputDir: makeTempDir(),
                allowFailures: true,
            });
        } catch (error) {
            caught = error;
        }

        expect(caught).toBeInstanceOf(AggregateError);
        const aggregate = caught as AggregateError;
        expect(aggregate.errors).toEqual([cleanupError, writeError]);
        expect(aggregate.message).toBe(
            'BrowserStack run failed and its report could not be written',
        );
    });

    it('saves the watchdog error when it expires during cleanup', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const onTimeout = captureWatchdogCallback();
        let resolveCleanup: () => void = () => undefined;
        const pendingCleanup = new Promise<void>((resolve) => {
            resolveCleanup = resolve;
        });
        vi.mocked(cleanupResources).mockImplementationOnce(() => {
            Promise.resolve(onTimeout()).then(() => {
                resolveCleanup();
            });
            return pendingCleanup;
        });
        const outputDir = makeTempDir();

        await expect(executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
        })).rejects.toThrow(/BrowserStack watchdog expired after 30 minutes/);

        expect(writeRunReport).toHaveBeenCalledTimes(2);
        const parsed = JSON.parse(
            fs.readFileSync(path.join(outputDir, SMOKE_REPORT_FILE), 'utf8'),
        );
        expect(parsed.error).toMatch(/BrowserStack watchdog expired after 30 minutes/);
    });

    it('keeps the watchdog and cleanup errors when cleanup fails with allow failures', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const onTimeout = captureWatchdogCallback();
        let rejectCleanup: (error: Error) => void = () => undefined;
        const pendingCleanup = new Promise<void>((_resolve, reject) => {
            rejectCleanup = reject;
        });
        const cleanupError = new Error('cleanup failed during watchdog');
        vi.mocked(cleanupResources).mockImplementationOnce(() => {
            Promise.resolve(onTimeout()).then(() => {
                rejectCleanup(cleanupError);
            });
            return pendingCleanup;
        });
        const outputDir = makeTempDir();

        const report = await executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir,
            allowFailures: true,
        });

        expect(report?.error).toMatch(/BrowserStack watchdog expired after 30 minutes/);
        expect(report?.error).toMatch(/cleanup failed during watchdog/);
        const parsed = JSON.parse(
            fs.readFileSync(path.join(outputDir, SMOKE_REPORT_FILE), 'utf8'),
        );
        expect(parsed.error).toMatch(/BrowserStack watchdog expired after 30 minutes/);
        expect(parsed.error).toMatch(/cleanup failed during watchdog/);
    });

    it('keeps the watchdog and primary errors when cleanup succeeds', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const onTimeout = captureWatchdogCallback();
        vi.mocked(runTargets).mockImplementation(createRunTargetsMock(STATUS.FAILED));
        vi.mocked(cleanupResources).mockImplementationOnce(async () => {
            await onTimeout();
        });
        const outputDir = makeTempDir();

        let caught: unknown;
        try {
            await executeRun({
                mode: RUN_MODE.SMOKE,
                concurrency: 1,
                outputDir,
            });
        } catch (error) {
            caught = error;
        }

        expect(caught).toBeInstanceOf(AggregateError);
        const aggregate = caught as AggregateError;
        expect(aggregate.errors).toHaveLength(2);
        expect((aggregate.errors[0] as Error).message).toMatch(/BrowserStack run failed/);
        expect((aggregate.errors[1] as Error).message).toMatch(
            /BrowserStack watchdog expired after 30 minutes/,
        );
        expect(writeRunReport).toHaveBeenCalledTimes(2);
        const parsed = JSON.parse(
            fs.readFileSync(path.join(outputDir, SMOKE_REPORT_FILE), 'utf8'),
        );
        expect(parsed.error).toMatch(/BrowserStack run failed/);
        expect(parsed.error).toMatch(/BrowserStack watchdog expired after 30 minutes/);
    });

    it('registers signal handlers during the run and removes them on finish', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        let resolveTargets: (reports: TargetReport[]) => void = () => undefined;
        let capturedTargets: typeof BROWSERSTACK_TARGETS[number][] = [];
        let capturedFiles: string[] = [];
        vi.mocked(runTargets).mockImplementationOnce((targets, files) => {
            capturedTargets = [...targets];
            capturedFiles = [...files];
            return new Promise<TargetReport[]>((resolve) => {
                resolveTargets = resolve;
            });
        });
        const sigintBefore = process.listenerCount('SIGINT');
        const sigtermBefore = process.listenerCount('SIGTERM');

        const runPromise = executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir: makeTempDir(),
        });
        await vi.waitFor(() => {
            expect(runTargets).toHaveBeenCalledTimes(1);
        });
        expect(process.listenerCount('SIGINT')).toBe(sigintBefore + 1);
        expect(process.listenerCount('SIGTERM')).toBe(sigtermBefore + 1);

        resolveTargets(capturedTargets.map((target) => makeTargetReport(
            target,
            STATUS.PASSED,
            capturedFiles,
        )));
        await expect(runPromise).resolves.not.toBeNull();
        expect(process.listenerCount('SIGINT')).toBe(sigintBefore);
        expect(process.listenerCount('SIGTERM')).toBe(sigtermBefore);
    });

    it('forces watchdog exit after the cleanup deadline and margin', async () => {
        vi.useFakeTimers();
        vi.mocked(runTargets).mockReturnValue(new Promise<TargetReport[]>(() => {}));
        vi.mocked(cleanupResources).mockReturnValue(new Promise<void>(() => {}));
        const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        executeRun({
            mode: RUN_MODE.SMOKE,
            concurrency: 1,
            outputDir: makeTempDir(),
        }).catch(() => undefined);
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(SMOKE_WATCHDOG_MINUTES * 60 * 1000);
        expect(requestShutdown).toHaveBeenCalledTimes(1);
        expect(cleanupResources).toHaveBeenCalledTimes(1);
        expect(exit).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(WATCHDOG_HARD_EXIT_MS - 1);
        expect(exit).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(exit).toHaveBeenCalledWith(1);
    });
});

describe('BrowserStack CLI arguments', () => {
    it('maps --smoke to smoke mode', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const outputDir = makeTempDir();

        await main(['--smoke', '--output-dir', outputDir]);

        expect(process.exitCode).toBeUndefined();
        expect(vi.mocked(runTargets)).toHaveBeenCalledTimes(1);
        expect(vi.mocked(runTargets).mock.calls[0][1]).toEqual([SMOKE_TEST_FILE]);
        expect(vi.mocked(startWatchdog).mock.calls[0][0]).toBe(
            SMOKE_WATCHDOG_MINUTES * 60 * 1000,
        );
        const report = JSON.parse(
            fs.readFileSync(path.join(outputDir, SMOKE_REPORT_FILE), 'utf8'),
        );
        expect(report.mode).toBe(RUN_MODE.SMOKE);
    });

    it('maps --full-only and --watchdog-minutes to full mode', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const outputDir = makeTempDir();

        await main(['--full-only', '--watchdog-minutes=150', '--output-dir', outputDir]);

        expect(process.exitCode).toBeUndefined();
        expect(vi.mocked(runTargets)).toHaveBeenCalledTimes(1);
        expect(vi.mocked(runTargets).mock.calls[0][1]).toEqual([
            'helpers-noop.html',
            'a.html',
            'b.html',
        ]);
        expect(vi.mocked(startWatchdog).mock.calls[0][0]).toBe(150 * 60 * 1000);
        const report = JSON.parse(
            fs.readFileSync(path.join(outputDir, FULL_REPORT_FILE), 'utf8'),
        );
        expect(report.mode).toBe(RUN_MODE.FULL);
        expect(fs.existsSync(path.join(outputDir, SMOKE_REPORT_FILE))).toBe(false);
    });

    it('runs combined mode by default with explicit watchdog and output dir', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const outputDir = makeTempDir();

        await main([
            '--watchdog-minutes',
            '150',
            `--output-dir=${outputDir}`,
            '--target=chrome-55',
            '--concurrency',
            '1',
        ]);

        expect(process.exitCode).toBeUndefined();
        expect(vi.mocked(runTargets)).toHaveBeenCalledTimes(2);
        expect(vi.mocked(runTargets).mock.calls[0][0].map((target) => target.id)).toEqual(['chrome-55']);
        expect(vi.mocked(runTargets).mock.calls[0][1]).toEqual([SMOKE_TEST_FILE]);
        expect(vi.mocked(runTargets).mock.calls[1][1]).toEqual([
            'helpers-noop.html',
            'a.html',
            'b.html',
        ]);
        expect(vi.mocked(startWatchdog).mock.calls[0][0]).toBe(
            SMOKE_WATCHDOG_MINUTES * 60 * 1000,
        );
        expect(vi.mocked(startWatchdog).mock.calls[1][0]).toBe(150 * 60 * 1000);
        const smoke = JSON.parse(
            fs.readFileSync(path.join(outputDir, SMOKE_REPORT_FILE), 'utf8'),
        );
        expect(smoke.mode).toBe(RUN_MODE.SMOKE);
        expect(smoke['watchdog-minutes']).toBe(150);
        expect(smoke['job-timeout-minutes']).toBe(180);
    });

    it('passes --allow-failures to the run', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.mocked(runTargets).mockImplementation(createRunTargetsMock(STATUS.FAILED));
        const outputDir = makeTempDir();

        await main(['--smoke', '--allow-failures', '--output-dir', outputDir]);

        expect(logError).not.toHaveBeenCalled();
        expect(process.exitCode).toBeUndefined();
        const report = JSON.parse(
            fs.readFileSync(path.join(outputDir, SMOKE_REPORT_FILE), 'utf8'),
        );
        expect(report.targets[0].status).toBe(STATUS.FAILED);
    });

    it('redacts trimmed credentials from main errors', async () => {
        process.env[BROWSERSTACK_ENV.USER] = ` ${credentials.user} `;
        process.env[BROWSERSTACK_ENV.KEY] = ` ${credentials.key} `;
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.mocked(runTargets).mockRejectedValueOnce(
            new Error(`request failed for [${credentials.user}] [${credentials.key}]`),
        );

        await main(['--smoke', '--output-dir', makeTempDir()]);

        expect(process.exitCode).toBe(1);
        const output = logError.mock.calls.flat().join('\n');
        expect(output).toContain('request failed for [[REDACTED]] [[REDACTED]]');
        expect(output).not.toContain(`[${credentials.user}]`);
        expect(output).not.toContain(`[${credentials.key}]`);
    });

    it('rejects invalid argument values and conflicts', async () => {
        const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const cases: Array<[string[], RegExp]> = [
            [['--unknown-argument'], /Unknown argument: --unknown-argument/],
            [['--smoke', '--full-only'], /mutually exclusive/],
            [['--smoke', '--watchdog-minutes', '30'], /not valid with --smoke/],
            [['--full-only'], /requires --watchdog-minutes/],
            [['--full-only', '--watchdog-minutes', '0'], /Invalid watchdog minutes/],
            [['--full-only', '--watchdog-minutes=-1'], /Invalid watchdog minutes/],
            [['--full-only', '--watchdog-minutes', '1.5'], /Invalid watchdog minutes/],
            [['--full-only', '--watchdog-minutes', '331'], /Invalid watchdog minutes/],
            [['--full-only', '--watchdog-minutes', 'abc'], /Invalid watchdog minutes/],
            [['--watchdog-minutes'], /--watchdog-minutes requires a value/],
            [['--watchdog-minutes='], /--watchdog-minutes requires a value/],
            [['--output-dir'], /--output-dir requires a value/],
            [['--output-dir='], /--output-dir requires a value/],
            [['--target'], /--target requires a value/],
            [['--target='], /--target requires a value/],
            [['--concurrency', '0'], /Invalid concurrency/],
            [['--concurrency', '2'], /allows only 1 parallel session/],
            [['--concurrency', 'abc'], /Invalid concurrency/],
            [['--target', 'unknown'], /Unknown BrowserStack target/],
        ];

        for (const [argv, expected] of cases) {
            process.exitCode = undefined;
            logError.mockClear();
            await main(argv);
            expect(process.exitCode).toBe(1);
            expect(logError.mock.calls.flat().join('\n')).toMatch(expected);
        }

        expect(server.init).not.toHaveBeenCalled();
        expect(startTunnel).not.toHaveBeenCalled();
        expect(runTargets).not.toHaveBeenCalled();
    });
});
