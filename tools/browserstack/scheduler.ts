/* eslint-disable max-classes-per-file */
import { error } from 'selenium-webdriver';

import { MAX_ATTEMPTS, SESSION_BUSY_RETRY_DELAY_MS } from './config';

/**
 * BrowserStack Local tunnel startup or shutdown error.
 */
export class BrowserStackTunnelError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'BrowserStackTunnelError';
    }
}

/**
 * Error raised when BrowserStack Local does not start before the timeout.
 *
 * A timed out start is not retried: the library instance may still be
 * downloading the binary or spawning the local process.
 */
export class BrowserStackTunnelTimeoutError extends BrowserStackTunnelError {
    constructor(message: string) {
        super(message);
        this.name = 'BrowserStackTunnelTimeoutError';
    }
}

/**
 * Error raised when the runner stops after a watchdog timeout or signal.
 */
export class BrowserStackShutdownError extends Error {
    constructor(message = 'BrowserStack run was shut down') {
        super(message);
        this.name = 'BrowserStackShutdownError';
    }
}

/**
 * Error raised when closing a session fails after the target pages finish.
 *
 * Teardown failures are terminal and must not retry the target pages.
 */
export class TargetTeardownError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'TargetTeardownError';
    }
}

/**
 * Error raised when the BrowserStack session limit is busy.
 *
 * The runner retries it after a delay so queued or closing sessions do not
 * overload the account queue.
 */
export class BrowserStackSessionBusyError extends Error {
    constructor(message = 'BrowserStack session limit is busy: wait for active sessions to finish') {
        super(message);
        this.name = 'BrowserStackSessionBusyError';
    }
}

/**
 * Returns whether an error reports that the BrowserStack session limit is busy.
 *
 * @param candidate Error to inspect.
 * @returns Whether the error means that parallel sessions are occupied.
 */
export const isBrowserStackSessionBusyError = (candidate: unknown): boolean => {
    if (candidate instanceof BrowserStackSessionBusyError) {
        return true;
    }
    if (typeof candidate === 'object' && candidate !== null) {
        try {
            const { message } = candidate as { message?: unknown };
            if (
                typeof message === 'string'
                && message.toLowerCase().includes('parallel tests are currently in use')
            ) {
                return true;
            }
        } catch {
            return false;
        }
    }
    return false;
};

/**
 * Returns the delay before retrying a retryable BrowserStack error.
 *
 * Only session-busy errors are delayed; connection and tunnel retries keep
 * their previous behavior.
 *
 * @param candidate Error which caused the attempt to fail.
 * @param attempt 1-based attempt number which failed.
 * @returns Delay in milliseconds.
 */
export const getRetryDelayMs = (candidate: unknown, attempt: number): number => {
    const primaryError = candidate instanceof AggregateError && candidate.errors.length > 0
        ? candidate.errors[0]
        : candidate;
    if (!isBrowserStackSessionBusyError(primaryError)) {
        return 0;
    }
    return SESSION_BUSY_RETRY_DELAY_MS * attempt;
};

const RETRYABLE_CODES = new Set([
    'ECONNRESET',
    'ECONNREFUSED',
    'ETIMEDOUT',
    'EAI_AGAIN',
    'ENOTFOUND',
]);

/**
 * Returns whether an error is an infrastructure error worth retrying.
 *
 * Only session creation/loss, connection errors, and tunnel errors are
 * retryable. Timeouts, shutdown errors, teardown errors, tunnel startup
 * timeouts and plain test errors are terminal; test page failures are returned
 * as page results and do not throw.
 *
 * @param candidate Error to classify.
 * @returns Whether the operation may be retried.
 */
export const isRetryableBrowserStackError = (candidate: unknown): boolean => {
    if (candidate instanceof AggregateError) {
        return candidate.errors.length > 0
            && isRetryableBrowserStackError(candidate.errors[0]);
    }
    if (
        candidate instanceof error.TimeoutError
        || candidate instanceof BrowserStackShutdownError
        || candidate instanceof TargetTeardownError
        || candidate instanceof BrowserStackTunnelTimeoutError
    ) {
        return false;
    }
    if (
        candidate instanceof error.SessionNotCreatedError
        || candidate instanceof error.NoSuchSessionError
        || candidate instanceof BrowserStackTunnelError
        || isBrowserStackSessionBusyError(candidate)
    ) {
        return true;
    }
    if (typeof candidate === 'object' && candidate !== null) {
        const { code, message } = candidate as {
            code?: unknown;
            message?: unknown;
        };
        if (typeof code === 'string' && RETRYABLE_CODES.has(code)) {
            return true;
        }
        if (typeof message === 'string' && message.includes('socket hang up')) {
            return true;
        }
    }
    return false;
};

/**
 * Options of {@link withRetries}.
 */
export interface WithRetriesOptions {
    maxAttempts?: number;
    shouldContinue?: () => boolean;
}

/**
 * Runs an operation with retries for retryable infrastructure errors.
 *
 * @param operation Operation receiving the 1-based attempt number.
 * @param options Retry options.
 * @returns Operation result.
 * @throws The last error when attempts are exhausted, an error is not
 * retryable, or continuation is cancelled between attempts.
 */
export const withRetries = async <T>(
    operation: (attempt: number) => Promise<T>,
    options: WithRetriesOptions = {},
): Promise<T> => {
    const maxAttempts = options.maxAttempts ?? MAX_ATTEMPTS;
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
        throw new Error(`Invalid maxAttempts "${maxAttempts}": expected a positive integer`);
    }
    const shouldContinue = options.shouldContinue ?? (() => true);
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
            return await operation(attempt);
        } catch (caught) {
            lastError = caught;
            if (!isRetryableBrowserStackError(caught)) {
                throw caught;
            }
            if (attempt >= maxAttempts) {
                throw caught;
            }
            if (!shouldContinue()) {
                throw caught;
            }
            const delayMs = getRetryDelayMs(caught, attempt);
            if (delayMs > 0) {
                await new Promise<void>((resolve) => {
                    setTimeout(resolve, delayMs);
                });
                if (!shouldContinue()) {
                    throw caught;
                }
            }
        }
    }
    throw lastError;
};

/**
 * Maps items with bounded concurrency, preserving input order.
 *
 * Every item is settled before worker errors are propagated as one
 * AggregateError.
 *
 * @param items Input items.
 * @param concurrency Maximum number of concurrent workers.
 * @param worker Async worker function.
 * @returns Results in input order.
 * @throws When concurrency is invalid or any worker rejects.
 */
export const mapWithConcurrency = async <T, R>(
    items: readonly T[],
    concurrency: number,
    worker: (item: T) => Promise<R>,
): Promise<R[]> => {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
        throw new Error(`Invalid concurrency "${concurrency}": expected a positive integer`);
    }
    if (items.length === 0) {
        return [];
    }
    const results = new Array<R>(items.length);
    const errors: unknown[] = [];
    let nextIndex = 0;

    const runWorker = async (): Promise<void> => {
        while (nextIndex < items.length) {
            const index = nextIndex;
            nextIndex += 1;
            try {
                results[index] = await worker(items[index]);
            } catch (caught) {
                errors.push(caught);
            }
        }
    };

    const workerCount = Math.min(concurrency, items.length);
    const workers = Array.from({ length: workerCount }, () => runWorker());
    await Promise.all(workers);

    if (errors.length > 0) {
        throw new AggregateError(errors, `Failed to process ${errors.length} of ${items.length} items`);
    }
    return results;
};
