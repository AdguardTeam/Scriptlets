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
    status: string;
    runtime: number | null;
    errors: unknown[];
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
