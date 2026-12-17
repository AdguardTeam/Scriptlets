/**
 * Target of a value limited by {@link getLimitedValue}:
 * - `cookie` for `set-cookie` and `set-cookie-reload`,
 * - `storage` for `set-local-storage-item` and `set-session-storage-item`.
 */
export type LimitedValueTarget = 'cookie' | 'storage';

/**
 * Returns the value which a non-trusted cookie or storage scriptlet should write,
 * for `storage` also the `$remove$` marker, for which the item is removed instead,
 * or `null` if the value is not allowed.
 *
 * Allowed for both targets:
 * - predefined keywords in any case, e.g. `true`, `Necessary` or `dismissed`;
 * - exact-case `emptyArr` and `emptyObj`, returned as `[]` and `{}`;
 * - decimal integers from `-32767` to `32767`, e.g. `1`, `-1` or `0010000`.
 *
 * Allowed only for `storage`:
 * - `undefined`, `null`, `[]`, `{}` and `""` in any case,
 *   and an empty string;
 * - exact-case `$remove$`, for which the item is removed.
 *
 * Any of these values, except `emptyArr`, `emptyObj` and `$remove$`, is also allowed
 * in double quotes, e.g. `"no"` or `"1"`, as in uBO.
 *
 * Allowed values are returned as given, e.g. with their quotes, leading zeros and case,
 * except `emptyArr` and `emptyObj`.
 *
 * This is the only place where the allowed values are defined,
 * so a new value should be added here and documented in the `set-cookie` scriptlet,
 * or in the storage scriptlets if it is storage-only.
 *
 * @param value Value argument of the scriptlet.
 * @param target Where the value is written.
 *
 * @returns Value to write, for `storage` also the `$remove$` marker, for which the caller
 * removes the item instead of writing it, or `null` if the value is not allowed.
 */
export const getLimitedValue = (value: string, target: LimitedValueTarget): string | null => {
    // !IMPORTANT: Do not move constants outside of this function,
    // as helpers are injected into scriptlets one by one
    const MIN_INTEGER = -32767;
    const MAX_INTEGER = 32767;
    // Optional minus sign and decimal digits only, e.g. '-1', but not '+1', '- 1' or '-1.5'
    const INTEGER_REGEXP = /^-?\d+$/;
    // Value in one pair of double quotes, e.g. '"no"', as in uBO;
    // '""' is not matched as a quoted empty string, so it is checked as it is
    const QUOTED_VALUE_REGEXP = /^"(.+)"$/;
    const EMPTY_ARRAY_KEYWORD = 'emptyArr';
    const EMPTY_OBJECT_KEYWORD = 'emptyObj';
    const REMOVE_KEYWORD = '$remove$';

    // Matched in any case, for both targets
    const KEYWORDS = new Set([
        'accept',
        'accepted',
        'agree',
        'all',
        'allow',
        'allowed',
        'approved',
        'checked',
        'closed',
        'decline',
        'declined',
        'denied',
        'deny',
        'disable',
        'disabled',
        'disagree',
        'disallow',
        'disapproved',
        'dismiss',
        'dismissed',
        'done',
        'enable',
        'enabled',
        'essential',
        'f',
        'false',
        'forbidden',
        'forever',
        'functional',
        'given',
        'granted',
        'hidden',
        'hide',
        'mandatory',
        'n',
        'necessary',
        'next',
        'no',
        'none',
        'nonessential',
        'notaccepted',
        'off',
        'ok',
        'on',
        'reject',
        'rejected',
        'required',
        'set',
        't',
        'true',
        'unchecked',
        'unset',
        'y',
        'yes',
    ]);

    // Matched in any case, for storage only
    const STORAGE_KEYWORDS = new Set([
        '',
        '""',
        '[]',
        'null',
        'undefined',
        '{}',
    ]);

    if (typeof value !== 'string') {
        return null;
    }

    // Aliases are matched before quotes are removed, so '"emptyArr"' is not an alias, as in uBO
    if (value === EMPTY_ARRAY_KEYWORD) {
        return '[]';
    }

    if (value === EMPTY_OBJECT_KEYWORD) {
        return '{}';
    }

    // Only the exact value removes the item, so it is not allowed in other case or in quotes
    if (value === REMOVE_KEYWORD) {
        return target === 'storage' ? value : null;
    }

    const quotedMatch = QUOTED_VALUE_REGEXP.exec(value);
    const unquotedValue = quotedMatch ? quotedMatch[1] : value;
    const lowerCaseValue = unquotedValue.toLowerCase();

    if (KEYWORDS.has(lowerCaseValue)) {
        return value;
    }

    if (target === 'storage' && STORAGE_KEYWORDS.has(lowerCaseValue)) {
        return value;
    }

    if (INTEGER_REGEXP.test(unquotedValue)) {
        // Range of the value without quotes is checked for both targets
        const integer = parseInt(unquotedValue, 10);
        if (integer >= MIN_INTEGER && integer <= MAX_INTEGER) {
            return value;
        }
    }

    return null;
};
