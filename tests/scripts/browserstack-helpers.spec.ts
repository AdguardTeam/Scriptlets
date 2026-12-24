import { describe, expect, it } from 'vitest';

import { BROWSERSTACK_TARGETS } from '../../tools/browserstack/config';
import { STATUS } from '../../tools/browserstack/constants';
import { createNotRunTargetReport, getErrorMessage } from '../../tools/browserstack/helpers';

describe('BrowserStack helpers', () => {
    it('formats errors including nested AggregateErrors', () => {
        expect(getErrorMessage('plain text')).toBe('plain text');
        expect(getErrorMessage(null)).toBe('null');
        expect(getErrorMessage(42)).toBe('42');
        expect(getErrorMessage(new Error('primary'))).toBe('primary');
        expect(getErrorMessage(new Error())).toBe('Error');

        const nested = new AggregateError(
            [
                new Error('first'),
                new AggregateError([new Error('child')], 'nested'),
            ],
            'outer',
        );
        expect(getErrorMessage(nested)).toBe('outer: first; nested: child');

        const impossible = {
            toString: () => {
                throw new Error('no string');
            },
        };
        expect(getErrorMessage(impossible)).toBe('Unknown error');
    });

    it('creates a not-run target report with not-run pages for the test files', () => {
        const target = BROWSERSTACK_TARGETS[0];
        expect(createNotRunTargetReport(
            target,
            'startup failed',
            ['helpers-noop.html', 'a.html'],
        )).toEqual({
            target,
            status: STATUS.NOT_RUN,
            sessionIds: [],
            actualBrowserVersion: null,
            attempts: 0,
            durationMs: 0,
            pages: [
                {
                    fileName: 'helpers-noop.html',
                    status: STATUS.NOT_RUN,
                    modules: [],
                    tests: {},
                    summary: { passed: 0, failed: 0, skipped: 0 },
                    skipReason: null,
                    error: null,
                },
                {
                    fileName: 'a.html',
                    status: STATUS.NOT_RUN,
                    modules: [],
                    tests: {},
                    summary: { passed: 0, failed: 0, skipped: 0 },
                    skipReason: null,
                    error: null,
                },
            ],
            summary: {
                pages: {
                    passed: 0,
                    failed: 0,
                    skipped: 0,
                    infra: 0,
                    timeout: 0,
                    notRun: 2,
                },
                tests: {
                    passed: 0,
                    failed: 0,
                    skipped: 0,
                },
            },
            error: 'startup failed',
        });
    });
});
