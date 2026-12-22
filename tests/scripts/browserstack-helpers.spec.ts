import { describe, expect, it } from 'vitest';

import { BROWSERSTACK_TARGETS } from '../../tools/browserstack/config';
import { STATUS } from '../../tools/browserstack/constants';
import { createFailedTargetReport, getErrorMessage } from '../../tools/browserstack/helpers';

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

    it('creates a failed target report for a run stopped before its phases', () => {
        const target = BROWSERSTACK_TARGETS[0];
        expect(createFailedTargetReport(target, 'startup failed')).toEqual({
            target,
            status: STATUS.FAILED,
            sessionIds: [],
            actualBrowserVersion: null,
            attempts: 0,
            durationMs: 0,
            pages: [],
            error: 'startup failed',
        });
    });
});
