import { error, type WebDriver } from 'selenium-webdriver';
import {
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import { BROWSERSTACK_TARGETS, PAGE_TIMEOUT_MS } from '../../tools/browserstack/config';
import { STATUS } from '../../tools/browserstack/constants';
import {
    PAGE_READINESS_SCRIPT,
    READ_REPORTER_SCRIPT,
    runPage,
    runTarget,
    runTargets,
} from '../../tools/browserstack/runner';
import {
    type DriverFactory,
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
            status: STATUS.PASSED,
            runtime: 3,
            errors: [],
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
            status: testStatus,
            runtime: 3,
            errors: [{ message: 'assertion failed' }],
        },
    },
});

/**
 * Minimal fake Selenium driver for runner tests.
 */
interface FakeDriverOptions {
    sessionId?: string;
    noSessionId?: boolean;
    sessionBrowserVersion?: string | null;
    driverBrowserVersion?: string | null;
    readiness?: () => boolean;
    onGet?: (url: string) => void | Promise<void>;
    onReadReporter?: (
        fileName: string,
        url: string,
    ) => ReporterResult | null | undefined | Promise<ReporterResult | null | undefined>;
    quitError?: Error;
}

const createFakeDriver = (options: FakeDriverOptions = {}) => {
    let currentFileName = '';
    let currentUrl = '';
    const waitCalls: Array<{ timeout?: number; message?: string }> = [];
    const executeScriptCalls: string[] = [];
    const quit = vi.fn(async () => {
        if (options.quitError) {
            throw options.quitError;
        }
    });
    const setTimeouts = vi.fn(async () => undefined);

    const driver = {
        manage: vi.fn(() => ({
            setTimeouts,
        })),
        get: vi.fn(async (url: string) => {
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
                return options.readiness ? options.readiness() : true;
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
                name: 'a', status: STATUS.PASSED, runtime: 1, errors: [],
            },
            b: {
                name: 'b', status: STATUS.PASSED, runtime: 2, errors: [],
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

    it('preserves a failed page after load and extraction exceptions', async () => {
        const cases: Array<{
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

        for (let i = 0; i < cases.length; i += 1) {
            const fake = createFakeDriver(cases[i].options);
            const session = createFakeSession(fake);
            // eslint-disable-next-line no-await-in-loop
            const result = await runTarget(
                target,
                ['a.html'],
                'http://127.0.0.1:1234',
                async () => session,
            );
            expect(result.status).toBe(STATUS.FAILED);
            expect(result.attempts).toBe(1);
            expect(result.pages).toHaveLength(1);
            const page = result.pages[0];
            expect(page.fileName).toBe('a.html');
            expect(page.status).toBe(STATUS.FAILED);
            expect(page.modules).toEqual([]);
            expect(page.tests).toEqual({});
            expect(page.error).toMatch(cases[i].expected);
            expect(result.error).toMatch(cases[i].expected);
            expect(session.close).toHaveBeenCalledTimes(1);
        }
    });

    it('preserves partial reports after terminal target errors', async () => {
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
                if (fileName === 'a.html') {
                    return passedReporter();
                }
                return failedReporter();
            },
        });
        const sessionOne = createFakeSession(fakeOne);
        const sessionTwo = createFakeSession(fakeTwo);
        const sessions = [sessionOne, sessionTwo];
        const createDriver = vi.fn(async () => {
            const session = sessions.shift();
            if (!session) {
                throw new Error('unexpected attempt');
            }
            return session;
        }) as unknown as DriverFactory;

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
        expect(result.pages.map((page) => page.fileName)).toEqual(['a.html', 'b.html']);
        expect(result.pages[0].status).toBe(STATUS.PASSED);
        expect(result.pages[1].status).toBe(STATUS.FAILED);
        expect(result.pages[1].error).toMatch(/test "broken test" \(failed\)/);
        expect(result.error).toMatch(/broken test/);
        expect(result.error).not.toMatch(/connection reset/);
        expect(sessionOne.close).toHaveBeenCalledTimes(1);
        expect(sessionTwo.close).toHaveBeenCalledTimes(1);
    });

    it('passes a target after session loss without retaining earlier attempt pages', async () => {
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
        const sessions = [sessionOne, sessionTwo];
        const createDriver = vi.fn(async () => {
            const session = sessions.shift();
            if (!session) {
                throw new Error('unexpected attempt');
            }
            return session;
        }) as unknown as DriverFactory;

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
        expect(result.pages.map((page) => page.fileName)).toEqual(['a.html', 'b.html', 'c.html']);
        result.pages.forEach((page) => {
            expect(page.status).toBe(STATUS.PASSED);
        });
        expect(sessionOne.close).toHaveBeenCalledTimes(1);
        expect(sessionTwo.close).toHaveBeenCalledTimes(1);
    });

    it('fails a target on failed tests without retrying the page', async () => {
        const statuses = [STATUS.FAILED, 'skipped'];
        for (let i = 0; i < statuses.length; i += 1) {
            const status = statuses[i];
            const fake = createFakeDriver({
                onReadReporter: () => failedReporter(status),
            });
            const session = createFakeSession(fake);
            const createDriver = vi.fn(async () => session) as unknown as DriverFactory;

            // eslint-disable-next-line no-await-in-loop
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
            expect(result.pages[0].error).toMatch(new RegExp(`test "broken test" \\(${status}\\)`));
            expect(result.error).toMatch(new RegExp(`test "broken test" \\(${status}\\)`));
            expect(createDriver).toHaveBeenCalledTimes(1);
            expect(session.close).toHaveBeenCalledTimes(1);
        }
    });

    it('preserves the primary page error when close also fails', async () => {
        const fake = createFakeDriver({
            onReadReporter: () => failedReporter(STATUS.FAILED),
        });
        const session = createFakeSession(fake);
        session.close.mockRejectedValueOnce(new error.NoSuchSessionError('close failed'));
        const createDriver = vi.fn(async () => session) as unknown as DriverFactory;

        const result = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            createDriver,
        );

        expect(result.status).toBe(STATUS.FAILED);
        expect(result.attempts).toBe(1);
        expect(result.error).toMatch(/test "broken test" \(failed\)/);
        expect(result.error).not.toMatch(/close failed/);
        expect(createDriver).toHaveBeenCalledTimes(1);
        expect(session.close).toHaveBeenCalledTimes(1);
    });

    it('does not retry when teardown fails after successful pages', async () => {
        const fake = createFakeDriver();
        const session = createFakeSession(fake);
        const closeError = new error.NoSuchSessionError('close failed');
        session.close.mockRejectedValueOnce(closeError);
        const createDriver = vi.fn(async () => session) as unknown as DriverFactory;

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
        const sessions = [lossSessionOne, lossSessionTwo];
        const lossResult = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            async () => {
                const session = sessions.shift();
                if (!session) {
                    throw new Error('unexpected attempt');
                }
                return session;
            },
        );
        expect(lossResult.status).toBe(STATUS.PASSED);
        expect(lossSessionOne.close).toHaveBeenCalledTimes(1);
        expect(lossSessionTwo.close).toHaveBeenCalledTimes(1);
        expect(lossFakeOne.quit).toHaveBeenCalledTimes(1);
        expect(lossFakeTwo.quit).toHaveBeenCalledTimes(1);
    });

    it('returns failed target reports and completes the other targets', async () => {
        const targets = BROWSERSTACK_TARGETS.slice(0, 3);
        const createDriver = vi.fn(async (selectedTarget: typeof target) => {
            if (selectedTarget.id === targets[1].id) {
                throw new Error('cannot create session');
            }
            return createFakeSession(createFakeDriver({
                sessionId: `session-${selectedTarget.id}`,
            }));
        }) as unknown as DriverFactory;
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
            STATUS.FAILED,
            STATUS.PASSED,
        ]);
        expect(results[1].error).toMatch(/cannot create session/);
        expect(results[1].attempts).toBe(1);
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

    it('fails a target when the remote session has no id', async () => {
        const fake = createFakeDriver({ noSessionId: true });
        const session = createFakeSession(fake);
        const result = await runTarget(
            target,
            ['a.html'],
            'http://127.0.0.1:1234',
            async () => session,
        );

        expect(result.status).toBe(STATUS.FAILED);
        expect(result.attempts).toBe(1);
        expect(result.error).toMatch(/session ID/);
        expect(session.close).toHaveBeenCalledTimes(1);
    });
});
