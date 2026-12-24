import { error } from 'selenium-webdriver';
import {
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import { SESSION_BUSY_RETRY_DELAY_MS } from '../../tools/browserstack/config';
import {
    BrowserStackSessionBusyError,
    BrowserStackShutdownError,
    BrowserStackTunnelError,
    BrowserStackTunnelTimeoutError,
    TargetTeardownError,
    getRetryDelayMs,
    isBrowserStackSessionBusyError,
    isRetryableBrowserStackError,
    mapWithConcurrency,
    withRetries,
} from '../../tools/browserstack/scheduler';

const delay = (ms: number) => new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
});

describe('BrowserStack scheduler', () => {
    it('retries session connection and tunnel failures', async () => {
        const retryableErrors: unknown[] = [
            new error.SessionNotCreatedError('could not create session'),
            new error.NoSuchSessionError('session lost'),
            new BrowserStackTunnelError('tunnel failed'),
            Object.assign(new Error('connection reset'), { code: 'ECONNRESET' }),
            Object.assign(new Error('connection refused'), { code: 'ECONNREFUSED' }),
            Object.assign(new Error('operation timed out'), { code: 'ETIMEDOUT' }),
            Object.assign(new Error('dns failed'), { code: 'EAI_AGAIN' }),
            Object.assign(new Error('host not found'), { code: 'ENOTFOUND' }),
            new Error('socket hang up'),
        ];

        for (let i = 0; i < retryableErrors.length; i += 1) {
            const failure = retryableErrors[i];
            const operation = vi.fn(async (attempt: number) => {
                if (attempt === 1) {
                    throw failure;
                }
                return 'ok';
            });
            // eslint-disable-next-line no-await-in-loop
            await expect(withRetries(operation)).resolves.toBe('ok');
            expect(operation).toHaveBeenCalledTimes(2);
            expect(isRetryableBrowserStackError(failure)).toBe(true);
        }
    });

    it('retries an actual NoSuchSessionError instance', async () => {
        const failure = new error.NoSuchSessionError('lost session');
        const operation = vi.fn(async (attempt: number) => {
            if (attempt === 1) {
                throw failure;
            }
            return 'recovered';
        });

        await expect(withRetries(operation)).resolves.toBe('recovered');
        expect(operation).toHaveBeenCalledTimes(2);
    });

    it('classifies an AggregateError by its primary attempt error', () => {
        const lostSession = new error.NoSuchSessionError('lost session');
        const retryable = new AggregateError(
            [lostSession, new Error('quit failed')],
            'session failed and teardown failed',
        );
        const timeout = new AggregateError(
            [new error.TimeoutError('page timed out'), new Error('quit failed')],
            'page timed out and teardown failed',
        );
        expect(isRetryableBrowserStackError(retryable)).toBe(true);
        expect(isRetryableBrowserStackError(timeout)).toBe(false);
        expect(isRetryableBrowserStackError(new AggregateError([], 'empty'))).toBe(false);
    });

    it('delays retries when the BrowserStack session limit is busy', async () => {
        const busy = new Error(
            'All parallel tests are currently in use, including the queued tests.',
        );
        const wrappedBusy = new BrowserStackSessionBusyError('busy');

        expect(isBrowserStackSessionBusyError(busy)).toBe(true);
        expect(isBrowserStackSessionBusyError(wrappedBusy)).toBe(true);
        expect(isBrowserStackSessionBusyError(new Error('other'))).toBe(false);
        expect(isRetryableBrowserStackError(busy)).toBe(true);
        expect(isRetryableBrowserStackError(wrappedBusy)).toBe(true);
        expect(getRetryDelayMs(busy, 1)).toBe(SESSION_BUSY_RETRY_DELAY_MS);
        expect(getRetryDelayMs(busy, 2)).toBe(SESSION_BUSY_RETRY_DELAY_MS * 2);
        expect(getRetryDelayMs(new Error('other'), 1)).toBe(0);

        vi.useFakeTimers();
        try {
            const operation = vi.fn(async (attempt: number) => {
                if (attempt === 1) {
                    throw busy;
                }
                return 'ok';
            });
            const promise = withRetries(operation);
            await vi.advanceTimersByTimeAsync(0);
            expect(operation).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(SESSION_BUSY_RETRY_DELAY_MS - 1);
            expect(operation).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);
            await expect(promise).resolves.toBe('ok');
            expect(operation).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('stops after three total attempts', async () => {
        const failure = new error.SessionNotCreatedError('permanent failure');
        const operation = vi.fn(async () => {
            throw failure;
        });

        await expect(withRetries(operation)).rejects.toBe(failure);
        expect(operation).toHaveBeenCalledTimes(3);
    });

    it('does not retry page timeouts shutdown teardown tunnel timeouts or plain errors', async () => {
        const failures: unknown[] = [
            new error.TimeoutError('page timed out'),
            new BrowserStackShutdownError('shutdown'),
            new BrowserStackTunnelTimeoutError('tunnel start timeout'),
            new TargetTeardownError('teardown failed'),
            new Error('plain assertion error'),
        ];

        for (let i = 0; i < failures.length; i += 1) {
            const failure = failures[i];
            const operation = vi.fn(async () => {
                throw failure;
            });
            // eslint-disable-next-line no-await-in-loop
            await expect(withRetries(operation)).rejects.toBe(failure);
            expect(operation).toHaveBeenCalledTimes(1);
            expect(isRetryableBrowserStackError(failure)).toBe(false);
        }
    });

    it('stops between attempts when continuation is cancelled', async () => {
        const failure = new error.NoSuchSessionError('lost session');
        let calls = 0;
        const operation = vi.fn(async () => {
            calls += 1;
            throw failure;
        });
        const shouldContinue = vi.fn(() => calls < 1);

        await expect(withRetries(operation, {
            shouldContinue,
        })).rejects.toBe(failure);
        expect(operation).toHaveBeenCalledTimes(1);
        expect(shouldContinue).toHaveBeenCalledTimes(1);
    });

    it('never exceeds the configured concurrency and preserves result order', async () => {
        const items = [1, 2, 3, 4, 5, 6];
        let active = 0;
        let maxActive = 0;

        const results = await mapWithConcurrency(items, 2, async (item) => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            await delay(5);
            active -= 1;
            return item * 10;
        });

        expect(maxActive).toBeLessThanOrEqual(2);
        expect(maxActive).toBe(2);
        expect(results).toEqual([10, 20, 30, 40, 50, 60]);

        await expect(mapWithConcurrency([], 0, async () => 1)).rejects.toThrow(/Invalid concurrency/);
        await expect(mapWithConcurrency([1], 1.5, async () => 1)).rejects.toThrow(/Invalid concurrency/);
    });

    it('settles every item before propagating worker errors', async () => {
        const finished: number[] = [];
        const failureA = new Error('failed 2');
        const failureB = new Error('failed 4');
        let caught: unknown;

        try {
            await mapWithConcurrency([1, 2, 3, 4], 2, async (item) => {
                await delay(item === 1 ? 15 : 5);
                finished.push(item);
                if (item === 2) {
                    throw failureA;
                }
                if (item === 4) {
                    throw failureB;
                }
                return item;
            });
        } catch (errorInstance) {
            caught = errorInstance;
        }

        expect(caught).toBeInstanceOf(AggregateError);
        expect((caught as AggregateError).errors).toEqual([failureA, failureB]);
        expect(finished.sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
    });
});
