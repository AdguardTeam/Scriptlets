/* eslint-disable max-classes-per-file */
import { error } from 'selenium-webdriver';

import { MAX_ATTEMPTS } from './config';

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
 * Page failure which must not be retried.
 */
export class PageFailureError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'PageFailureError';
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
 * retryable. Test failures, page failures, timeouts and shutdown errors are
 * terminal.
 *
 * @param candidate Error to classify.
 * @returns Whether the operation may be retried.
 */
export const isRetryableBrowserStackError = (candidate: unknown): boolean => {
    if (
        candidate instanceof error.TimeoutError
        || candidate instanceof PageFailureError
        || candidate instanceof BrowserStackShutdownError
    ) {
        return false;
    }
    if (
        candidate instanceof error.SessionNotCreatedError
        || candidate instanceof error.NoSuchSessionError
        || candidate instanceof BrowserStackTunnelError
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
