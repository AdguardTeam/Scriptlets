import { error, type WebDriver } from 'selenium-webdriver';
import {
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import { BROWSERSTACK_TARGETS, MAX_CONSECUTIVE_TIMEOUTS, PAGE_TIMEOUT_MS } from '../../tools/browserstack/config';
import { STATUS } from '../../tools/browserstack/constants';
import {
    PAGE_READINESS_SCRIPT,
    READ_REPORTER_SCRIPT,
    runPage,
    runTarget,
    runTargets,
} from '../../tools/browserstack/runner';
import {
    type DriverSession,
    type ReporterModule,
    type ReporterResult,
    type ReporterTest,
    type TargetReport,
} from '../../tools/browserstack/types';

const passedReporter = (
    moduleName = 'module',
    testName = 'test',
): ReporterResult => ({
    moduleEnds: [{
        name: moduleName,
        status: STATUS.PASSED,
        runtime: 2,
        errors: [],
    }],
    testEnds: {
        [`${moduleName}-${testName}`]: {
            name: testName,
            fullName: [moduleName, testName],
            status: STATUS.PASSED,
            runtime: 3,
            errors: [],
            skipReason: null,
        },
    },
});

const failedReporter = (
    testStatus: string = STATUS.FAILED,
    moduleName = 'module',
    testName = 'broken test',
): ReporterResult => ({
    moduleEnds: [{
        name: moduleName,
        status: STATUS.PASSED,
        runtime: 2,
        errors: [],
    }],
    testEnds: {
        [`${moduleName}-${testName}`]: {
            name: testName,
            fullName: [moduleName, testName],
            status: testStatus,
            runtime: 3,
            errors: [{ message: 'assertion failed' }],
            skipReason: null,
        },
    },
});

const skippedReporter = (
    moduleName = 'module',
    testName = 'skipped test',
    skipReason: string | null = 'API is not supported',
): ReporterResult => ({
    moduleEnds: [{
        name: moduleName,
        status: STATUS.PASSED,
        runtime: 2,
        errors: [],
    }],
    testEnds: {
        [`${moduleName}-${testName}`]: {
            name: testName,
            fullName: [moduleName, testName],
            status: STATUS.SKIPPED,
            runtime: null,
            errors: [],
            skipReason,
        },
    },
});

const zeroTestSummary = { passed: 0, failed: 0, skipped: 0 };

/**
 * Minimal fake Selenium driver for runner tests.
 */
interface FakeDriverOptions {
    sessionId?: string;
    noSessionId?: boolean;
    sessionBrowserVersion?: string | null;
    driverBrowserVersion?: string | null;
    readiness?: (fileName: string) => boolean;
    onGet?: (url: string) => void | Promise<void>;
    onReadReporter?: (
        fileName: string,
        url: string,
    ) => ReporterResult | null | undefined | Promise<ReporterResult | null | undefined>;
    quitError?: Error;
    setTimeoutsError?: Error;
}

const createFakeDriver = (options: FakeDriverOptions = {}) => {
    let currentFileName = '';
    let currentUrl = '';
    const getCalls: string[] = [];
    const waitCalls: Array<{ timeout?: number; message?: string }> = [];
    const executeScriptCalls: string[] = [];
    const quit = vi.fn(async () => {
        if (options.quitError) {
            throw options.quitError;
        }
    });
    const setTimeouts = vi.fn(async () => {
        if (options.setTimeoutsError) {
            throw options.setTimeoutsError;
        }
    });

    const driver = {
        manage: vi.fn(() => ({
            setTimeouts,
        })),
        get: vi.fn(async (url: string) => {
            getCalls.push(url);
            currentUrl = url;
            const segments = url.split('/');
            currentFileName = segments[segments.length - 1] || '';
            if (options.onGet) {
                await options.onGet(url);
            }
        }),
        wait: vi.fn(async (
            condition: () => unknown,
            timeout?: number,
            message?: string,
        ) => {
            waitCalls.push({ timeout, message });
            const result = await condition();
            if (!result) {
                throw new error.TimeoutError(message ?? 'timeout');
            }
            return result;
        }),
        executeScript: vi.fn(async (script: string) => {
            executeScriptCalls.push(script);
            if (script === PAGE_READINESS_SCRIPT) {
                return options.readiness ? options.readiness(currentFileName) : true;
            }
            if (script === READ_REPORTER_SCRIPT) {
                if (options.onReadReporter) {
                    return options.onReadReporter(currentFileName, currentUrl);
                }
                return passedReporter();
            }
            throw new Error('Unexpected executeScript call');
        }),
        getSession: vi.fn(async () => {
            const id = options.noSessionId ? '' : (options.sessionId ?? 'session-id');
            const sessionBrowserVersion = options.sessionBrowserVersion !== undefined
                ? options.sessionBrowserVersion
                : (options.driverBrowserVersion ?? '131.0.0');
            return {
                getId: () => id,
                getCapabilities: () => ({
                    get: (key: string) => (key === 'browserVersion' ? sessionBrowserVersion : null),
                }),
            };
        }),
        getCapabilities: vi.fn(async () => ({
            get: (key: string) => (
                key === 'browserVersion' ? (options.driverBrowserVersion ?? null) : null
            ),
        })),
        quit,
    };

    return {
        driver: driver as unknown as WebDriver,
        getCalls,
        waitCalls,
        executeScriptCalls,
        quit,
        setTimeouts,
    };
};

const createFakeSession = (
    fakeDriver: ReturnType<typeof createFakeDriver>,
): DriverSession & { close: ReturnType<typeof vi.fn> } => {
    const close = vi.fn(async () => {
        await fakeDriver.quit();
    });
    return {
        driver: fakeDriver.driver,
        close,
    };
};

const createSessionsDriver = (sessions: DriverSession[]) => vi.fn(async () => {
    const session = sessions.shift();
    if (!session) {
        throw new Error('unexpected attempt');
    }
    return session;
});

const target = BROWSERSTACK_TARGETS[0];

describe('BrowserStack runner', () => {
    it('waits for all browser libraries and runEnd before reading results', async () => {
        [PAGE_READINESS_SCRIPT, READ_REPORTER_SCRIPT].forEach((script) => {
            expect(script).not.toMatch(/=>/);
            expect(script).not.toMatch(/\bconst\b/);
            expect(script).not.toMatch(/\blet\b/);
        });

        const evaluateReadiness = (window: Record<string, unknown>) => (
            // eslint-disable-next-line @typescript-eslint/no-implied-eval
            new Function('window', PAGE_READINESS_SCRIPT)(window)
        );
        const completeWindow = {
            QUnit: {},
            sinon: {},
            JsReporters: {},
            jsReporter: { testsFinished: true },
        };
        expect(evaluateReadiness(completeWindow)).toBe(true);
        expect(evaluateReadiness({
            ...completeWindow,
            jsReporter: { testsFinished: false },
        })).toBe(false);
        ['QUnit', 'sinon', 'JsReporters', 'jsReporter'].forEach((key) => {
            const window = { ...completeWindow } as Record<string, unknown>;
            delete window[key];
            expect(evaluateReadiness(window)).toBe(false);
        });

        const modules: ReporterModule[] = [
            {
                name: 'one', status: STATUS.PASSED, runtime: 1, errors: [],
            },
            {
                name: 'two', status: STATUS.PASSED, runtime: 2, errors: [],
            },
        ];
        const tests: Record<string, ReporterTest> = {
            a: {
                name: 'a',
                fullName: ['one', 'a'],
                status: STATUS.PASSED,
                runtime: 1,
                errors: [],
                skipReason: null,
            },
            b: {
                name: 'b',
                fullName: ['two', 'b'],
                status: STATUS.PASSED,
                runtime: 2,
                errors: [],
                skipReason: null,
            },
        };
        // eslint-disable-next-line @typescript-eslint/no-implied-eval
        const extracted = new Function('window', READ_REPORTER_SCRIPT)({
            jsReporter: { moduleEnds: modules, testEnds: tests },
        });
        expect(extracted).toEqual({ moduleEnds: modules, testEnds: tests });

        const fake = createFakeDriver();
        const result = await runPage(fake.driver, 'http://127.0.0.1:1234/helpers-noop.html');
        expect(result.status).toBe(STATUS.PASSED);
        expect(fake.executeScriptCalls).toEqual([PAGE_READINESS_SCRIPT, READ_REPORTER_SCRIPT]);
    });

    it('extracts fullName and skipReason for skipped tests', () => {
        const modules: ReporterModule[] = [{
            name: 'module',
            status: STATUS.PASSED,
            runtime: 1,
            errors: [],
        }];
        const skippedTest = {
            name: 'skipped test',
            fullName: ['module', 'nested', 'skipped test'],
            status: STATUS.SKIPPED,
            runtime: null,
            errors: [],
        };
        const evaluate = (window: Record<string, unknown>) => (
            // eslint-disable-next-line @typescript-eslint/no-implied-eval
            new Function('window', READ_REPORTER_SCRIPT)(window)
        );

        const withReason = evaluate({
            jsReporter: {
                moduleEnds: modules,
                testEnds: { t1: skippedTest },
            },
            __skipReasons: {
                'module > nested > skipped test': 'API is not supported',
            },
        });
        expect(withReason.testEnds.t1.fullName).toEqual(['module', 'nested', 'skipped test']);
        expect(withReason.testEnds.t1.skipReason).toBe('API is not supported');

        const withoutReason = evaluate({
            jsReporter: {
                moduleEnds: modules,
                testEnds: { t1: skippedTest },
            },
            __skipReasons: {},
        });
        expect(withoutReason.testEnds.t1.fullName).toEqual(['module', 'nested', 'skipped test']);
        expect(withoutReason.testEnds.t1.skipReason).toBeNull();

        const withoutMap = evaluate({
            jsReporter: {
                moduleEnds: modules,
                testEnds: { t1: skippedTest },
            },
        });
        expect(withoutMap.testEnds.t1.skipReason).toBeNull();
    });

    it('uses a 120 second timeout for every page', async () => {
        expect(PAGE_TIMEOUT_MS).toBe(120000);
        const fake = createFakeDriver();
        const session = createFakeSession(fake);
        const result = await runTarget(
            target,
            ['a.html', 'b.html'],
            'http://127.0.0.1:1234',
            async () => session,
        );
        expect(result.status).toBe(STATUS.PASSED);
        expect(fake.setTimeouts).toHaveBeenCalledTimes(1);
        expect(fake.setTimeouts).toHaveBeenCalledWith({ pageLoad: PAGE_TIMEOUT_MS });
        expect(fake.waitCalls).toHaveLength(2);
        fake.waitCalls.forEach(({ timeout }) => {
            expect(timeout).toBe(120000);
        });
    });

    it('marks a page infra and stops the cycle on driver errors', async () => {
        const errorCases: Array<{
            options: FakeDriverOptions;
            expected: RegExp;
        }> = [
            {
                options: {
                    onGet: () => {
                        throw new Error('load failed');
                    },
                },
                expected: /load failed/,
            },
            {
                options: {
                    onReadReporter: () => {
                        throw new Error('extraction failed');
                    },
                },
                expected: /extraction failed/,
            },
        ];

        for (let i = 0; i < errorCases.length; i += 1) {
            const singleFake = createFakeDriver(errorCases[i].options);
            const singleSession = createFakeSession(singleFake);
            const singleCreateDriver = vi.fn(async () => singleSession);
            const singleResult = await runTarget(
                target,
                ['a.html'],
                'http://127.0.0.1:1234',
                singleCreateDriver,
            );
            expect(singleResult.status).toBe(STATUS.INFRA);
            expect(singleResult.error).toMatch(errorCases[i].expected);
            expect(singleResult.attempts).toBe(1);
            expect(singleResult.pages).toHaveLength(1);
            expect(singleResult.pages[0]).toEqual({
                fileName: 'a.html',
                status: STATUS.INFRA,
                modules: [],
                tests: {},
                summary: zeroTestSummary,
                skipReason: null,
                error: expect.stringMatching(errorCases[i].expected),
            });
            expect(singleResult.summary).toEqual({
                pages: {
                    passed: 0,
                    failed: 0,
                    skipped: 0,
                    infra: 1,
                    timeout: 0,
                    notRun: 0,
                },
                tests: zeroTestSummary,
            });
            expect(singleResult.pages.some((page) => page.status === STATUS.FAILED)).toBe(false);
            expect(singleCreateDriver).toHaveBeenCalledTimes(1);
            expect(singleSession.close).toHaveBeenCalledTimes(1);

            const multiFake = createFakeDriver(errorCases[i].options);
            const multiSession = createFakeSession(multiFake);
            const multiCreateDriver = vi.fn(async () => multiSession);
            const multiResult = await runTarget(
                target,
                ['a.html', 'b.html', 'c.html'],
                'http://127.0.0.1:1234',
                multiCreateDriver,
            );
            expect(multiResult.status).toBe(STATUS.NOT_RUN);
            expect(multiResult.error).toMatch(errorCases[i].expected);
            expect(multiResult.attempts).toBe(1);
            expect(multiResult.pages.map((page) => page.fileName)).toEqual([
                'a.html',
                'b.html',
                'c.html',
            ]);
            expect(multiResult.pages.map((page) => page.status)).toEqual([
                STATUS.INFRA,
                STATUS.NOT_RUN,
                STATUS.NOT_RUN,
            ]);
            expect(multiResult.pages[0].error).toMatch(errorCases[i].expected);
            expect(multiResult.pages[1]).toEqual({
                fileName: 'b.html',
                status: STATUS.NOT_RUN,
                modules: [],
                tests: {},
                summary: zeroTestSummary,
                skipReason: null,
                error: null,
            });
            expect(multiResult.pages[2]).toEqual({
                fileName: 'c.html',
                status: STATUS.NOT_RUN,
                modules: [],
                tests: {},
                summary: zeroTestSummary,
                skipReason: null,
                error: null,
            });
            expect(multiResult.summary).toEqual({
                pages: {
                    passed: 0,
                    failed: 0,
                    skipped: 0,
                    infra: 1,
                    timeout: 0,
                    notRun: 2,
                },
                tests: zeroTestSummary,
            });
            expect(multiResult.pages.some((page) => page.status === STATUS.FAILED)).toBe(false);
            expect(multiCreateDriver).toHaveBeenCalledTimes(1);
            expect(multiSession.close).toHaveBeenCalledTimes(1);
        }
    });

    it('preserves earlier pages and resumes from the first infra page on retry', async () => {
        const connectionLoss = Object.assign(new Error('connection reset'), { code: 'ECONNRESET' });
        const fakeOne = createFakeDriver({
            sessionId: 'session-1',
            sessionBrowserVersion: '131.0',
            onReadReporter: (fileName) => {
                if (fileName === 'a.html') {
                    return passedReporter();
                }
                throw connectionLoss;
            },
        });
        const fakeTwo = createFakeDriver({
            sessionId: 'session-2',
            sessionBrowserVersion: '132.0',
            onReadReporter: (fileName) => {
                if (fileName === 'b.html') {
                    return failedReporter(STATUS.FAILED);
                }
                return passedReporter();
            },
        });
        const sessionOne = createFakeSession(fakeOne);
        const sessionTwo = createFakeSession(fakeTwo);
        const createDriver = createSessionsDriver([sessionOne, sessionTwo]);

        const result = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.FAILED);
        expect(result.attempts).toBe(2);
        expect(result.sessionIds).toEqual(['session-1', 'session-2']);
        expect(result.actualBrowserVersion).toBe('132.0');
        expect(result.pages).toHaveLength(3);
        expect(result.pages.map((page) => page.fileName)).toEqual(['a.html', 'b.html', 'c.html']);
        expect(result.pages.map((page) => page.status)).toEqual([
            STATUS.PASSED,
            STATUS.FAILED,
            STATUS.PASSED,
        ]);
        expect(result.pages[1].error).toMatch(/test "broken test" \(failed\)/);
        expect(result.error).toMatch(/b\.html \(failed\)/);
        expect(result.error).not.toMatch(/connection reset/);
        expect(result.summary).toEqual({
            pages: {
                passed: 2,
                failed: 1,
                skipped: 0,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            tests: {
                passed: 2,
                failed: 1,
                skipped: 0,
            },
        });
        expect(fakeTwo.getCalls).toEqual([
            'http://127.0.0.1:1234/b.html',
            'http://127.0.0.1:1234/c.html',
        ]);
        expect(createDriver).toHaveBeenCalledTimes(2);
        expect(sessionOne.close).toHaveBeenCalledTimes(1);
        expect(sessionTwo.close).toHaveBeenCalledTimes(1);
    });

    it('marks a lost session page as infra, leaves the rest not-run and resumes on retry from it', async () => {
        const fakeOne = createFakeDriver({
            sessionId: 'session-1',
            sessionBrowserVersion: '131.0',
            onReadReporter: (fileName) => {
                if (fileName === 'a.html') {
                    return passedReporter();
                }
                throw new error.NoSuchSessionError('lost session');
            },
        });
        const fakeTwo = createFakeDriver({
            sessionId: 'session-2',
            sessionBrowserVersion: '132.0',
        });
        const sessionOne = createFakeSession(fakeOne);
        const sessionTwo = createFakeSession(fakeTwo);
        const createDriver = createSessionsDriver([sessionOne, sessionTwo]);

        const result = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.PASSED);
        expect(result.error).toBeNull();
        expect(result.attempts).toBe(2);
        expect(result.sessionIds).toEqual(['session-1', 'session-2']);
        expect(result.actualBrowserVersion).toBe('132.0');
        expect(result.pages).toHaveLength(3);
        expect(result.pages.map((page) => page.fileName)).toEqual(['a.html', 'b.html', 'c.html']);
        result.pages.forEach((page) => {
            expect(page.status).toBe(STATUS.PASSED);
        });
        expect(result.summary).toEqual({
            pages: {
                passed: 3,
                failed: 0,
                skipped: 0,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            tests: {
                passed: 3,
                failed: 0,
                skipped: 0,
            },
        });
        expect(fakeTwo.getCalls).toEqual([
            'http://127.0.0.1:1234/b.html',
            'http://127.0.0.1:1234/c.html',
        ]);
        expect(createDriver).toHaveBeenCalledTimes(2);
        expect(sessionOne.close).toHaveBeenCalledTimes(1);
        expect(sessionTwo.close).toHaveBeenCalledTimes(1);
    });

    it('does not rerun failed or timed-out pages when retrying after a lost session', async () => {
        const fakeOne = createFakeDriver({
            sessionId: 'session-1',
            readiness: (fileName) => fileName !== 'b.html',
            onReadReporter: (fileName) => {
                if (fileName === 'a.html') {
                    return failedReporter(STATUS.FAILED);
                }
                if (fileName === 'c.html') {
                    throw new error.NoSuchSessionError('lost session');
                }
                return passedReporter();
            },
        });
        const fakeTwo = createFakeDriver({ sessionId: 'session-2' });
        const sessionOne = createFakeSession(fakeOne);
        const sessionTwo = createFakeSession(fakeTwo);
        const createDriver = createSessionsDriver([sessionOne, sessionTwo]);

        const result = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html', 'd.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.TIMEOUT);
        expect(result.attempts).toBe(2);
        expect(result.sessionIds).toEqual(['session-1', 'session-2']);
        expect(result.pages.map((page) => page.status)).toEqual([
            STATUS.FAILED,
            STATUS.TIMEOUT,
            STATUS.PASSED,
            STATUS.PASSED,
        ]);
        expect(fakeOne.getCalls).toEqual([
            'http://127.0.0.1:1234/a.html',
            'http://127.0.0.1:1234/b.html',
            'http://127.0.0.1:1234/c.html',
        ]);
        expect(fakeTwo.getCalls).toEqual([
            'http://127.0.0.1:1234/c.html',
            'http://127.0.0.1:1234/d.html',
        ]);
        expect(createDriver).toHaveBeenCalledTimes(2);
        expect(sessionOne.close).toHaveBeenCalledTimes(1);
        expect(sessionTwo.close).toHaveBeenCalledTimes(1);
    });

    it('fails a target on failed tests without retrying the page', async () => {
        const fake = createFakeDriver({
            onReadReporter: () => failedReporter(STATUS.FAILED),
        });
        const session = createFakeSession(fake);
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );
        expect(result.status).toBe(STATUS.FAILED);
        expect(result.attempts).toBe(1);
        expect(result.pages).toHaveLength(1);
        expect(result.pages[0].status).toBe(STATUS.FAILED);
        expect(result.pages[0].error).toMatch(/test "broken test" \(failed\)/);
        expect(result.pages[0].summary).toEqual({ passed: 0, failed: 1, skipped: 0 });
        expect(result.pages[0].skipReason).toBeNull();
        expect(result.error).toMatch(/a\.html \(failed\)/);
        expect(result.summary).toEqual({
            pages: {
                passed: 0,
                failed: 1,
                skipped: 0,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            tests: { passed: 0, failed: 1, skipped: 0 },
        });
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('marks a skipped page skipped with its skip reason', async () => {
        const fake = createFakeDriver({
            onReadReporter: () => skippedReporter('module', 'skipped test', 'API missing'),
        });
        const session = createFakeSession(fake);
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );
        expect(result.status).toBe(STATUS.SKIPPED);
        expect(result.error).toBeNull();
        expect(result.attempts).toBe(1);
        expect(result.pages).toHaveLength(1);
        expect(result.pages[0].status).toBe(STATUS.SKIPPED);
        expect(result.pages[0].error).toBeNull();
        expect(result.pages[0].skipReason).toBe('API missing');
        expect(result.pages[0].summary).toEqual({ passed: 0, failed: 0, skipped: 1 });
        const pageTest = result.pages[0].tests['module-skipped test'];
        expect(pageTest.skipReason).toBe('API missing');
        expect(pageTest.fullName).toEqual(['module', 'skipped test']);
        expect(result.summary).toEqual({
            pages: {
                passed: 0,
                failed: 0,
                skipped: 1,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            tests: { passed: 0, failed: 0, skipped: 1 },
        });
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('continues after failed and skipped QUnit pages without retrying', async () => {
        const fake = createFakeDriver({
            onReadReporter: (fileName) => {
                if (fileName === 'a.html') {
                    return failedReporter(STATUS.FAILED, 'a module', 'a broken test');
                }
                if (fileName === 'b.html') {
                    return skippedReporter('b module', 'b skipped test', 'b skipped reason');
                }
                return passedReporter('c module', 'c test');
            },
        });
        const session = createFakeSession(fake);
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.FAILED);
        expect(result.error).toMatch(/a\.html \(failed\)/);
        expect(result.attempts).toBe(1);
        expect(result.sessionIds).toEqual(['session-id']);
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(fake.getCalls).toEqual([
            'http://127.0.0.1:1234/a.html',
            'http://127.0.0.1:1234/b.html',
            'http://127.0.0.1:1234/c.html',
        ]);
        expect(result.pages).toHaveLength(3);
        expect(result.pages.map((page) => page.fileName)).toEqual(['a.html', 'b.html', 'c.html']);
        expect(result.pages.map((page) => page.status)).toEqual([
            STATUS.FAILED,
            STATUS.SKIPPED,
            STATUS.PASSED,
        ]);
        expect(result.pages[0].summary).toEqual({ passed: 0, failed: 1, skipped: 0 });
        expect(result.pages[1].error).toBeNull();
        expect(result.pages[1].skipReason).toBe('b skipped reason');
        expect(result.pages[1].summary).toEqual({ passed: 0, failed: 0, skipped: 1 });
        expect(result.pages[1].tests['b module-b skipped test'].skipReason).toBe('b skipped reason');
        expect(result.pages[1].tests['b module-b skipped test'].fullName).toEqual([
            'b module',
            'b skipped test',
        ]);
        expect(result.pages[2].summary).toEqual({ passed: 1, failed: 0, skipped: 0 });
        expect(result.summary).toEqual({
            pages: {
                passed: 1,
                failed: 1,
                skipped: 1,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            tests: { passed: 1, failed: 1, skipped: 1 },
        });
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('folds mixed passed, skipped and failed pages', async () => {
        const skippedCaseFake = createFakeDriver({
            onReadReporter: (fileName) => (
                fileName === 'a.html'
                    ? passedReporter()
                    : skippedReporter('module', 'skipped test', 'not supported')
            ),
        });
        const skippedCaseResult = await runTarget(
            target,
            ['a.html', 'b.html'],
            'http://127.0.0.1:1234',
            async () => createFakeSession(skippedCaseFake),
        );
        expect(skippedCaseResult.status).toBe(STATUS.SKIPPED);
        expect(skippedCaseResult.error).toBeNull();
        expect(skippedCaseResult.pages.map((page) => page.status)).toEqual([
            STATUS.PASSED,
            STATUS.SKIPPED,
        ]);
        expect(skippedCaseResult.summary).toEqual({
            pages: {
                passed: 1,
                failed: 0,
                skipped: 1,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            tests: { passed: 1, failed: 0, skipped: 1 },
        });

        const failedCaseFake = createFakeDriver({
            onReadReporter: (fileName) => (
                fileName === 'a.html'
                    ? failedReporter(STATUS.FAILED)
                    : skippedReporter('module', 'skipped test', 'not supported')
            ),
        });
        const failedCaseResult = await runTarget(
            target,
            ['a.html', 'b.html'],
            'http://127.0.0.1:1234',
            async () => createFakeSession(failedCaseFake),
        );
        expect(failedCaseResult.status).toBe(STATUS.FAILED);
        expect(failedCaseResult.error).toMatch(/a\.html \(failed\)/);
        expect(failedCaseResult.pages.map((page) => page.status)).toEqual([
            STATUS.FAILED,
            STATUS.SKIPPED,
        ]);
        expect(failedCaseResult.summary).toEqual({
            pages: {
                passed: 0,
                failed: 1,
                skipped: 1,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            tests: { passed: 0, failed: 1, skipped: 1 },
        });
    });

    it('marks a timed out page as timeout and continues in the same session', async () => {
        const fake = createFakeDriver({
            readiness: (fileName) => fileName !== 'b.html',
        });
        const session = createFakeSession(fake);
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.TIMEOUT);
        expect(result.attempts).toBe(1);
        expect(result.sessionIds).toEqual(['session-id']);
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(fake.setTimeouts).toHaveBeenCalledTimes(1);
        expect(result.pages).toHaveLength(3);
        expect(result.pages.map((page) => page.status)).toEqual([
            STATUS.PASSED,
            STATUS.TIMEOUT,
            STATUS.PASSED,
        ]);
        expect(result.pages[1]).toEqual({
            fileName: 'b.html',
            status: STATUS.TIMEOUT,
            modules: [],
            tests: {},
            summary: zeroTestSummary,
            skipReason: null,
            error: 'Timed out waiting for test page b.html to finish',
        });
        expect(result.error).toMatch(/b\.html \(timeout\)/);
        expect(result.summary).toEqual({
            pages: {
                passed: 2,
                failed: 0,
                skipped: 0,
                infra: 0,
                timeout: 1,
                notRun: 0,
            },
            tests: { passed: 2, failed: 0, skipped: 0 },
        });
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('marks a page timeout when readiness script times out with ScriptTimeoutError', async () => {
        const fake = createFakeDriver({
            readiness: (fileName) => {
                if (fileName === 'b.html') {
                    throw new error.ScriptTimeoutError('readiness script timeout');
                }
                return true;
            },
        });
        const session = createFakeSession(fake);
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.TIMEOUT);
        expect(result.attempts).toBe(1);
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(result.pages.map((page) => page.status)).toEqual([
            STATUS.PASSED,
            STATUS.TIMEOUT,
            STATUS.PASSED,
        ]);
        expect(result.pages[1].error).toBe('readiness script timeout');
        expect(result.error).toMatch(/b\.html \(timeout\)/);
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('stops a target after consecutive page timeouts and leaves remaining pages not-run', async () => {
        const fake = createFakeDriver({
            readiness: (fileName) => !['b.html', 'c.html', 'd.html'].includes(fileName),
        });
        const session = createFakeSession(fake);
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html', 'd.html', 'e.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.NOT_RUN);
        expect(result.attempts).toBe(1);
        expect(result.error).toMatch(
            new RegExp(`stopped after ${MAX_CONSECUTIVE_TIMEOUTS} consecutive page timeouts`),
        );
        expect(result.pages.map((page) => page.status)).toEqual([
            STATUS.PASSED,
            STATUS.TIMEOUT,
            STATUS.TIMEOUT,
            STATUS.TIMEOUT,
            STATUS.NOT_RUN,
        ]);
        expect(result.pages[4].error).toBeNull();
        expect(fake.getCalls).toEqual([
            'http://127.0.0.1:1234/a.html',
            'http://127.0.0.1:1234/b.html',
            'http://127.0.0.1:1234/c.html',
            'http://127.0.0.1:1234/d.html',
        ]);
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('does not count page timeouts separated by passed pages as consecutive', async () => {
        const fake = createFakeDriver({
            readiness: (fileName) => !['a.html', 'c.html', 'e.html'].includes(fileName),
        });
        const session = createFakeSession(fake);
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html', 'd.html', 'e.html', 'f.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.TIMEOUT);
        expect(result.attempts).toBe(1);
        expect(result.pages.map((page) => page.status)).toEqual([
            STATUS.TIMEOUT,
            STATUS.PASSED,
            STATUS.TIMEOUT,
            STATUS.PASSED,
            STATUS.TIMEOUT,
            STATUS.PASSED,
        ]);
        expect(fake.getCalls).toHaveLength(6);
        expect(createDriver).toHaveBeenCalledTimes(1);
    });

    it('keeps the consecutive timeout count across session loss retries', async () => {
        const firstFake = createFakeDriver({
            sessionId: 'session-1',
            readiness: (fileName) => !['a.html', 'b.html'].includes(fileName),
            onReadReporter: (fileName) => {
                if (fileName === 'c.html') {
                    throw new error.NoSuchSessionError('lost session');
                }
                return passedReporter();
            },
        });
        const secondFake = createFakeDriver({
            sessionId: 'session-2',
            readiness: (fileName) => !['c.html', 'd.html', 'e.html'].includes(fileName),
        });
        const createDriver = createSessionsDriver([
            createFakeSession(firstFake),
            createFakeSession(secondFake),
        ]);

        const result = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html', 'd.html', 'e.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.NOT_RUN);
        expect(result.attempts).toBe(2);
        expect(result.error).toMatch(
            new RegExp(`stopped after ${MAX_CONSECUTIVE_TIMEOUTS} consecutive page timeouts`),
        );
        expect(result.pages.map((page) => page.status)).toEqual([
            STATUS.TIMEOUT,
            STATUS.TIMEOUT,
            STATUS.TIMEOUT,
            STATUS.NOT_RUN,
            STATUS.NOT_RUN,
        ]);
        expect(secondFake.getCalls).toEqual(['http://127.0.0.1:1234/c.html']);
        expect(createDriver).toHaveBeenCalledTimes(2);
    });

    it('resets the consecutive timeout count after an evaluation error', async () => {
        const fake = createFakeDriver({
            readiness: (fileName) => !['a.html', 'b.html', 'd.html'].includes(fileName),
            onReadReporter: (fileName) => {
                if (fileName === 'c.html') {
                    throw new error.JavascriptError('ReferenceError: abort');
                }
                return passedReporter();
            },
        });
        const session = createFakeSession(fake);
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html', 'd.html', 'e.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.TIMEOUT);
        expect(result.attempts).toBe(1);
        expect(result.error).not.toMatch(/stopped after/);
        expect(result.pages.map((page) => page.status)).toEqual([
            STATUS.TIMEOUT,
            STATUS.TIMEOUT,
            STATUS.FAILED,
            STATUS.TIMEOUT,
            STATUS.PASSED,
        ]);
        expect(fake.getCalls).toEqual([
            'http://127.0.0.1:1234/a.html',
            'http://127.0.0.1:1234/b.html',
            'http://127.0.0.1:1234/c.html',
            'http://127.0.0.1:1234/d.html',
            'http://127.0.0.1:1234/e.html',
        ]);
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('marks all pages not-run and status not-run when session creation fails', async () => {
        const createDriver = vi.fn(async () => {
            throw new Error('cannot create session');
        });

        const result = await runTarget(
            target,
            ['a.html', 'b.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.NOT_RUN);
        expect(result.error).toMatch(/cannot create session/);
        expect(result.attempts).toBe(1);
        expect(result.pages).toHaveLength(2);
        result.pages.forEach((page, index) => {
            expect(page).toEqual({
                fileName: ['a.html', 'b.html'][index],
                status: STATUS.NOT_RUN,
                modules: [],
                tests: {},
                summary: zeroTestSummary,
                skipReason: null,
                error: null,
            });
        });
        expect(result.summary).toEqual({
            pages: {
                passed: 0,
                failed: 0,
                skipped: 0,
                infra: 0,
                timeout: 0,
                notRun: 2,
            },
            tests: zeroTestSummary,
        });
        expect(createDriver).toHaveBeenCalledTimes(1);
    });

    it('retries retryable session creation errors before the first page', async () => {
        const fake = createFakeDriver();
        const session = createFakeSession(fake);
        let calls = 0;
        const createDriver = vi.fn(async () => {
            calls += 1;
            if (calls === 1) {
                throw new error.SessionNotCreatedError('session busy');
            }
            return session;
        });

        const result = await runTarget(
            target,
            ['a.html', 'b.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.PASSED);
        expect(result.error).toBeNull();
        expect(result.attempts).toBe(2);
        expect(result.sessionIds).toEqual(['session-id']);
        expect(createDriver).toHaveBeenCalledTimes(2);
        expect(result.pages).toHaveLength(2);
        result.pages.forEach((page) => {
            expect(page.status).toBe(STATUS.PASSED);
        });
        expect(result.summary.pages.passed).toBe(2);
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('stops after three retryable session creation failures with all pages not-run', async () => {
        const createDriver = vi.fn(async () => {
            throw new error.SessionNotCreatedError('still could not create');
        });

        const result = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.NOT_RUN);
        expect(result.error).toMatch(/still could not create/);
        expect(result.attempts).toBe(3);
        expect(createDriver).toHaveBeenCalledTimes(3);
        expect(result.pages).toHaveLength(3);
        result.pages.forEach((page) => {
            expect(page.status).toBe(STATUS.NOT_RUN);
            expect(page.error).toBeNull();
        });
        expect(result.summary).toEqual({
            pages: {
                passed: 0,
                failed: 0,
                skipped: 0,
                infra: 0,
                timeout: 0,
                notRun: 3,
            },
            tests: zeroTestSummary,
        });
    });

    it('records a malformed reporter as failed page and continues', async () => {
        const fake = createFakeDriver({
            onReadReporter: (fileName) => {
                if (fileName === 'a.html') {
                    return { moduleEnds: [], testEnds: {} };
                }
                return passedReporter();
            },
        });
        const session = createFakeSession(fake);
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html', 'b.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.FAILED);
        expect(result.error).toMatch(/a\.html \(failed\)/);
        expect(result.attempts).toBe(1);
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(result.pages).toHaveLength(2);
        expect(result.pages[0]).toEqual({
            fileName: 'a.html',
            status: STATUS.FAILED,
            modules: [],
            tests: {},
            summary: zeroTestSummary,
            skipReason: null,
            error: expect.stringMatching(/Malformed reporter result for a\.html/),
        });
        expect(result.pages[1].status).toBe(STATUS.PASSED);
        expect(result.summary).toEqual({
            pages: {
                passed: 1,
                failed: 1,
                skipped: 0,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            tests: { passed: 1, failed: 0, skipped: 0 },
        });
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('marks an evaluate exception as a failed unreadable reporter and continues', async () => {
        const evaluateErrors = [
            new error.JavascriptError('ReferenceError: abort'),
            new error.JavascriptError('Runtime.evaluate threw exception: ReferenceError: abort'),
            new Error('unknown error: Runtime.evaluate threw exception: ReferenceError: abort'),
            new Error('evaluate failed: poisoned global'),
        ];
        for (let i = 0; i < evaluateErrors.length; i += 1) {
            const evaluateError = evaluateErrors[i];
            const fake = createFakeDriver({
                onReadReporter: (fileName) => {
                    if (fileName === 'a.html') {
                        throw evaluateError;
                    }
                    return passedReporter();
                },
            });
            const session = createFakeSession(fake);
            const createDriver = vi.fn(async () => session);

            const result = await runTarget(
                target,
                ['a.html', 'b.html'],
                'http://127.0.0.1:1234',
                createDriver,
            );

            expect(result.status).toBe(STATUS.FAILED);
            expect(result.attempts).toBe(1);
            expect(result.pages[0]).toEqual({
                fileName: 'a.html',
                status: STATUS.FAILED,
                modules: [],
                tests: {},
                summary: zeroTestSummary,
                skipReason: null,
                error: expect.stringMatching(/Malformed reporter result for a\.html/),
            });
            expect(result.pages[0].error).toContain(evaluateError.message);
            expect(result.pages[1].status).toBe(STATUS.PASSED);
            expect(fake.getCalls).toEqual([
                'http://127.0.0.1:1234/a.html',
                'http://127.0.0.1:1234/b.html',
            ]);
            expect(createDriver).toHaveBeenCalledTimes(1);
            expect(session.close).toHaveBeenCalledTimes(1);
        }
    });

    it('reports a teardown failure after a failed page without retrying', async () => {
        const fake = createFakeDriver({
            onReadReporter: () => failedReporter(STATUS.FAILED),
        });
        const session = createFakeSession(fake);
        session.close.mockRejectedValueOnce(new error.NoSuchSessionError('close failed'));
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.FAILED);
        expect(result.attempts).toBe(1);
        expect(result.error).toMatch(/teardown failed: close failed/);
        expect(result.pages).toHaveLength(1);
        expect(result.pages[0].status).toBe(STATUS.FAILED);
        expect(result.pages[0].error).toMatch(/test "broken test" \(failed\)/);
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('includes a quit failure in the error of a failed driver attempt', async () => {
        const fake = createFakeDriver({
            onGet: () => {
                throw new Error('load failed');
            },
        });
        const session = createFakeSession(fake);
        session.close.mockRejectedValueOnce(new Error('quit failed'));
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.INFRA);
        expect(result.attempts).toBe(1);
        expect(result.error).toMatch(/load failed/);
        expect(result.error).toMatch(/quit failed/);
        expect(result.pages[0].status).toBe(STATUS.INFRA);
        expect(result.pages[0].error).toBe('load failed');
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('retries a lost session even when teardown also fails', async () => {
        const firstFake = createFakeDriver({
            sessionId: 'session-1',
            onReadReporter: (fileName) => {
                if (fileName === 'a.html') {
                    throw new error.NoSuchSessionError('lost session');
                }
                return passedReporter();
            },
        });
        const secondFake = createFakeDriver({ sessionId: 'session-2' });
        const firstSession = createFakeSession(firstFake);
        firstSession.close.mockRejectedValueOnce(new Error('quit failed'));
        const secondSession = createFakeSession(secondFake);
        const createDriver = createSessionsDriver([firstSession, secondSession]);

        const result = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.PASSED);
        expect(result.error).toBeNull();
        expect(result.attempts).toBe(2);
        expect(result.sessionIds).toEqual(['session-1', 'session-2']);
        expect(result.pages[0].status).toBe(STATUS.PASSED);
        expect(createDriver).toHaveBeenCalledTimes(2);
        expect(firstSession.close).toHaveBeenCalledTimes(1);
        expect(secondSession.close).toHaveBeenCalledTimes(1);
    });

    it('leaves the running and unreached pages not-run when the run is shut down', async () => {
        let continueRun = true;
        const fake = createFakeDriver({
            onGet: (url) => {
                if (url.endsWith('/b.html')) {
                    continueRun = false;
                }
            },
        });
        const session = createFakeSession(fake);
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html'],
            'http://127.0.0.1:1234',
            createDriver,
            () => continueRun,
        );

        expect(result.status).toBe(STATUS.NOT_RUN);
        expect(result.error).toMatch(/shut down/);
        expect(result.attempts).toBe(1);
        expect(result.pages).toHaveLength(3);
        expect(result.pages.map((page) => page.status)).toEqual([
            STATUS.PASSED,
            STATUS.NOT_RUN,
            STATUS.NOT_RUN,
        ]);
        expect(result.pages[1].error).toBeNull();
        expect(result.pages[2].error).toBeNull();
        expect(result.summary).toEqual({
            pages: {
                passed: 1,
                failed: 0,
                skipped: 0,
                infra: 0,
                timeout: 0,
                notRun: 2,
            },
            tests: { passed: 1, failed: 0, skipped: 0 },
        });
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(session.close).toHaveBeenCalledTimes(1);

        const earlyCreateDriver = vi.fn();
        const earlyResult = await runTarget(
            target,
            ['a.html', 'b.html'],
            'http://127.0.0.1:1234',
            earlyCreateDriver,
            () => false,
        );
        expect(earlyCreateDriver).not.toHaveBeenCalled();
        expect(earlyResult.status).toBe(STATUS.NOT_RUN);
        expect(earlyResult.error).toMatch(/shut down/);
        expect(earlyResult.attempts).toBe(0);
        expect(earlyResult.pages).toHaveLength(2);
        earlyResult.pages.forEach((page, index) => {
            expect(page).toEqual({
                fileName: ['a.html', 'b.html'][index],
                status: STATUS.NOT_RUN,
                modules: [],
                tests: {},
                summary: zeroTestSummary,
                skipReason: null,
                error: null,
            });
        });
        expect(earlyResult.summary).toEqual({
            pages: {
                passed: 0,
                failed: 0,
                skipped: 0,
                infra: 0,
                timeout: 0,
                notRun: 2,
            },
            tests: zeroTestSummary,
        });

        let closed = false;
        const retryFake = createFakeDriver({
            onReadReporter: (fileName) => {
                if (fileName === 'a.html') {
                    return passedReporter();
                }
                throw new error.NoSuchSessionError('lost session');
            },
        });
        const retrySession = createFakeSession(retryFake);
        retrySession.close.mockImplementation(async () => {
            await retryFake.quit();
            closed = true;
        });
        const retryCreateDriver = vi.fn(async () => retrySession);
        const retryResult = await runTarget(
            target,
            ['a.html', 'b.html', 'c.html'],
            'http://127.0.0.1:1234',
            retryCreateDriver,
            () => !closed,
        );
        expect(retryResult.status).toBe(STATUS.NOT_RUN);
        expect(retryResult.error).toMatch(/shut down/);
        expect(retryResult.attempts).toBe(1);
        expect(retryResult.pages.map((page) => page.status)).toEqual([
            STATUS.PASSED,
            STATUS.NOT_RUN,
            STATUS.NOT_RUN,
        ]);
        expect(retryResult.pages[1].error).toBeNull();
        expect(retryResult.pages[2].error).toBeNull();
        expect(retryCreateDriver).toHaveBeenCalledTimes(1);
    });

    it('does not retry when teardown fails after successful pages', async () => {
        const fake = createFakeDriver();
        const session = createFakeSession(fake);
        const closeError = new error.NoSuchSessionError('close failed');
        session.close.mockRejectedValueOnce(closeError);
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.FAILED);
        expect(result.attempts).toBe(1);
        expect(result.pages).toHaveLength(1);
        expect(result.pages[0].status).toBe(STATUS.PASSED);
        expect(result.error).toMatch(/teardown failed: close failed/);
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('quits the driver on success failure and session loss', async () => {
        const successFake = createFakeDriver();
        const successSession = createFakeSession(successFake);
        const successResult = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            async () => successSession,
        );
        expect(successResult.status).toBe(STATUS.PASSED);
        expect(successSession.close).toHaveBeenCalledTimes(1);
        expect(successFake.quit).toHaveBeenCalledTimes(1);

        const failureFake = createFakeDriver({
            onReadReporter: () => failedReporter(STATUS.FAILED),
        });
        const failureSession = createFakeSession(failureFake);
        const failureResult = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            async () => failureSession,
        );
        expect(failureResult.status).toBe(STATUS.FAILED);
        expect(failureSession.close).toHaveBeenCalledTimes(1);
        expect(failureFake.quit).toHaveBeenCalledTimes(1);

        const lossFakeOne = createFakeDriver({
            sessionId: 'session-1',
            onReadReporter: () => {
                throw new error.NoSuchSessionError('lost session');
            },
        });
        const lossFakeTwo = createFakeDriver({ sessionId: 'session-2' });
        const lossSessionOne = createFakeSession(lossFakeOne);
        const lossSessionTwo = createFakeSession(lossFakeTwo);
        const lossResult = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            createSessionsDriver([lossSessionOne, lossSessionTwo]),
        );
        expect(lossResult.status).toBe(STATUS.PASSED);
        expect(lossSessionOne.close).toHaveBeenCalledTimes(1);
        expect(lossSessionTwo.close).toHaveBeenCalledTimes(1);
        expect(lossFakeOne.quit).toHaveBeenCalledTimes(1);
        expect(lossFakeTwo.quit).toHaveBeenCalledTimes(1);
    });

    it('returns not-run target reports for missing sessions and completes the other targets', async () => {
        const targets = BROWSERSTACK_TARGETS.slice(0, 3);
        const createDriver = vi.fn(async (selectedTarget: typeof target) => {
            if (selectedTarget.id === targets[1].id) {
                throw new Error('cannot create session');
            }
            return createFakeSession(createFakeDriver({
                sessionId: `session-${selectedTarget.id}`,
            }));
        });
        const onTargetResult = vi.fn<(result: TargetReport) => void>();

        const results = await runTargets(
            targets,
            ['a.html'],
            'http://127.0.0.1:1234',
            createDriver,
            1,
            onTargetResult,
        );

        expect(results.map((result) => result.target.id)).toEqual(targets.map((item) => item.id));
        expect(results.map((result) => result.status)).toEqual([
            STATUS.PASSED,
            STATUS.NOT_RUN,
            STATUS.PASSED,
        ]);
        expect(results[1].error).toMatch(/cannot create session/);
        expect(results[1].attempts).toBe(1);
        expect(results[1].pages).toHaveLength(1);
        expect(results[1].pages[0].status).toBe(STATUS.NOT_RUN);
        expect(results[1].pages[0].error).toBeNull();
        expect(results[1].summary).toEqual({
            pages: {
                passed: 0,
                failed: 0,
                skipped: 0,
                infra: 0,
                timeout: 0,
                notRun: 1,
            },
            tests: zeroTestSummary,
        });
        expect(onTargetResult).toHaveBeenCalledTimes(3);
        expect(createDriver).toHaveBeenCalledTimes(3);
    });

    it('records every remote session id and the actual browser version', async () => {
        const fake = createFakeDriver({
            sessionId: 'remote-session-1',
            sessionBrowserVersion: '131.0.6778.86',
        });
        const session = createFakeSession(fake);
        const result = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            async () => session,
        );

        expect(result.status).toBe(STATUS.PASSED);
        expect(result.sessionIds).toEqual(['remote-session-1']);
        expect(result.actualBrowserVersion).toBe('131.0.6778.86');
        expect(result.actualBrowserVersion).not.toBe(target.browserVersion);

        const fallbackFake = createFakeDriver({
            sessionId: 'remote-session-2',
            sessionBrowserVersion: null,
            driverBrowserVersion: '130.0.6723.58',
        });
        const fallbackSession = createFakeSession(fallbackFake);
        const fallbackResult = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            async () => fallbackSession,
        );
        expect(fallbackResult.sessionIds).toEqual(['remote-session-2']);
        expect(fallbackResult.actualBrowserVersion).toBe('130.0.6723.58');
    });

    it('records the session id before setting page timeouts', async () => {
        const fake = createFakeDriver({
            sessionId: 'remote-before-timeouts',
            setTimeoutsError: new Error('set timeouts failed'),
        });
        const session = createFakeSession(fake);
        const createDriver = vi.fn(async () => session);

        const result = await runTarget(
            target,
            ['a.html', 'b.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.NOT_RUN);
        expect(result.error).toMatch(/set timeouts failed/);
        expect(result.sessionIds).toEqual(['remote-before-timeouts']);
        expect(result.pages.every((page) => page.status === STATUS.NOT_RUN)).toBe(true);
        expect(fake.setTimeouts).toHaveBeenCalledTimes(1);
        expect(fake.getCalls).toEqual([]);
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('fails a target when the remote session has no id', async () => {
        const fake = createFakeDriver({ noSessionId: true });
        const session = createFakeSession(fake);
        const createDriver = vi.fn(async () => session);
        const result = await runTarget(
            target,
            ['a.html', 'b.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.NOT_RUN);
        expect(result.attempts).toBe(1);
        expect(result.error).toMatch(/session ID/);
        expect(result.pages).toHaveLength(2);
        result.pages.forEach((page) => {
            expect(page.status).toBe(STATUS.NOT_RUN);
            expect(page.error).toBeNull();
        });
        expect(result.summary).toEqual({
            pages: {
                passed: 0,
                failed: 0,
                skipped: 0,
                infra: 0,
                timeout: 0,
                notRun: 2,
            },
            tests: zeroTestSummary,
        });
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(session.close).toHaveBeenCalledTimes(1);
    });
});
