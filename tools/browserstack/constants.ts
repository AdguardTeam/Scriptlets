/**
 * Status of a page or target report.
 */
export const STATUS = {
    PASSED: 'passed',
    FAILED: 'failed',
    SKIPPED: 'skipped',
    INFRA: 'infra',
    TIMEOUT: 'timeout',
    NOT_RUN: 'not-run',
} as const;

export type Status = (typeof STATUS)[keyof typeof STATUS];

/**
 * BrowserStack run modes.
 */
export const RUN_MODE = {
    SMOKE: 'smoke',
    FULL: 'full',
    COMBINED: 'combined',
} as const;

export type RunExecutionMode = (typeof RUN_MODE)[keyof typeof RUN_MODE];

export type RunMode = Exclude<RunExecutionMode, (typeof RUN_MODE)['COMBINED']>;

/**
 * Environment variable names with BrowserStack credentials.
 */
export const BROWSERSTACK_ENV = {
    USER: 'BROWSERSTACK_USER',
    KEY: 'BROWSERSTACK_KEY',
} as const;

/**
 * Returns the JSON report file name for a run mode.
 *
 * @param mode Run mode.
 * @returns Report file name.
 */
export const getReportFileName = (mode: RunMode): string => `browserstack-${mode}.json`;
