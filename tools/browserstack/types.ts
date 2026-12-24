import { type WebDriver } from 'selenium-webdriver';

import { type RunExecutionMode, type RunMode, type Status } from './constants';

export type { RunExecutionMode, RunMode, Status } from './constants';

/**
 * BrowserStack target from the supported browser matrix.
 */
export interface BrowserStackTarget {
    id: string;
    browserName: string;
    browserVersion: string;
    os: string;
    osVersion: string;
}

/**
 * BrowserStack credentials resolved from environment variables.
 */
export interface BrowserStackCredentials {
    user: string;
    key: string;
}

/**
 * Module result emitted by js-reporters.
 */
export interface ReporterModule {
    name: string;
    status: string;
    runtime: number | null;
    errors: unknown[];
}

/**
 * Test result emitted by js-reporters.
 */
export interface ReporterTest {
    name: string;
    fullName: string[];
    status: string;
    runtime: number | null;
    errors: unknown[];
    skipReason: string | null;
}

/**
 * Counts of test results by status.
 */
export interface TestSummary {
    passed: number;
    failed: number;
    skipped: number;
}

/**
 * Counts of page or target results by status.
 */
export interface StatusSummary {
    passed: number;
    failed: number;
    skipped: number;
    infra: number;
    timeout: number;
    notRun: number;
}

/**
 * Summary of pages and tests of one target.
 */
export interface TargetSummary {
    pages: StatusSummary;
    tests: TestSummary;
}

/**
 * Summary of targets, pages and tests of a complete run.
 */
export interface RunSummary {
    targets: StatusSummary;
    pages: StatusSummary;
    tests: TestSummary;
}

/**
 * Raw reporter data read from a test page.
 */
export interface ReporterResult {
    moduleEnds: ReporterModule[];
    testEnds: Record<string, ReporterTest>;
}

/**
 * Result of running one QUnit test page.
 */
export interface PageResult {
    fileName: string;
    status: Status;
    modules: ReporterModule[];
    tests: Record<string, ReporterTest>;
    summary: TestSummary;
    skipReason: string | null;
    error: string | null;
}

/**
 * Result of running all pages for one BrowserStack target.
 */
export interface TargetReport {
    target: BrowserStackTarget;
    status: Status;
    sessionIds: string[];
    actualBrowserVersion: string | null;
    attempts: number;
    durationMs: number;
    pages: PageResult[];
    summary: TargetSummary;
    error: string | null;
}

/**
 * Result of a complete BrowserStack run.
 */
export interface RunReport {
    mode: RunMode;
    durationMs: number;
    pageCount: number;
    concurrency: number;
    targets: TargetReport[];
    summary: RunSummary;
    /**
     * Run-level error which happened outside target results, e.g. cleanup or
     * timeout calculation. Missing or null when the run had no such error.
     */
    error?: string | null;
}

/**
 * Options of a BrowserStack run.
 */
export interface RunOptions {
    mode: RunExecutionMode;
    targetId?: string;
    concurrency: number;
    outputDir: string;
    watchdogMinutes?: number;
    /**
     * Writes the failure report and returns it without throwing, so a container
     * can export the report before a separate check fails the job.
     */
    allowFailures?: boolean;
}

/**
 * Live Selenium session with an idempotent close operation.
 */
export interface DriverSession {
    driver: WebDriver;
    close(): Promise<void>;
}

/**
 * Creates a new Selenium session for a target.
 */
export type DriverFactory = (target: BrowserStackTarget) => Promise<DriverSession>;
