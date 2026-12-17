/* eslint-disable no-underscore-dangle */
import {
    beforeEach,
    afterEach,
    describe,
    test,
    expect,
    vi,
} from 'vitest';

import { setCookieReload } from '../../src/scriptlets/set-cookie-reload';
import { parseCookieString } from '../../src/helpers';
import { clearGlobalProps, clearCookie } from '../helpers';

beforeEach(() => {
    window.__debug = () => {
        window.hit = 'FIRED';
    };
    Object.defineProperty(window, 'location', {
        configurable: true,
        value: {
            reload: vi.fn(),
        },
    });

    // Mocking console.trace() because
    // it causes errors in tests using jest
    window.console.trace = vi.fn();
});

afterEach(() => {
    clearGlobalProps('hit', '__debug');
    vi.clearAllMocks();
});

describe('Test set-cookie-reload scriptlet', () => {
    const sourceParams = {
        name: 'set-cookie-reload',
        verbose: true,
    };

    test.each([
        { id: 1, value: 'true', expected: 'true' },
        { id: 2, value: 'Necessary', expected: 'Necessary' },
        { id: 3, value: 'ok', expected: 'ok' },
        { id: 4, value: 'dismissed', expected: 'dismissed' },
        { id: 5, value: '1', expected: '1' },
        { id: 6, value: '32767', expected: '32767' },
        { id: 7, value: '-1', expected: '-1' },
        { id: 8, value: '-32767', expected: '-32767' },
        // values which are written differently from the argument or were written so before
        { id: 9, value: 'emptyArr', expected: '[]' },
        { id: 10, value: 'emptyObj', expected: '{}' },
        { id: 11, value: '00', expected: '00' },
        { id: 12, value: '-01', expected: '-01' },
        { id: 13, value: '-0', expected: '-0' },
        { id: 14, value: '"1"', expected: '"1"' },
        { id: 15, value: '"no"', expected: '"no"' },
    ])('sets cookie with value $value and reloads once', ({ id, value, expected }) => {
        // id-based name, as a value may contain characters which are not allowed in a name, e.g. quotes
        const cName = `__test-cookie_reload_valid_${id}`;

        setCookieReload(sourceParams, cName, value);

        expect(parseCookieString(document.cookie)[cName]).toBe(expected);
        expect(window.location.reload).toHaveBeenCalledTimes(1);
        expect(window.hit).toBe('FIRED');

        // Run scriptlet again, e.g. after the reload,
        // to check that the page is not reloaded because the cookie is already set
        clearGlobalProps('hit');
        setCookieReload(sourceParams, cName, value);
        expect(window.location.reload).toHaveBeenCalledTimes(1);
        expect(window.hit).toBe(undefined);

        clearCookie(cName);
    });

    test('cookie already set, should not reload', () => {
        const cName = '__test-cookie_reload_already_set';
        const cValue = 'accepted';

        document.cookie = `${cName}=${cValue}; path=/`;

        setCookieReload(sourceParams, cName, cValue);

        expect(parseCookieString(document.cookie)[cName]).toBe(cValue);
        expect(window.location.reload).toHaveBeenCalledTimes(0);
        expect(window.hit).toBe(undefined);

        clearCookie(cName);
    });

    test.each([
        { value: 'emptyArr', preset: '[]' },
        { value: 'emptyObj', preset: '{}' },
        { value: '00', preset: '00' },
        { value: '"1"', preset: '"1"' },
    ])('cookie already set to the written value of $value, should not reload', ({ value, preset }) => {
        const cName = '__test-cookie_reload_written_value_set';

        document.cookie = `${cName}=${preset}; path=/`;

        setCookieReload(sourceParams, cName, value);

        expect(parseCookieString(document.cookie)[cName]).toBe(preset);
        expect(window.location.reload).toHaveBeenCalledTimes(0);
        expect(window.hit).toBe(undefined);

        clearCookie(cName);
    });

    test.each([
        { value: 'emptyArr', preset: 'emptyArr', expected: '[]' },
        { value: 'emptyObj', preset: 'emptyObj', expected: '{}' },
        { value: '00', preset: '0', expected: '00' },
        { value: '"1"', preset: '1', expected: '"1"' },
    ])('cookie set to $preset is set to the written value of $value and reloads', ({ value, preset, expected }) => {
        const cName = '__test-cookie_reload_other_value_set';

        document.cookie = `${cName}=${preset}; path=/`;

        setCookieReload(sourceParams, cName, value);

        expect(parseCookieString(document.cookie)[cName]).toBe(expected);
        expect(window.location.reload).toHaveBeenCalledTimes(1);
        expect(window.hit).toBe('FIRED');

        clearCookie(cName);
    });

    test.each([
        { value: 'approve' },
        { value: '"32768"' },
        { value: '"emptyArr"' },
        { value: '[]' },
        { value: '""' },
        { value: '32768' },
        { value: '-32768' },
        { value: '--1' },
        { value: '$remove$' },
        { value: 'null' },
        { value: '' },
        { value: undefined },
    ])('does nothing for invalid value $value', ({ value }) => {
        const cName = '__test-cookie_reload_invalid';

        setCookieReload(sourceParams, cName, value);

        expect(parseCookieString(document.cookie)[cName]).toBe(undefined);
        expect(window.location.reload).toHaveBeenCalledTimes(0);
        expect(window.hit).toBe(undefined);

        clearCookie(cName);
    });

    test('does nothing for invalid path', () => {
        const cName = '__test-cookie_reload_invalid_path';

        setCookieReload(sourceParams, cName, 'true', '/path');

        expect(parseCookieString(document.cookie)[cName]).toBe(undefined);
        expect(window.location.reload).toHaveBeenCalledTimes(0);
        expect(window.hit).toBe(undefined);
    });
});
