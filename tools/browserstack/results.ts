import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import kleur from 'kleur';

import {
    INITIAL_FULL_WATCHDOG_MINUTES,
    JOB_SETUP_MINUTES,
    MAX_JOB_TIMEOUT_MINUTES,
    MAX_WATCHDOG_MINUTES,
} from './config';
import { STATUS, getReportFileName } from './constants';
import {
    type BrowserStackCredentials,
    type BrowserStackTarget,
    type PageResult,
    type ReporterModule,
    type ReporterResult,
    type ReporterTest,
    type RunReport,
    type RunSummary,
    type Status,
    type StatusSummary,
    type TargetReport,
    type TargetSummary,
    type TestSummary,
} from './types';

/**
 * Checks that a value is a non-null plain object.
 *
 * @param value Value to check.
 * @returns Whether the value is a non-null object.
 */
const isRecord = (value: unknown): value is Record<string, unknown> => (
    typeof value === 'object' && value !== null && !Array.isArray(value)
);

/**
 * Copies the errors array of a reporter entry.
 *
 * @param value Raw errors value.
 * @param label Field label used in the error message.
 * @returns Errors array.
 * @throws When the errors field is present but not an array.
 */
const normalizeErrors = (value: unknown, label: string): unknown[] => {
    if (value === undefined || value === null) {
        return [];
    }
    if (!Array.isArray(value)) {
        throw new Error(`${label} errors must be an array`);
    }
    return [...value];
};

/**
 * Validates and copies one reporter module.
 *
 * @param raw Raw module entry.
 * @param index Module index.
 * @returns Normalized module.
 * @throws When required fields are missing or malformed.
 */
const normalizeModule = (raw: unknown, index: number): ReporterModule => {
    if (!isRecord(raw)) {
        throw new Error(`module at index ${index} must be an object`);
    }
    const {
        name,
        status,
        runtime,
        errors,
    } = raw;
    if (typeof name !== 'string' || typeof status !== 'string') {
        throw new Error(`module at index ${index} needs name and status`);
    }
    if (runtime !== undefined && runtime !== null && typeof runtime !== 'number') {
        throw new Error(`module "${name}" runtime must be a number or null`);
    }
    return {
        name,
        status,
        runtime: typeof runtime === 'number' ? runtime : null,
        errors: normalizeErrors(errors, `module "${name}"`),
    };
};

/**
 * Validates and copies one reporter test.
 *
 * @param raw Raw test entry.
 * @param key Test key.
 * @returns Normalized test.
 * @throws When required fields are missing or malformed.
 */
const normalizeTest = (raw: unknown, key: string): ReporterTest => {
    if (!isRecord(raw)) {
        throw new Error(`test "${key}" must be an object`);
    }
    const {
        name,
        fullName,
        status,
        runtime,
        errors,
        skipReason,
    } = raw;
    if (typeof name !== 'string' || typeof status !== 'string') {
        throw new Error(`test "${key}" needs name and status`);
    }
    if (
        !Array.isArray(fullName)
        || fullName.length === 0
        || !fullName.every((part) => typeof part === 'string')
    ) {
        throw new Error(`test "${name}" fullName must be a non-empty array of strings`);
    }
    if (skipReason !== undefined && skipReason !== null && typeof skipReason !== 'string') {
        throw new Error(`test "${name}" skipReason must be a string or null`);
    }
    if (runtime !== undefined && runtime !== null && typeof runtime !== 'number') {
        throw new Error(`test "${name}" runtime must be a number or null`);
    }
    return {
        name,
        fullName: [...fullName],
        status,
        runtime: typeof runtime === 'number' ? runtime : null,
        errors: normalizeErrors(errors, `test "${name}"`),
        skipReason: typeof skipReason === 'string' ? skipReason : null,
    };
};

/**
 * Counts test results by status.
 *
 * @param tests Normalized test results.
 * @returns Test summary.
 */
const summarizeTests = (tests: readonly ReporterTest[]): TestSummary => {
    const summary: TestSummary = {
        passed: 0,
        failed: 0,
        skipped: 0,
    };
    tests.forEach((test) => {
        if (test.status === STATUS.PASSED) {
            summary.passed += 1;
        } else if (test.status === STATUS.SKIPPED) {
            summary.skipped += 1;
        } else {
            summary.failed += 1;
        }
    });
    return summary;
};

/**
 * Counts statuses in a list.
 *
 * @param statuses Statuses to count.
 * @returns Status summary.
 */
const summarizeStatuses = (statuses: readonly Status[]): StatusSummary => {
    const summary: StatusSummary = {
        passed: 0,
        failed: 0,
        skipped: 0,
        infra: 0,
        timeout: 0,
        notRun: 0,
    };
    statuses.forEach((status) => {
        switch (status) {
            case STATUS.PASSED:
                summary.passed += 1;
                break;
            case STATUS.FAILED:
                summary.failed += 1;
                break;
            case STATUS.SKIPPED:
                summary.skipped += 1;
                break;
            case STATUS.INFRA:
                summary.infra += 1;
                break;
            case STATUS.TIMEOUT:
                summary.timeout += 1;
                break;
            case STATUS.NOT_RUN:
                summary.notRun += 1;
                break;
            default:
                break;
        }
    });
    return summary;
};

/**
 * Creates a not-run page result for a test file.
 *
 * @param fileName Test page file name.
 * @returns Not-run page result.
 */
export const createNotRunPage = (fileName: string): PageResult => ({
    fileName,
    status: STATUS.NOT_RUN,
    modules: [],
    tests: {},
    summary: {
        passed: 0,
        failed: 0,
        skipped: 0,
    },
    skipReason: null,
    error: null,
});

/**
 * Aggregates all modules and tests of a page into a fail-closed result.
 *
 * @param fileName Test page file name.
 * @param reporter Raw js-reporters result.
 * @returns Page result; malformed reporter data yields a failed page.
 */
export const aggregatePageResult = (
    fileName: string,
    reporter: ReporterResult,
): PageResult => {
    try {
        if (!isRecord(reporter)) {
            throw new Error('expected an object');
        }
        const {
            moduleEnds,
            testEnds,
        } = reporter as unknown as Record<string, unknown>;
        if (!Array.isArray(moduleEnds) || moduleEnds.length === 0) {
            throw new Error('moduleEnds must be a non-empty array');
        }
        if (!isRecord(testEnds) || Object.keys(testEnds).length === 0) {
            throw new Error('testEnds must be a non-empty object');
        }
        const modules = moduleEnds.map((entry, index) => normalizeModule(entry, index));
        const tests: Record<string, ReporterTest> = {};
        Object.entries(testEnds).forEach(([key, entry]) => {
            tests[key] = normalizeTest(entry, key);
        });

        const failures: string[] = [];
        modules.forEach((module) => {
            if (module.status !== STATUS.PASSED && module.status !== STATUS.SKIPPED) {
                failures.push(`module "${module.name}" (${module.status})`);
            }
        });
        const testValues = Object.values(tests);
        testValues.forEach((test) => {
            if (test.status !== STATUS.PASSED && test.status !== STATUS.SKIPPED) {
                failures.push(`test "${test.name}" (${test.status})`);
            }
        });

        const hasSkipped = modules.some((module) => module.status === STATUS.SKIPPED)
            || testValues.some((test) => test.status === STATUS.SKIPPED);
        let status: Status = STATUS.PASSED;
        if (failures.length > 0) {
            status = STATUS.FAILED;
        } else if (hasSkipped) {
            status = STATUS.SKIPPED;
        }

        const skipReasons: string[] = [];
        testValues.forEach((test) => {
            if (
                test.status === STATUS.SKIPPED
                && test.skipReason
                && !skipReasons.includes(test.skipReason)
            ) {
                skipReasons.push(test.skipReason);
            }
        });

        return {
            fileName,
            status,
            modules,
            tests,
            summary: summarizeTests(testValues),
            skipReason: skipReasons.length > 0 ? skipReasons.join('; ') : null,
            error: failures.length === 0
                ? null
                : `Page ${fileName} failed: ${failures.join(', ')}`,
        };
    } catch (caught) {
        const detail = caught instanceof Error ? caught.message : String(caught);
        return {
            fileName,
            status: STATUS.FAILED,
            modules: [],
            tests: {},
            summary: {
                passed: 0,
                failed: 0,
                skipped: 0,
            },
            skipReason: null,
            error: `Malformed reporter result for ${fileName}: ${detail}`,
        };
    }
};

const STATUS_SEVERITY: Record<Status, number> = {
    [STATUS.PASSED]: 0,
    [STATUS.SKIPPED]: 1,
    [STATUS.FAILED]: 2,
    [STATUS.TIMEOUT]: 3,
    [STATUS.INFRA]: 4,
    [STATUS.NOT_RUN]: 5,
};

/**
 * Folds page statuses by severity.
 *
 * @param pages Page results.
 * @returns Worst page status, or passed for an empty list.
 */
export const foldPageStatuses = (pages: readonly PageResult[]): Status => {
    let result: Status = STATUS.PASSED;
    pages.forEach((page) => {
        if (STATUS_SEVERITY[page.status] > STATUS_SEVERITY[result]) {
            result = page.status;
        }
    });
    return result;
};

/**
 * Builds the summary of pages and tests for one target.
 *
 * @param pages Page results.
 * @returns Target summary.
 */
export const buildTargetSummary = (pages: readonly PageResult[]): TargetSummary => {
    const tests: TestSummary = {
        passed: 0,
        failed: 0,
        skipped: 0,
    };
    pages.forEach((page) => {
        tests.passed += page.summary.passed;
        tests.failed += page.summary.failed;
        tests.skipped += page.summary.skipped;
    });
    return {
        pages: summarizeStatuses(pages.map((page) => page.status)),
        tests,
    };
};

/**
 * Builds the summary of targets, pages and tests for a complete run.
 *
 * @param targets Target reports.
 * @returns Run summary.
 */
export const buildRunSummary = (targets: readonly TargetReport[]): RunSummary => {
    const pageStatuses: Status[] = [];
    const tests: TestSummary = {
        passed: 0,
        failed: 0,
        skipped: 0,
    };
    targets.forEach((target) => {
        target.pages.forEach((page) => {
            pageStatuses.push(page.status);
        });
        tests.passed += target.summary.tests.passed;
        tests.failed += target.summary.tests.failed;
        tests.skipped += target.summary.tests.skipped;
    });
    return {
        targets: summarizeStatuses(targets.map((target) => target.status)),
        pages: summarizeStatuses(pageStatuses),
        tests,
    };
};

/**
 * Builds the target error for a target status.
 *
 * @param target BrowserStack target.
 * @param status Target status.
 * @param pages Page results.
 * @param causeMessage Original attempt error message.
 * @returns Target error, or null for passed and skipped targets.
 */
export const getTargetError = (
    target: BrowserStackTarget,
    status: Status,
    pages: readonly PageResult[],
    causeMessage: string | null = null,
): string | null => {
    if (status === STATUS.PASSED || status === STATUS.SKIPPED) {
        return null;
    }
    if (causeMessage) {
        return causeMessage;
    }
    const details = pages
        .filter((page) => page.status !== STATUS.PASSED && page.status !== STATUS.SKIPPED)
        .map((page) => `${page.fileName} (${page.status}: ${page.error ?? 'no error'})`)
        .join('; ');
    return details
        ? `Target ${target.id} ${status}: ${details}`
        : `Target ${target.id} ${status}`;
};

/**
 * Full-run watchdog and job timeout values in minutes.
 */
export interface FullTimeouts {
    watchdogMinutes: number;
    jobTimeoutMinutes: number;
}

/**
 * Checks that the full-run timeouts fit the allowed job limits.
 *
 * @param watchdogMinutes Full-run watchdog timeout in minutes.
 * @param jobTimeoutMinutes Full-run job timeout in minutes.
 * @throws When either value exceeds the allowed maximum.
 */
const assertTimeoutsWithinLimits = (
    watchdogMinutes: number,
    jobTimeoutMinutes: number,
): void => {
    if (watchdogMinutes > MAX_WATCHDOG_MINUTES) {
        throw new Error(
            `Calculated full-run watchdog ${watchdogMinutes} minutes exceeds the `
            + `${MAX_WATCHDOG_MINUTES}-minute limit`,
        );
    }
    if (jobTimeoutMinutes > MAX_JOB_TIMEOUT_MINUTES) {
        throw new Error(
            `Calculated full-run job timeout ${jobTimeoutMinutes} minutes exceeds the `
            + `${MAX_JOB_TIMEOUT_MINUTES}-minute limit`,
        );
    }
};

/**
 * Returns the initial full-run timeouts used before the first green full run.
 *
 * @returns Watchdog and job timeout in minutes.
 * @throws When the configured values exceed the allowed maximums.
 */
export const getInitialFullTimeouts = (): FullTimeouts => {
    const watchdogMinutes = INITIAL_FULL_WATCHDOG_MINUTES;
    const jobTimeoutMinutes = watchdogMinutes + JOB_SETUP_MINUTES;
    assertTimeoutsWithinLimits(watchdogMinutes, jobTimeoutMinutes);
    return {
        watchdogMinutes,
        jobTimeoutMinutes,
    };
};

/**
 * Removes credential values from text.
 *
 * @param text Text to sanitize.
 * @param credentials Credentials to hide.
 * @returns Sanitized text.
 */
export const redactSecrets = (
    text: string,
    credentials: BrowserStackCredentials,
): string => {
    let result = text;
    [credentials.user, credentials.key].forEach((secret) => {
        if (secret && result.includes(secret)) {
            result = result.split(secret).join('[REDACTED]');
        }
    });
    return result;
};

/**
 * Formats a duration in seconds.
 *
 * @param durationMs Duration in milliseconds.
 * @returns Formatted duration.
 */
const formatDuration = (durationMs: number): string => `${(durationMs / 1000).toFixed(1)}s`;

/**
 * Formats one target report for the CI log, redacting secrets.
 *
 * @param result Target report.
 * @param credentials BrowserStack credentials to redact.
 * @returns Formatted target report.
 */
export const formatTargetReport = (
    result: TargetReport,
    credentials: BrowserStackCredentials,
): string => {
    let status: string;
    if (result.status === STATUS.PASSED) {
        status = kleur.green(result.status);
    } else if (result.status === STATUS.SKIPPED) {
        status = kleur.yellow(result.status);
    } else {
        status = kleur.red(result.status);
    }
    const attempts = `${result.attempts} attempt${result.attempts === 1 ? '' : 's'}`;
    const lines = [
        `${kleur.bold(result.target.id)} ${status} `
        + `(${attempts}, ${formatDuration(result.durationMs)}, `
        + `browser ${result.actualBrowserVersion ?? 'unknown'})`,
        `  sessions: ${result.sessionIds.length > 0 ? result.sessionIds.join(', ') : 'none'}`,
    ];
    result.pages.forEach((page) => {
        let marker: string;
        if (page.status === STATUS.PASSED) {
            marker = kleur.green('✓');
        } else if (page.status === STATUS.SKIPPED) {
            marker = kleur.yellow('○');
        } else {
            marker = kleur.red('✕');
        }
        lines.push(`  ${marker} ${page.fileName} (${page.status})`);
        if (page.status === STATUS.SKIPPED && page.skipReason) {
            lines.push(`    skip reason: ${page.skipReason}`);
        }
        if (page.error) {
            lines.push(kleur.red(`    ${page.error}`));
        }
    });
    if (result.error) {
        lines.push(kleur.red(`  error: ${result.error}`));
    }
    return redactSecrets(lines.join('\n'), credentials);
};

/**
 * Formats a complete run report for the CI log, redacting secrets.
 *
 * @param report Run report.
 * @param credentials BrowserStack credentials to redact.
 * @returns Formatted run report.
 */
export const formatRunReport = (
    report: RunReport,
    credentials: BrowserStackCredentials,
): string => {
    const passedTargets = report.targets.filter((target) => target.status === STATUS.PASSED).length;
    const skippedTargets = report.targets.filter((target) => target.status === STATUS.SKIPPED).length;
    const failedTargets = report.targets.filter((target) => (
        target.status === STATUS.FAILED
        || target.status === STATUS.INFRA
        || target.status === STATUS.TIMEOUT
        || target.status === STATUS.NOT_RUN
    )).length;
    const skippedSummary = skippedTargets > 0
        ? kleur.yellow(`${skippedTargets} skipped`)
        : '0 skipped';
    const lines = [
        `${kleur.bold(`BrowserStack ${report.mode} run`)}: `
        + `${kleur.green(`${passedTargets} passed`)}, `
        + `${skippedSummary}, `
        + `${failedTargets > 0 ? kleur.red(`${failedTargets} failed`) : '0 failed'}, `
        + `${report.pageCount} pages, concurrency ${report.concurrency}, ${
            formatDuration(report.durationMs)}`,
        ...report.targets.map((target) => formatTargetReport(target, credentials)),
    ];
    if (report.error) {
        lines.push(kleur.red(`error: ${report.error}`));
    }
    return redactSecrets(lines.join('\n'), credentials);
};

/**
 * Recursively redacts credentials from JSON-like data.
 *
 * @param value JSON-like data.
 * @param credentials BrowserStack credentials to redact.
 * @returns Sanitized copy.
 */
const sanitizeValue = (
    value: unknown,
    credentials: BrowserStackCredentials,
): unknown => {
    if (typeof value === 'string') {
        return redactSecrets(value, credentials);
    }
    if (Array.isArray(value)) {
        return value.map((item) => sanitizeValue(item, credentials));
    }
    if (isRecord(value)) {
        const sanitized: Record<string, unknown> = {};
        Object.entries(value).forEach(([key, item]) => {
            sanitized[redactSecrets(key, credentials)] = sanitizeValue(item, credentials);
        });
        return sanitized;
    }
    return value;
};

/**
 * Writes the sanitized JSON run report. Optional full-run timeout values are
 * added only when explicitly provided.
 *
 * Preflight validation in `executeRun()` intentionally runs before the report
 * exists: errors of `getInitialFullTimeouts()`,
 * `resolveFullWatchdogMinutes()`, `selectTargets()`, or `getTestFiles()` throw
 * without writing a report. Failures after preflight are covered by the base
 * report.
 *
 * @param report Run report.
 * @param outputDir Output directory.
 * @param credentials BrowserStack credentials to redact.
 * @param timeouts Optional full-run watchdog and job timeout values.
 * @returns Promise resolved after writing the report file.
 */
export const writeRunReport = async (
    report: RunReport,
    outputDir: string,
    credentials: BrowserStackCredentials,
    timeouts?: FullTimeouts,
): Promise<void> => {
    const reportObject = sanitizeValue(report, credentials) as Record<string, unknown>;
    if (timeouts) {
        reportObject['watchdog-minutes'] = timeouts.watchdogMinutes;
        reportObject['job-timeout-minutes'] = timeouts.jobTimeoutMinutes;
    }
    await mkdir(outputDir, { recursive: true });
    const reportPath = path.join(outputDir, getReportFileName(report.mode));
    await writeFile(reportPath, `${JSON.stringify(reportObject, null, 2)}\n`, 'utf8');
};

/**
 * Asserts that every target and every page of a run passed or was skipped.
 *
 * @param report Run report.
 * @throws When any target or page has a disallowed status or an error.
 */
export const assertRunPassed = (report: RunReport): void => {
    if (report.targets.length === 0) {
        throw new Error('BrowserStack run failed: no targets were executed');
    }
    const failures: string[] = [];
    if (report.error !== undefined && report.error !== null) {
        failures.push(`run error: ${report.error}`);
    }
    const isAcceptedStatus = (status: Status): boolean => (
        status === STATUS.PASSED || status === STATUS.SKIPPED
    );
    report.targets.forEach((target) => {
        if (!isAcceptedStatus(target.status)) {
            failures.push(`target ${target.target.id} is ${target.status}`);
        }
        if (target.error !== null) {
            failures.push(`target ${target.target.id} has an error`);
        }
        target.pages.forEach((page) => {
            if (!isAcceptedStatus(page.status)) {
                failures.push(`target ${target.target.id} page ${page.fileName} is ${page.status}`);
            }
            if (page.error !== null) {
                failures.push(`target ${target.target.id} page ${page.fileName} has an error`);
            }
        });
    });
    if (failures.length > 0) {
        throw new Error(`BrowserStack run failed: ${failures.join('; ')}`);
    }
};
