import {
    hit,
    logMessage,
    getLimitedValue,
    serializeCookie,
    isValidCookiePath,
    getCookiePath,
} from '../helpers';

/* eslint-disable max-len */
/**
 * @scriptlet set-cookie
 *
 * @description
 * Sets a cookie with the specified name, value, path, and domain.
 *
 * Related UBO scriptlet:
 * https://github.com/gorhill/uBlock/wiki/Resources-Library#set-cookiejs-
 *
 * ### Syntax
 *
 * ```text
 * example.org#%#//scriptlet('set-cookie', name, value[, path[, domain]])
 * ```
 *
 * - `name` — required, cookie name to be set
 * - `value` — required, cookie value; possible values:
 *     - decimal integer from `-32767` to `32767`, e.g. `-1`, set as given, e.g. `00` as `00`
 *     - one of the predefined constants in any case variation:
 *         - `true` / `t`
 *         - `false` / `f`
 *         - `yes` / `y`
 *         - `no` / `n`
 *         - `ok`
 *         - `on` / `off`
 *         - `all`
 *         - `none`
 *         - `accept` / `accepted` / `notaccepted`
 *         - `reject` / `rejected`
 *         - `allow` / `allowed`
 *         - `approved` / `disapproved`
 *         - `agree` / `disagree`
 *         - `decline` / `declined`
 *         - `dismiss` / `dismissed`
 *         - `granted` / `given`
 *         - `disallow` / `deny` / `denied`
 *         - `enable` / `enabled`
 *         - `disable` / `disabled`
 *         - `mandatory`
 *         - `functional`
 *         - `necessary` / `required`
 *         - `hide` / `hidden`
 *         - `essential` / `nonessential`
 *         - `checked` / `unchecked`
 *         - `forbidden` / `forever`
 *         - `set` / `unset`
 *         - `done` / `closed` / `next`
 *     - one of the predefined constants in exact case:
 *         - `emptyArr` to set an empty array `[]`
 *         - `emptyObj` to set an empty object `{}`
 *     - any of the values above in double quotes, e.g. `"no"` or `"1"`, set with the quotes,
 *       except `emptyArr` and `emptyObj`
 *
 *   The same values are allowed in [set-cookie-reload](#set-cookie-reload),
 *   [set-local-storage-item](#set-local-storage-item) and [set-session-storage-item](#set-session-storage-item).
 * - `path` — optional, cookie path, defaults to `/`; possible values:
 *     - `/` — root path
 *     - `none` — to set no path at all, so the browser uses its default path, i.e. the directory of the page
 * - `domain` — optional, cookie domain, if not set the cookie is set without a domain,
 *              i.e. only for the host of the page and not for its subdomains,
 *              if the origin of the page does not contain the domain, the cookie will not be set
 *
 *   For either supported path value, a `__Host-` cookie uses Path `/` and stays on the page's host:
 *   a supplied domain is only checked against the origin and is not set on such a cookie.
 *
 * > Note that the scriptlet does not encode a cookie name,
 * > e.g. name 'a:b' will be set as 'a:b' and not as 'a%3Ab'.
 * >
 * > Also if a cookie name includes `;`, the cookie will not be set since this may cause the cookie to break.
 *
 * ### Examples
 *
 * ```adblock
 * example.org#%#//scriptlet('set-cookie', 'CookieConsent', '1')
 *
 * example.org#%#//scriptlet('set-cookie', 'gdpr-settings-cookie', 'true')
 *
 * example.org#%#//scriptlet('set-cookie', 'cookie_consent', 'ok', 'none')
 *
 * example.org#%#//scriptlet('set-cookie', 'test', '1', 'none', 'example.org')
 * ```
 *
 * @added v1.2.3.
 */
/* eslint-enable max-len */
export function setCookie(source, name, value, path = '/', domain = '') {
    const validValue = getLimitedValue(value, 'cookie');
    if (validValue === null) {
        logMessage(source, `Invalid cookie value: '${value}'`);
        return;
    }

    if (!isValidCookiePath(path)) {
        logMessage(source, `Invalid cookie path: '${path}'`);
        return;
    }

    if (!document.location.origin.includes(domain)) {
        logMessage(source, `Cookie domain not matched by origin: '${domain}'`);
        return;
    }

    const cookieToSet = serializeCookie(name, validValue, path, domain, false);
    if (!cookieToSet) {
        logMessage(source, 'Invalid cookie name or value');
        return;
    }

    hit(source);
    document.cookie = cookieToSet;
}

export const setCookieNames = [
    'set-cookie',
    // aliases are needed for matching the related scriptlet converted into our syntax
    'set-cookie.js',
    'ubo-set-cookie.js',
    'ubo-set-cookie',
];

// eslint-disable-next-line prefer-destructuring
setCookie.primaryName = setCookieNames[0];

setCookie.injections = [
    hit,
    logMessage,
    getLimitedValue,
    serializeCookie,
    isValidCookiePath,
    getCookiePath,
];
