import { error, type WebDriver } from 'selenium-webdriver';

import { SKIP_REASON_SEPARATOR } from '../../tests/skip-reason';
import { MAX_CONSECUTIVE_TIMEOUTS, PAGE_TIMEOUT_MS } from './config';
import { STATUS } from './constants';
import { createNotRunTargetReport, getErrorMessage } from './helpers';
import {
    aggregatePageResult,
    buildTargetSummary,
    createNotRunPage,
    foldPageStatuses,
    getTargetError,
} from './results';
import {
    BrowserStackShutdownError,
    TargetTeardownError,
    mapWithConcurrency,
    withRetries,
} from './scheduler';
import {
    type BrowserStackTarget,
    type DriverFactory,
    type DriverSession,
    type PageResult,
    type ReporterResult,
    type TargetReport,
} from './types';

/**
 * ES5 readiness check for old browsers: QUnit, Sinon and js-reporters are
 * loaded, and js-reporters has emitted runEnd.
 */
export const PAGE_READINESS_SCRIPT = [
    'return Boolean(',
    '    window.QUnit',
    '    && window.sinon',
    '    && window.JsReporters',
    '    && window.jsReporter',
    '    && window.jsReporter.testsFinished',
    ');',
].join('\n');

/**
 * ES5 result extraction: returns all modules and tests of the page with
 * their full names and skip reasons.
 */
export const READ_REPORTER_SCRIPT = [
    'var reporter = window.jsReporter;',
    'if (!reporter) {',
    '    return null;',
    '}',
    'var moduleEnds = reporter.moduleEnds || [];',
    'var modules = [];',
    'var skipReasons = window.__skipReasons || {};',
    'var i;',
    'var j;',
    'for (i = 0; i < moduleEnds.length; i += 1) {',
    '    var moduleEnd = moduleEnds[i];',
    '    modules.push({',
    '        name: moduleEnd.name,',
    '        status: moduleEnd.status,',
    '        runtime: moduleEnd.runtime,',
    '        errors: moduleEnd.errors || []',
    '    });',
    '}',
    'var testEnds = {};',
    'var testKeys = Object.keys(reporter.testEnds || {});',
    'for (i = 0; i < testKeys.length; i += 1) {',
    '    var key = testKeys[i];',
    '    var testEnd = reporter.testEnds[key];',
    '    var fullName = [];',
    '    if (Object.prototype.toString.call(testEnd.fullName) === \'[object Array]\') {',
    '        for (j = 0; j < testEnd.fullName.length; j += 1) {',
    '            fullName.push(testEnd.fullName[j]);',
    '        }',
    '    }',
    `    var skipKey = fullName.join(${JSON.stringify(SKIP_REASON_SEPARATOR)});`,
    '    var skipReason = null;',
    '    if (Object.prototype.hasOwnProperty.call(skipReasons, skipKey)) {',
    '        var storedReason = skipReasons[skipKey];',
    '        if (typeof storedReason === \'string\' && storedReason.length > 0) {',
    '            skipReason = storedReason;',
    '        }',
    '    }',
    '    testEnds[key] = {',
    '        name: testEnd.name,',
    '        status: testEnd.status,',
    '        runtime: testEnd.runtime,',
    '        errors: testEnd.errors || [],',
    '        fullName: fullName,',
    '        skipReason: skipReason',
    '    };',
    '}',
    'return {',
    '    moduleEnds: modules,',
    '    testEnds: testEnds',
    '};',
].join('\n');

/**
 * Extracts the file name from a test page URL.
 *
 * @param url Test page URL.
 * @returns File name.
 */
const getFileNameFromUrl = (url: string): string => {
    try {
        const parsed = new URL(url);
        const segments = parsed.pathname.split('/').filter(Boolean);
        const last = segments[segments.length - 1];
        return last ? decodeURIComponent(last) : url;
    } catch {
        return url;
    }
};

/**
 * Reads one capability from a Selenium Capabilities object or plain object.
 *
 * @param capabilities Capabilities container.
 * @param key Capability name.
 * @returns String capability value or null.
 */
const readCapabilityValue = (capabilities: unknown, key: string): string | null => {
    if (!capabilities || typeof capabilities !== 'object') {
        return null;
    }
    const { get } = capabilities as { get?: unknown };
    const value = typeof get === 'function'
        ? (get as (name: string) => unknown).call(capabilities, key)
        : (capabilities as Record<string, unknown>)[key];
    return typeof value === 'string' && value !== '' ? value : null;
};

/**
 * Extracts the actual remote browser version from capabilities.
 *
 * @param capabilities Selenium capabilities.
 * @returns Actual browser version or null.
 */
const extractActualBrowserVersion = (capabilities: unknown): string | null => {
    const keys = ['browserVersion', 'version', 'browser_version'];
    for (let i = 0; i < keys.length; i += 1) {
        const value = readCapabilityValue(capabilities, keys[i]);
        if (value) {
            return value;
        }
    }
    return null;
};

/**
 * Reads the actual browser version from the session or driver capabilities.
 *
 * @param driver Selenium driver.
 * @param session Selenium session.
 * @returns Actual browser version or null.
 */
const readActualBrowserVersion = async (
    driver: WebDriver,
    session: Awaited<ReturnType<WebDriver['getSession']>> | null,
): Promise<string | null> => {
    let version = session && typeof session.getCapabilities === 'function'
        ? extractActualBrowserVersion(session.getCapabilities())
        : null;
    if (!version && typeof driver.getCapabilities === 'function') {
        try {
            version = extractActualBrowserVersion(await driver.getCapabilities());
        } catch {
            version = null;
        }
    }
    return version;
};

/**
 * Builds the test page URL.
 *
 * @param baseUrl Base server URL.
 * @param fileName Test page file name.
 * @returns Full test page URL.
 */
const buildPageUrl = (baseUrl: string, fileName: string): string => {
    const normalizedBase = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
    return `${normalizedBase}/${encodeURIComponent(fileName)}`;
};

/**
 * Returns whether an error is an exception of script evaluation in the page,
 * e.g. a scriptlet which changed globals of the page. The page remains usable
 * and its reporter cannot be read, so this is not a lost session.
 *
 * @param caught Thrown error.
 * @returns Whether the error is a script evaluation exception.
 */
const isEvaluationException = (caught: unknown): boolean => {
    if (caught instanceof error.JavascriptError) {
        return true;
    }
    const message = getErrorMessage(caught);
    return message.includes('Runtime.evaluate threw exception')
        || message.toLowerCase().includes('evaluate failed');
};

/**
 * Runs one QUnit page on the remote browser and aggregates its result.
 *
 * @param driver Selenium driver.
 * @param url Test page URL.
 * @returns Page result; malformed reporter data yields a failed page.
 * @throws When the page cannot be loaded, timed out, or breaks the
 * evaluation of a script.
 */
export const runPage = async (driver: WebDriver, url: string): Promise<PageResult> => {
    const fileName = getFileNameFromUrl(url);
    await driver.get(url);
    await driver.wait<boolean>(
        async () => driver.executeScript<boolean>(PAGE_READINESS_SCRIPT),
        PAGE_TIMEOUT_MS,
        `Timed out waiting for test page ${fileName} to finish`,
    );
    const reporter = await driver.executeScript<ReporterResult>(READ_REPORTER_SCRIPT);
    return aggregatePageResult(fileName, reporter);
};

/**
 * Runs all pages for one target with infrastructure retries.
 *
 * Failed, timed out and skipped pages do not stop the target by themselves.
 * A retry starts from the first not-run or infra page and keeps pages which
 * already finished. A series of consecutive page timeouts stops the target
 * with its remaining pages left not-run.
 *
 * @param target BrowserStack target.
 * @param files Test page file names.
 * @param baseUrl Base server URL.
 * @param createDriver Selenium session factory.
 * @param shouldContinue Returns false after shutdown/watchdog.
 * @returns Target report (always returned, never thrown for target failures).
 */
export const runTarget = async (
    target: BrowserStackTarget,
    files: readonly string[],
    baseUrl: string,
    createDriver: DriverFactory,
    shouldContinue: () => boolean = () => true,
): Promise<TargetReport> => {
    const startedAt = Date.now();
    const pages = files.map((fileName) => createNotRunPage(fileName));
    const report: TargetReport = {
        target,
        status: STATUS.NOT_RUN,
        sessionIds: [],
        actualBrowserVersion: null,
        attempts: 0,
        durationMs: 0,
        pages,
        summary: buildTargetSummary(pages),
        error: null,
    };
    let failure: unknown = null;
    let forceFailed = false;
    let consecutiveTimeouts = 0;

    const finish = (): TargetReport => {
        report.durationMs = Date.now() - startedAt;
        report.summary = buildTargetSummary(report.pages);
        const status = forceFailed ? STATUS.FAILED : foldPageStatuses(report.pages);
        const causeMessage = failure ? getErrorMessage(failure) : null;
        report.status = status;
        report.error = getTargetError(target, status, report.pages, causeMessage);
        return report;
    };

    const markPagesNotRunFrom = (fromIndex: number): void => {
        for (let index = fromIndex; index < pages.length; index += 1) {
            pages[index] = createNotRunPage(files[index]);
        }
    };

    const findFirstPendingIndex = (): number => {
        for (let index = 0; index < pages.length; index += 1) {
            const pageStatus = pages[index].status;
            if (pageStatus === STATUS.NOT_RUN || pageStatus === STATUS.INFRA) {
                return index;
            }
        }
        return pages.length;
    };

    const createShutdownError = (): BrowserStackShutdownError => new BrowserStackShutdownError(
        `BrowserStack run was shut down during target ${target.id}`,
    );

    if (files.length === 0) {
        failure = new Error(`No test files to run for target ${target.id}`);
        forceFailed = true;
        return finish();
    }
    if (!shouldContinue()) {
        failure = new BrowserStackShutdownError(
            `BrowserStack run was shut down before target ${target.id} started`,
        );
        return finish();
    }

    try {
        await withRetries(async (attempt) => {
            const startIndex = findFirstPendingIndex();
            if (!shouldContinue()) {
                throw createShutdownError();
            }
            report.attempts = attempt;

            let session: DriverSession | null = null;
            let attemptError: unknown = null;
            let closeError: unknown = null;

            try {
                session = await createDriver(target);
                const {
                    driver,
                } = session;
                const remoteSession = typeof driver.getSession === 'function'
                    ? await driver.getSession()
                    : null;
                const sessionId = remoteSession && typeof remoteSession.getId === 'function'
                    ? remoteSession.getId()
                    : '';
                if (!sessionId) {
                    throw new Error(`BrowserStack session for ${target.id} did not provide a session ID`);
                }
                report.sessionIds.push(sessionId);
                await driver.manage().setTimeouts({
                    pageLoad: PAGE_TIMEOUT_MS,
                });
                const actualVersion = await readActualBrowserVersion(driver, remoteSession);
                if (actualVersion) {
                    report.actualBrowserVersion = actualVersion;
                }

                for (let index = startIndex; index < files.length; index += 1) {
                    if (!shouldContinue()) {
                        throw createShutdownError();
                    }
                    const fileName = files[index];
                    let pageResult: PageResult;
                    try {
                        pageResult = await runPage(driver, buildPageUrl(baseUrl, fileName));
                    } catch (caught) {
                        if (!shouldContinue()) {
                            throw createShutdownError();
                        }
                        if (
                            caught instanceof error.TimeoutError
                            || caught instanceof error.ScriptTimeoutError
                        ) {
                            pages[index] = {
                                ...createNotRunPage(fileName),
                                status: STATUS.TIMEOUT,
                                error: getErrorMessage(caught),
                            };
                            consecutiveTimeouts += 1;
                            if (consecutiveTimeouts >= MAX_CONSECUTIVE_TIMEOUTS) {
                                throw new Error(
                                    `Target ${target.id} stopped after `
                                    + `${consecutiveTimeouts} consecutive page timeouts`,
                                );
                            }
                            continue;
                        }
                        if (isEvaluationException(caught)) {
                            const errorMessage = getErrorMessage(caught);
                            pages[index] = {
                                ...createNotRunPage(fileName),
                                status: STATUS.FAILED,
                                error: `Malformed reporter result for ${fileName}: ${errorMessage}`,
                            };
                            consecutiveTimeouts = 0;
                            continue;
                        }
                        pages[index] = {
                            ...createNotRunPage(fileName),
                            status: STATUS.INFRA,
                            error: getErrorMessage(caught),
                        };
                        throw caught;
                    }
                    if (!shouldContinue()) {
                        throw createShutdownError();
                    }
                    pages[index] = pageResult;
                    consecutiveTimeouts = 0;
                }
            } catch (caught) {
                attemptError = caught;
            } finally {
                if (session) {
                    try {
                        await session.close();
                    } catch (caught) {
                        closeError = caught;
                    }
                }
            }

            if (attemptError && closeError) {
                throw new AggregateError(
                    [attemptError, closeError],
                    `BrowserStack session for ${target.id} failed and its teardown failed`,
                );
            }
            if (attemptError) {
                // eslint-disable-next-line @typescript-eslint/no-throw-literal
                throw attemptError;
            }
            if (closeError) {
                throw new TargetTeardownError(
                    `BrowserStack session for ${target.id} teardown failed: ${getErrorMessage(closeError)}`,
                );
            }
        }, {
            shouldContinue,
        });
    } catch (caught) {
        if (caught instanceof TargetTeardownError) {
            failure = caught;
            forceFailed = true;
        } else if (!shouldContinue()) {
            markPagesNotRunFrom(findFirstPendingIndex());
            failure = createShutdownError();
        } else {
            failure = caught;
        }
    }

    return finish();
};

/**
 * Runs all targets with bounded concurrency and reports each finished target
 * through the callback immediately.
 *
 * @param targets BrowserStack targets.
 * @param files Test page file names.
 * @param baseUrl Base server URL.
 * @param createDriver Selenium session factory.
 * @param concurrency Maximum concurrent targets.
 * @param onTargetResult Callback for every completed target.
 * @param shouldContinue Returns false after shutdown/watchdog.
 * @returns Target reports in matrix order.
 */
export const runTargets = async (
    targets: readonly BrowserStackTarget[],
    files: readonly string[],
    baseUrl: string,
    createDriver: DriverFactory,
    concurrency: number,
    onTargetResult: (result: TargetReport) => void,
    shouldContinue: () => boolean = () => true,
): Promise<TargetReport[]> => mapWithConcurrency(targets, concurrency, async (target) => {
    if (!shouldContinue()) {
        const skipped = createNotRunTargetReport(
            target,
            new BrowserStackShutdownError(
                `BrowserStack run was shut down before target ${target.id} started`,
            ).message,
            files,
        );
        onTargetResult(skipped);
        return skipped;
    }
    const result = await runTarget(target, files, baseUrl, createDriver, shouldContinue);
    onTargetResult(result);
    return result;
});
