import {
    hit,
    logMessage,
    setStorageItem,
    removeStorageItem,
    getLimitedValue,
    isValidStrPattern,
    toRegExp,
} from '../helpers';

/* eslint-disable max-len */
/**
 * @scriptlet set-local-storage-item
 *
 * @description
 * Adds specified key and its value to localStorage object, or updates the value of the key if it already exists.
 * Scriptlet won't set item if storage is full.
 *
 * To remove item from localStorage use `$remove$` as a value.
 *
 * Related UBO scriptlet:
 * https://github.com/gorhill/uBlock/wiki/Resources-Library#set-local-storage-itemjs-
 *
 * ### Syntax
 *
 * ```text
 * example.com#%#//scriptlet('set-local-storage-item', 'key', 'value')
 * ```
 *
 * - `key` — required, key name to be set. Should be a string for setting,
 *   but it also can be a regular expression for removing items from localStorage.
 * - `value` — required, key value; possible values:
 *     - any value allowed in [set-cookie](#set-cookie), e.g. `1`, `true`, `necessary` or `emptyArr`
 *     - one of the following constants in any case variation, stored as text in the given case, e.g. `NULL` as `NULL`:
 *         - `undefined`
 *         - `null`
 *     - one of the following constants, stored as text:
 *         - `[]` — empty array
 *         - `{}` — empty object
 *         - `""` — empty string in double quotes
 *     - `undefined`, `null`, `[]`, `{}` and `""` in double quotes, e.g. `"null"` or `"[]"`, stored with the quotes
 *     - `''` — empty string; it should be specified explicitly, as the item is not set if the value is omitted
 *     - `$remove$` in exact case — remove specific item from localStorage;
 *       other case variations, e.g. `$REMOVE$`, and `"$remove$"` in quotes are not allowed
 *
 * ### Examples
 *
 * ```adblock
 * example.org#%#//scriptlet('set-local-storage-item', 'player.live.current.mute', 'false')
 *
 * example.org#%#//scriptlet('set-local-storage-item', 'exit-intent-marketing', '1')
 *
 * ! Removes the item with key 'foo' from local storage
 * example.org#%#//scriptlet('set-local-storage-item', 'foo', '$remove$')
 *
 * ! Removes from local storage all items whose key matches the regular expression `/mp_.*_mixpanel/`
 * example.org#%#//scriptlet('set-local-storage-item', '/mp_.*_mixpanel/', '$remove$')
 * ```
 *
 * @added v1.4.3.
 */
/* eslint-enable max-len */

export function setLocalStorageItem(source, key, value) {
    if (typeof key === 'undefined') {
        logMessage(source, 'Item key should be specified.');
        return;
    }

    // Empty string is a valid value, so it should not be checked as falsy
    const validValue = getLimitedValue(value, 'storage');
    if (validValue === null) {
        logMessage(source, `Invalid storage item value: '${value}'`);
        return;
    }

    const { localStorage } = window;
    if (validValue === '$remove$') {
        removeStorageItem(source, localStorage, key);
    } else {
        setStorageItem(source, localStorage, key, validValue);
    }
    hit(source);
}

export const setLocalStorageItemNames = [
    'set-local-storage-item',
    // aliases are needed for matching the related scriptlet converted into our syntax
    'set-local-storage-item.js',
    'ubo-set-local-storage-item.js',
    'ubo-set-local-storage-item',
];

// eslint-disable-next-line prefer-destructuring
setLocalStorageItem.primaryName = setLocalStorageItemNames[0];

setLocalStorageItem.injections = [
    hit,
    logMessage,
    setStorageItem,
    removeStorageItem,
    getLimitedValue,
    // following helpers are needed for helpers above
    isValidStrPattern,
    toRegExp,
];
