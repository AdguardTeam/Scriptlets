import { describe, test, expect } from 'vitest';

import { getLimitedValue } from '../../src/helpers/limited-value-utils';

/**
 * Keywords allowed for both cookies and storage, in any case.
 */
const KEYWORDS = [
    'true',
    't',
    'false',
    'f',
    'yes',
    'y',
    'no',
    'n',
    'ok',
    'on',
    'off',
    'accept',
    'accepted',
    'notaccepted',
    'reject',
    'rejected',
    'allow',
    'allowed',
    'disallow',
    'deny',
    'denied',
    'enable',
    'enabled',
    'disable',
    'disabled',
    'necessary',
    'required',
    'hide',
    'hidden',
    'essential',
    'nonessential',
    'checked',
    'unchecked',
    'forbidden',
    'forever',
    'declined',
    'mandatory',
    'all',
    // the same as in uBO
    'approved',
    'disapproved',
    'dismiss',
    'dismissed',
    'none',
    'functional',
    'granted',
    'done',
    'decline',
    'closed',
    'next',
    'disagree',
    'agree',
    'set',
    'unset',
    'given',
];

/**
 * Values which are allowed only for storage, returned as given.
 */
const STORAGE_ONLY_VALUES = [
    '',
    'undefined',
    'null',
    'UNDEFINED',
    'Null',
    'NULL',
    '[]',
    '{}',
    '""',
    '$remove$',
    // in double quotes
    '"null"',
    '"UNDEFINED"',
    '"[]"',
    '"{}"',
    // empty string in double quotes, in double quotes, as in uBO
    '""""',
];

/**
 * Values which are not allowed for any target.
 */
const INVALID_VALUES = [
    // exact case only
    'EMPTYARR',
    'emptyarr',
    'EmptyObj',
    '$REMOVE$',
    '$Remove$',
    // aliases and the remove instruction are not allowed in quotes
    '"emptyArr"',
    '"emptyObj"',
    '"$remove$"',
    // out of range or not decimal integers
    '32768',
    '99999999999999999999',
    '1.5',
    '+1',
    '1e3',
    '0x10',
    ' 1',
    '1 ',
    // negative values out of range or not decimal integers
    '-32768',
    '-99999999999999999999',
    '-',
    '--1',
    '1-',
    '-1.5',
    '- 1',
    ' -1',
    '-1 ',
    '-+1',
    '+-1',
    '-1e3',
    '-0x10',
    // minus sign U+2212 instead of hyphen-minus
    '\u22121',
    // keywords with extra characters
    ' true',
    'true ',
    'yes!',
    // not in the list
    '_pcbc',
    'test_string',
    'approve',
    '["item"]',
    '{"key":value"}',
    '[1]',
    // not one pair of double quotes around an allowed value
    '"',
    '"""',
    '"no',
    'no"',
    '""no""',
    "'no'",
    '`no`',
    '" no"',
    '"no "',
    '"_pcbc"',
    // out of range or not decimal integers in double quotes,
    // also for cookies, unlike uBO which checks the range of the value with the quotes there
    '"32768"',
    '"-32768"',
    '"99999"',
    '"1.5"',
    '"+1"',
];

describe('getLimitedValue', () => {
    describe('keywords are allowed for both targets, in any case, as given', () => {
        const cases = KEYWORDS.flatMap((keyword) => [
            keyword,
            keyword.toUpperCase(),
            // mixed case, e.g. 'nECESSARY'
            keyword.charAt(0) + keyword.slice(1).toUpperCase(),
        ]);

        test.each(cases)('%s', (value) => {
            expect(getLimitedValue(value, 'cookie')).toBe(value);
            expect(getLimitedValue(value, 'storage')).toBe(value);
        });
    });

    test.each([
        { value: 'emptyArr', expected: '[]' },
        { value: 'emptyObj', expected: '{}' },
    ])('$value is allowed for both targets in exact case', ({ value, expected }) => {
        expect(getLimitedValue(value, 'cookie')).toBe(expected);
        expect(getLimitedValue(value, 'storage')).toBe(expected);
    });

    describe('integers from -32767 to 32767 are allowed for both targets, as given', () => {
        test.each([
            '0',
            '00',
            '000',
            '1',
            '0007',
            '0010000',
            '00011',
            '32767',
            '032767',
            '-1',
            '-01',
            '-100',
            '-32767',
            '-032767',
            '-0',
            '-00',
        ])('%s', (value) => {
            expect(getLimitedValue(value, 'cookie')).toBe(value);
            expect(getLimitedValue(value, 'storage')).toBe(value);
        });
    });

    describe('values in double quotes are allowed for both targets, as given', () => {
        test.each([
            '"no"',
            '"NO"',
            '"Necessary"',
            '"dismissed"',
            '"denied"',
            '"1"',
            '"00"',
            '"-1"',
            '"-0"',
            '"32767"',
            '"-32767"',
        ])('%s', (value) => {
            expect(getLimitedValue(value, 'cookie')).toBe(value);
            expect(getLimitedValue(value, 'storage')).toBe(value);
        });
    });

    describe('storage-only values', () => {
        test.each(STORAGE_ONLY_VALUES)('%j', (value) => {
            expect(getLimitedValue(value, 'storage')).toBe(value);
            expect(getLimitedValue(value, 'cookie')).toBeNull();
        });
    });

    describe('invalid values are not allowed for any target', () => {
        test.each(INVALID_VALUES)('%j', (value) => {
            expect(getLimitedValue(value, 'cookie')).toBeNull();
            expect(getLimitedValue(value, 'storage')).toBeNull();
        });
    });

    describe('non-string values are not allowed for any target', () => {
        test.each([
            undefined,
            null,
            1,
            0,
            true,
            false,
            {},
            [],
        ])('%j', (value) => {
            expect(getLimitedValue(value as unknown as string, 'cookie')).toBeNull();
            expect(getLimitedValue(value as unknown as string, 'storage')).toBeNull();
        });
    });

    test('works when stringified alone, as it is injected into scriptlets', () => {
        // eslint-disable-next-line @typescript-eslint/no-implied-eval
        const injected = new Function(`return ${getLimitedValue.toString()}`)() as typeof getLimitedValue;
        expect(injected('necessary', 'storage')).toBe('necessary');
        expect(injected('emptyArr', 'cookie')).toBe('[]');
        expect(injected('15', 'storage')).toBe('15');
        expect(injected('-1', 'cookie')).toBe('-1');
        expect(injected('00', 'cookie')).toBe('00');
        expect(injected('"no"', 'storage')).toBe('"no"');
        expect(injected('"32768"', 'cookie')).toBeNull();
        expect(injected('[]', 'storage')).toBe('[]');
        expect(injected('[]', 'cookie')).toBeNull();
        expect(injected('dismissed', 'cookie')).toBe('dismissed');
        expect(injected('-32768', 'storage')).toBeNull();
        expect(injected('$remove$', 'storage')).toBe('$remove$');
        expect(injected('$remove$', 'cookie')).toBeNull();
        expect(injected('approve', 'cookie')).toBeNull();
    });
});
