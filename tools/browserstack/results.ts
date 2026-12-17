import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import kleur from 'kleur';

import {
    INITIAL_FULL_WATCHDOG_MINUTES,
    JOB_SETUP_MINUTES,
    MAX_JOB_TIMEOUT_MINUTES,
    MAX_WATCHDOG_MINUTES,
} from './config';
import {
    type BrowserStackCredentials,
    type PageResult,
    type ReporterModule,
    type ReporterResult,
    type ReporterTest,
    type RunReport,
    type TargetReport,
} from './types';

const PASSED_STATUS = 'passed';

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
 * @returns Errors array.
 * @throws When the errors field is present but not an array.
 */
const normalizeErrors = (value: unknown, label: string): unknown[] => {
    if (value === undefined || value === null) {
        return [];
    }
    if (!Array.isArray(value)) {
        throw new Error(`Malformed reporter result: ${label} errors must be an array`);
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
        throw new Error(`Malformed reporter result: module at index ${index} must be an object`);
    }
    const {
        name,
        status,
        runtime,
        errors,
    } = raw;
    if (typeof name !== 'string' || typeof status !== 'string') {
        throw new Error(`Malformed reporter result: module at index ${index} needs name and status`);
    }
    if (runtime !== undefined && runtime !== null && typeof runtime !== 'number') {
        throw new Error(`Malformed reporter result: module "${name}" runtime must be a number or null`);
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
        throw new Error(`Malformed reporter result: test "${key}" must be an object`);
    }
    const {
        name,
        status,
        runtime,
        errors,
    } = raw;
    if (typeof name !== 'string' || typeof status !== 'string') {
        throw new Error(`Malformed reporter result: test "${key}" needs name and status`);
    }
    if (runtime !== undefined && runtime !== null && typeof runtime !== 'number') {
        throw new Error(`Malformed reporter result: test "${name}" runtime must be a number or null`);
    }
    return {
        name,
        status,
        runtime: typeof runtime === 'number' ? runtime : null,
        errors: normalizeErrors(errors, `test "${name}"`),
    };
};

/**
 * Aggregates all modules and tests of a page into a fail-closed result.
 *
 * @param fileName Test page file name.
 * @param reporter Raw js-reporters result.
 * @returns Page result; any non-passed module or test fails the page.
 * @throws When reporter data is missing, empty, or malformed.
 */
export const aggregatePageResult = (
    fileName: string,
    reporter: ReporterResult,
): PageResult => {
    if (!isRecord(reporter)) {
        throw new Error(`Malformed reporter result for ${fileName}: expected an object`);
    }
    const {
        moduleEnds,
        testEnds,
    } = reporter as unknown as Record<string, unknown>;
    if (!Array.isArray(moduleEnds) || moduleEnds.length === 0) {
        throw new Error(`Malformed reporter result for ${fileName}: moduleEnds must be a non-empty array`);
    }
    if (!isRecord(testEnds) || Object.keys(testEnds).length === 0) {
        throw new Error(`Malformed reporter result for ${fileName}: testEnds must be a non-empty object`);
    }
    const modules = moduleEnds.map((entry, index) => normalizeModule(entry, index));
    const tests: Record<string, ReporterTest> = {};
    Object.entries(testEnds).forEach(([key, entry]) => {
        tests[key] = normalizeTest(entry, key);
    });

    const failures: string[] = [];
    modules.forEach((module) => {
        if (module.status !== PASSED_STATUS) {
            failures.push(`module "${module.name}" (${module.status})`);
        }
    });
    Object.values(tests).forEach((test) => {
        if (test.status !== PASSED_STATUS) {
            failures.push(`test "${test.name}" (${test.status})`);
        }
    });

    const status = failures.length === 0 ? 'passed' : 'failed';
    return {
        fileName,
        status,
        modules,
        tests,
        error: failures.length === 0
            ? null
            : `Page ${fileName} failed: ${failures.join(', ')}`,
    };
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
 * Calculates the calibrated full-run watchdog and job timeout from a measured
 * run duration. Used after the first green full run to apply the 1.5 factor.
 *
 * @param smokeDurationMs Measured run wall time in milliseconds.
 * @param pageCount Number of HTML test pages in tests/dist.
 * @returns Watchdog and job timeout in minutes.
 * @throws When inputs are invalid or the estimate exceeds the job limit.
 */
export const calculateFullTimeouts = (
    smokeDurationMs: number,
    pageCount: number,
): {
    watchdogMinutes: number;
    jobTimeoutMinutes: number;
} => {
    if (!Number.isFinite(smokeDurationMs) || smokeDurationMs <= 0) {
        throw new Error(`Invalid smoke duration: ${smokeDurationMs}`);
    }
    if (!Number.isInteger(pageCount) || pageCount <= 0) {
        throw new Error(`Invalid page count: ${pageCount}`);
    }
    const smokeWallMinutes = smokeDurationMs / 60000;
    const watchdogMinutes = Math.ceil(smokeWallMinutes * pageCount * 1.5);
    const jobTimeoutMinutes = watchdogMinutes + JOB_SETUP_MINUTES;
    if (watchdogMinutes > MAX_WATCHDOG_MINUTES) {
        throw new Error(
            `Calculated full-run watchdog ${watchdogMinutes} minutes exceeds the `
            + `${MAX_WATCHDOG_MINUTES}-minute limit (smoke ${smokeWallMinutes.toFixed(2)} min, `
            + `${pageCount} pages)`,
        );
    }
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
    const status = result.status === 'passed'
        ? kleur.green(result.status)
        : kleur.red(result.status);
    const attempts = `${result.attempts} attempt${result.attempts === 1 ? '' : 's'}`;
    const lines = [
        `${kleur.bold(result.target.id)} ${status} `
        + `(${attempts}, ${formatDuration(result.durationMs)}, `
        + `browser ${result.actualBrowserVersion ?? 'unknown'})`,
        `  sessions: ${result.sessionIds.length > 0 ? result.sessionIds.join(', ') : 'none'}`,
    ];
    result.pages.forEach((page) => {
        const marker = page.status === 'passed' ? kleur.green('✓') : kleur.red('✕');
        lines.push(`  ${marker} ${page.fileName} (${page.status})`);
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
    const passedTargets = report.targets.filter((target) => target.status === 'passed').length;
    const failedTargets = report.targets.length - passedTargets;
    const lines = [
        `${kleur.bold(`BrowserStack ${report.mode} run`)}: `
        + `${kleur.green(`${passedTargets} passed`)}, `
        + `${failedTargets > 0 ? kleur.red(`${failedTargets} failed`) : '0 failed'}, `
        + `${report.pageCount} pages, concurrency ${report.concurrency}, ${
            formatDuration(report.durationMs)}`,
        ...report.targets.map((target) => formatTargetReport(target, credentials)),
    ];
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
 * added only when explicitly provided, so the base report is always written
 * before timeout calculation or validation runs.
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
    const reportPath = path.join(outputDir, `browserstack-${report.mode}.json`);
    await writeFile(reportPath, `${JSON.stringify(reportObject, null, 2)}\n`, 'utf8');
};

/**
 * Asserts that every target and every page of a run passed.
 *
 * @param report Run report.
 * @throws When any target or page failed, or a passed target has an error.
 */
export const assertRunPassed = (report: RunReport): void => {
    if (report.targets.length === 0) {
        throw new Error('BrowserStack run failed: no targets were executed');
    }
    const failures: string[] = [];
    report.targets.forEach((target) => {
        if (target.status !== 'passed') {
            failures.push(`target ${target.target.id} is ${target.status}`);
        }
        if (target.error) {
            failures.push(`target ${target.target.id} has an error`);
        }
        target.pages.forEach((page) => {
            if (page.status !== 'passed') {
                failures.push(`target ${target.target.id} page ${page.fileName} is ${page.status}`);
            }
        });
    });
    if (failures.length > 0) {
        throw new Error(`BrowserStack run failed: ${failures.join('; ')}`);
    }
};
