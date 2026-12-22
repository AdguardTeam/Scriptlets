import { describe, expect, it } from 'vitest';

import {
    BROWSERSTACK_TARGETS,
    DEFAULT_CONCURRENCY,
    TUNNEL_STOP_TIMEOUT_MS,
    WATCHDOG_HARD_EXIT_MS,
    parseConcurrency,
    resolveCredentials,
    selectTargets,
} from '../../tools/browserstack/config';
import { BROWSERSTACK_ENV, RUN_MODE, getReportFileName } from '../../tools/browserstack/constants';

describe('BrowserStack config', () => {
    it('defines unique targets with complete fields on supported browser OS combinations', () => {
        const supportedOsByBrowser: Record<string, readonly string[]> = {
            Chrome: ['Windows', 'OS X'],
            Firefox: ['Windows', 'OS X'],
            Edge: ['Windows'],
            Safari: ['OS X'],
        };
        const seenIds = new Set<string>();

        expect(BROWSERSTACK_TARGETS.length).toBeGreaterThan(0);
        BROWSERSTACK_TARGETS.forEach((target) => {
            expect(target.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
            expect(seenIds.has(target.id)).toBe(false);
            seenIds.add(target.id);
            expect(target.browserName.trim()).not.toBe('');
            expect(target.osVersion.trim()).not.toBe('');
            expect(target.browserVersion === 'latest' || /^\d+(?:\.\d+)*$/.test(target.browserVersion)).toBe(true);
            expect(supportedOsByBrowser[target.browserName]).toContain(target.os);
            expect(selectTargets(target.id)).toEqual([target]);
        });
    });

    it('selects only an exact target and rejects an unknown target id', () => {
        expect(selectTargets()).toEqual(BROWSERSTACK_TARGETS);
        expect(selectTargets('chrome-55')).toEqual([
            {
                id: 'chrome-55',
                browserName: 'Chrome',
                browserVersion: '55',
                os: 'Windows',
                osVersion: '10',
            },
        ]);
        expect(() => selectTargets('chrome')).toThrow(/Unknown BrowserStack target/);
        expect(() => selectTargets('chrome-550')).toThrow(/Unknown BrowserStack target/);
        expect(() => selectTargets('')).toThrow(/Unknown BrowserStack target/);
        expect(() => selectTargets('edg-80')).toThrow(/Unknown BrowserStack target/);
    });

    it('uses concurrency 1 and rejects values above the BrowserStack plan limit', () => {
        expect(DEFAULT_CONCURRENCY).toBe(1);
        expect(parseConcurrency()).toBe(1);
        expect(parseConcurrency(1)).toBe(1);
        expect(parseConcurrency('1')).toBe(1);

        [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '', '0', '-1', '1.5', '01', 'abc'].forEach((raw) => {
            expect(() => parseConcurrency(raw)).toThrow(/Invalid concurrency/);
        });
        [2, '2', 3, '12'].forEach((raw) => {
            expect(() => parseConcurrency(raw)).toThrow(/allows only 1 parallel session/);
        });
    });

    it('allows both tunnel cleanup windows plus a margin before hard exit', () => {
        expect(WATCHDOG_HARD_EXIT_MS).toBe((2 * TUNNEL_STOP_TIMEOUT_MS) + 10000);
        expect(WATCHDOG_HARD_EXIT_MS).toBeGreaterThan(2 * TUNNEL_STOP_TIMEOUT_MS);
    });

    it('returns null for missing CI credentials and throws locally', () => {
        expect(resolveCredentials({}, true)).toBeNull();
        expect(resolveCredentials({
            [BROWSERSTACK_ENV.USER]: '   ',
            [BROWSERSTACK_ENV.KEY]: '',
        }, true)).toBeNull();

        expect(() => resolveCredentials({}, false)).toThrow(/Missing BrowserStack credentials/);
        expect(() => resolveCredentials({}, false)).toThrow(new RegExp(BROWSERSTACK_ENV.USER));
        expect(() => resolveCredentials({}, false)).toThrow(new RegExp(BROWSERSTACK_ENV.KEY));
    });

    it('rejects partial credentials without exposing their values', () => {
        const secretUser = 'sensitive-user-value';
        const secretKey = 'sensitive-key-value';

        expect(resolveCredentials({ [BROWSERSTACK_ENV.USER]: secretUser }, true)).toBeNull();
        expect(resolveCredentials({ [BROWSERSTACK_ENV.KEY]: secretKey }, true)).toBeNull();

        let userError: Error | null = null;
        try {
            resolveCredentials({ [BROWSERSTACK_ENV.USER]: secretUser }, false);
        } catch (error) {
            userError = error as Error;
        }
        expect(userError).toBeInstanceOf(Error);
        expect(userError?.message).toMatch(new RegExp(BROWSERSTACK_ENV.KEY));
        expect(userError?.message).not.toContain(secretUser);

        let keyError: Error | null = null;
        try {
            resolveCredentials({ [BROWSERSTACK_ENV.KEY]: secretKey }, false);
        } catch (error) {
            keyError = error as Error;
        }
        expect(keyError).toBeInstanceOf(Error);
        expect(keyError?.message).toMatch(new RegExp(BROWSERSTACK_ENV.USER));
        expect(keyError?.message).not.toContain(secretKey);

        expect(resolveCredentials({
            [BROWSERSTACK_ENV.USER]: ' user ',
            [BROWSERSTACK_ENV.KEY]: ' key ',
        }, false)).toEqual({
            user: 'user',
            key: 'key',
        });
    });

    it('builds report file names from run modes', () => {
        expect(getReportFileName(RUN_MODE.SMOKE)).toBe('browserstack-smoke.json');
        expect(getReportFileName(RUN_MODE.FULL)).toBe('browserstack-full.json');
    });
});
