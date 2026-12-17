import { describe, expect, it } from 'vitest';

import {
    BROWSERSTACK_TARGETS,
    DEFAULT_CONCURRENCY,
    parseConcurrency,
    resolveCredentials,
    selectTargets,
} from '../../tools/browserstack/config';

describe('BrowserStack config', () => {
    it('defines the nine required targets without legacy Edge', () => {
        expect(BROWSERSTACK_TARGETS).toEqual([
            {
                id: 'chrome-latest',
                browserName: 'Chrome',
                browserVersion: 'latest',
                os: 'Windows',
                osVersion: '11',
            },
            {
                id: 'firefox-latest',
                browserName: 'Firefox',
                browserVersion: 'latest',
                os: 'Windows',
                osVersion: '11',
            },
            {
                id: 'edge-latest',
                browserName: 'Edge',
                browserVersion: 'latest',
                os: 'Windows',
                osVersion: '11',
            },
            {
                id: 'safari-latest',
                browserName: 'Safari',
                browserVersion: 'latest',
                os: 'OS X',
                osVersion: 'Sequoia',
            },
            {
                id: 'chrome-55',
                browserName: 'Chrome',
                browserVersion: '55',
                os: 'Windows',
                osVersion: '10',
            },
            {
                id: 'firefox-52',
                browserName: 'Firefox',
                browserVersion: '52',
                os: 'Windows',
                osVersion: '10',
            },
            {
                id: 'edge-80',
                browserName: 'Edge',
                browserVersion: '80',
                os: 'Windows',
                osVersion: '10',
            },
            {
                id: 'opera-42',
                browserName: 'Opera',
                browserVersion: '42',
                os: 'Windows',
                osVersion: '10',
            },
            {
                id: 'safari-13',
                browserName: 'Safari',
                browserVersion: '13',
                os: 'OS X',
                osVersion: 'Catalina',
            },
        ]);
        expect(BROWSERSTACK_TARGETS.some((target) => target.id === 'edge-15')).toBe(false);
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

    it('parses a positive integer concurrency and uses three by default', () => {
        expect(DEFAULT_CONCURRENCY).toBe(3);
        expect(parseConcurrency()).toBe(3);
        expect(parseConcurrency(1)).toBe(1);
        expect(parseConcurrency(9)).toBe(9);
        expect(parseConcurrency('2')).toBe(2);
        expect(parseConcurrency('12')).toBe(12);

        [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '', '0', '-1', '1.5', '01', 'abc'].forEach((raw) => {
            expect(() => parseConcurrency(raw)).toThrow(/Invalid concurrency/);
        });
    });

    it('returns null for missing CI credentials and throws locally', () => {
        expect(resolveCredentials({}, true)).toBeNull();
        expect(resolveCredentials({
            BROWSERSTACK_USER: '   ',
            BROWSERSTACK_KEY: '',
        }, true)).toBeNull();

        expect(() => resolveCredentials({}, false)).toThrow(/Missing BrowserStack credentials/);
        expect(() => resolveCredentials({}, false)).toThrow(/BROWSERSTACK_USER/);
        expect(() => resolveCredentials({}, false)).toThrow(/BROWSERSTACK_KEY/);
    });

    it('rejects partial credentials without exposing their values', () => {
        const secretUser = 'sensitive-user-value';
        const secretKey = 'sensitive-key-value';

        expect(resolveCredentials({ BROWSERSTACK_USER: secretUser }, true)).toBeNull();
        expect(resolveCredentials({ BROWSERSTACK_KEY: secretKey }, true)).toBeNull();

        let userError: Error | null = null;
        try {
            resolveCredentials({ BROWSERSTACK_USER: secretUser }, false);
        } catch (error) {
            userError = error as Error;
        }
        expect(userError).toBeInstanceOf(Error);
        expect(userError?.message).toMatch(/BROWSERSTACK_KEY/);
        expect(userError?.message).not.toContain(secretUser);

        let keyError: Error | null = null;
        try {
            resolveCredentials({ BROWSERSTACK_KEY: secretKey }, false);
        } catch (error) {
            keyError = error as Error;
        }
        expect(keyError).toBeInstanceOf(Error);
        expect(keyError?.message).toMatch(/BROWSERSTACK_USER/);
        expect(keyError?.message).not.toContain(secretKey);

        expect(resolveCredentials({
            BROWSERSTACK_USER: ' user ',
            BROWSERSTACK_KEY: ' key ',
        }, false)).toEqual({
            user: 'user',
            key: 'key',
        });
    });
});
