import { type WebDriver } from 'selenium-webdriver';

import { PAGE_TIMEOUT_MS } from './config';
import { aggregatePageResult } from './results';
import {
    BrowserStackShutdownError,
    PageFailureError,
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
 * ES5 result extraction: returns all modules and tests of the page.
 */
export const READ_REPORTER_SCRIPT = [
    'var reporter = window.jsReporter;',
    'if (!reporter) {',
    '    return null;',
    '}',
    'var moduleEnds = reporter.moduleEnds || [];',
    'var modules = [];',
    'var i;',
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
    '    testEnds[key] = {',
    '        name: testEnd.name,',
    '        status: testEnd.status,',
    '        runtime: testEnd.runtime,',
    '        errors: testEnd.errors || []',
    '    };',
    '}',
    'return {',
    '    moduleEnds: modules,',
    '    testEnds: testEnds',
    '};',
].join('\n');

/**
 * Serializes a thrown value without invoking page hooks like toJSON().
 *
 * @param thrown Thrown value.
 * @returns Error message.
 */
const getErrorMessage = (thrown: unknown): string => {
    if (thrown instanceof Error) {
        return thrown.message || thrown.name;
    }
    if (typeof thrown === 'string') {
        return thrown;
    }
    try {
        return String(thrown);
    } catch {
        return 'Unknown error';
    }
};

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
 * Runs one QUnit page on the remote browser and aggregates its result.
 *
 * @param driver Selenium driver.
 * @param url Test page URL.
 * @returns Page result.
 * @throws When the page cannot be loaded, times out, or reporter data is
 * missing or malformed.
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
 * Creates an empty failed target report.
 *
 * @param target BrowserStack target.
 * @param error Failure message.
 * @returns Failed target report.
 */
const createFailedTargetReport = (
    target: BrowserStackTarget,
    error: string,
): TargetReport => ({
    target,
    status: 'failed',
    sessionIds: [],
    actualBrowserVersion: null,
    attempts: 0,
    durationMs: 0,
    pages: [],
    error,
});

/**
 * Runs all pages for one target with infrastructure retries.
 *
 * The report pages describe one attempt: the complete successful attempt, or
 * the partial pages of the last actual attempt for a terminal failure.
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
    const report: TargetReport = {
        target,
        status: 'failed',
        sessionIds: [],
        actualBrowserVersion: null,
        attempts: 0,
        durationMs: 0,
        pages: [],
        error: null,
    };
    const finish = (): TargetReport => {
        report.durationMs = Date.now() - startedAt;
        return report;
    };

    if (!shouldContinue()) {
        report.error = new BrowserStackShutdownError(
            `BrowserStack run was shut down before target ${target.id} started`,
        ).message;
        return finish();
    }
    if (files.length === 0) {
        report.error = `No test files to run for target ${target.id}`;
        return finish();
    }

    try {
        await withRetries(async (attempt) => {
            if (!shouldContinue()) {
                throw new BrowserStackShutdownError(
                    `BrowserStack run was shut down before target ${target.id} attempt ${attempt}`,
                );
            }
            report.attempts = attempt;
            const attemptPages: PageResult[] = [];
            report.pages = attemptPages;

            let session: DriverSession | null = null;
            let attemptError: unknown = null;
            let closeError: unknown = null;
            let sessionClosed = false;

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
                const actualVersion = await readActualBrowserVersion(driver, remoteSession);
                if (actualVersion) {
                    report.actualBrowserVersion = actualVersion;
                }

                for (let index = 0; index < files.length; index += 1) {
                    if (!shouldContinue()) {
                        throw new BrowserStackShutdownError(
                            `BrowserStack run was shut down during target ${target.id}`,
                        );
                    }
                    const fileName = files[index];
                    let pageResult: PageResult;
                    try {
                        // eslint-disable-next-line no-await-in-loop
                        pageResult = await runPage(driver, buildPageUrl(baseUrl, fileName));
                    } catch (caught) {
                        attemptPages.push({
                            fileName,
                            status: 'failed',
                            modules: [],
                            tests: {},
                            error: getErrorMessage(caught),
                        });
                        throw caught;
                    }
                    attemptPages.push(pageResult);
                    if (pageResult.status !== 'passed') {
                        throw new PageFailureError(
                            pageResult.error ?? `Page ${fileName} failed`,
                        );
                    }
                }

                if (
                    attemptPages.length !== files.length
                    || attemptPages.some((page) => page.status !== 'passed')
                ) {
                    throw new PageFailureError(
                        `Target ${target.id} did not complete all ${files.length} pages successfully`,
                    );
                }
            } catch (caught) {
                attemptError = caught;
            } finally {
                if (session) {
                    try {
                        await session.close();
                        sessionClosed = true;
                    } catch (caught) {
                        closeError = caught;
                    }
                }
            }

            if (attemptError) {
                // eslint-disable-next-line @typescript-eslint/no-throw-literal
                throw attemptError;
            }
            if (closeError) {
                // eslint-disable-next-line @typescript-eslint/no-throw-literal
                throw closeError;
            }
            if (!sessionClosed) {
                throw new Error(`BrowserStack session for ${target.id} was not closed`);
            }

            report.status = 'passed';
            report.error = null;
        }, {
            shouldContinue,
        });
    } catch (caught) {
        report.status = 'failed';
        report.error = getErrorMessage(caught);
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
        const skipped = createFailedTargetReport(
            target,
            new BrowserStackShutdownError(
                `BrowserStack run was shut down before target ${target.id} started`,
            ).message,
        );
        onTargetResult(skipped);
        return skipped;
    }
    const result = await runTarget(target, files, baseUrl, createDriver, shouldContinue);
    onTargetResult(result);
    return result;
});
