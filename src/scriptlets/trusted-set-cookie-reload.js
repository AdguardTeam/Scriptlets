import {
    hit,
    logMessage,
    isCookieSetWithValue,
    serializeCookie,
    isValidCookiePath,
    parseKeywordValue,
    getTrustedCookieOffsetMs,
    parseCookieString,
    getCookiePath,
} from '../helpers';

/* eslint-disable max-len */
/**
 * @trustedScriptlet trusted-set-cookie-reload
 *
 * @description
 * Sets a cookie with arbitrary name and value,
 * and with optional ability to offset cookie attribute 'expires', set path
 * and set domain.
 * Also reloads the current page after the cookie setting.
 * If reloading option is not needed, use the [`trusted-set-cookie` scriptlet](#trusted-set-cookie).
 *
 * ### Syntax
 *
 * ```text
 * example.org#%#//scriptlet('trusted-set-cookie-reload', name, value[, offsetExpiresSec[, path[, domain]]])
 * ```
 *
 * - `name` — required, cookie name to be set
 * - `value` — required, cookie value. Possible values:
 *     - arbitrary value
 *     - empty string for no value
 *     - `$now$` keyword for setting current time in ms, e.g 1667915146503
 *     - `$currentDate$` keyword for setting current time as string, e.g 'Tue Nov 08 2022 13:53:19 GMT+0300'
 *     - `$currentISODate$` keyword for setting current date in the date time string format,
 *       e.g '2022-11-08T13:53:19.650Z'
 *     - value with keywords listed above used as a part of it,
 *       e.g `{"count":1,"firstTime":$now$}`; more than one keyword can be used
 * - `offsetExpiresSec` — optional, offset from current time in seconds, after which cookie should expire;
 *   defaults to no offset. Possible values:
 *     - positive integer in seconds
 *     - `1year` keyword for setting expiration date to one year
 *     - `1day` keyword for setting expiration date to one day
 * - `path` — optional, argument for setting cookie path, defaults to `/`; possible values:
 *     - `/` — root path
 *     - `none` — to set no path at all, so the browser uses its default path, i.e. the directory of the page
 * - `domain` — optional, cookie domain, if not set the cookie is set without a domain,
 *              i.e. only for the host of the page and not for its subdomains,
 *              if the origin of the page does not contain the domain, the cookie will not be set
 *
 *   For either supported path value, a `__Host-` cookie uses Path `/` and stays on the page's host:
 *   a supplied domain is only checked against the origin and is not set on such a cookie.
 *
 * > Note that the scriptlet does not encode cookie names and values.
 * > As a result, if a cookie's name or value includes `;`,
 * > the scriptlet will not set the cookie since this may cause the cookie to break.
 *
 * ### Examples
 *
 * 1. Set cookie and reload the page after it
 *
 *     ```adblock
 *     example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', 'accept')
 *     ```
 *
 * 1. Set cookie with `new Date().getTime()` value and reload the page after it
 *
 *     ```adblock
 *     example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', '$now$')
 *     ```
 *
 * 1. Set cookie with keywords used as a part of the value and reload the page after it
 *
 *     ```adblock
 *     example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', '{"count":1,"firstTime":$now$}')
 *     ```
 *
 * 1. Set cookie which will expire in 3 days and reload the page after it
 *
 *     ```adblock
 *     example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', 'accept', '259200')
 *     ```
 *
 * 1. Set cookie which will expire in one year and reload the page after it
 *
 *     ```adblock
 *     example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', 'accept', '1year')
 *     ```
 *
 * 1. Set cookie with no 'expire' and no path, reload the page after it
 *
 *     ```adblock
 *     example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', 'decline', '', 'none')
 *     ```
 *
 * 1. Set cookie with domain
 *
 *     ```adblock
 *     example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', 'decline', '', 'none', 'example.org')
 *     ```
 *
 * @added v1.7.10.
 */
/* eslint-enable max-len */

export function trustedSetCookieReload(source, name, value, offsetExpiresSec = '', path = '/', domain = '') {
    if (typeof name === 'undefined') {
        logMessage(source, 'Cookie name should be specified');
        return;
    }
    if (typeof value === 'undefined') {
        logMessage(source, 'Cookie value should be specified');
        return;
    }

    // Prevent infinite reloads if cookie was already set or blocked by the browser
    // https://github.com/AdguardTeam/Scriptlets/issues/212
    if (isCookieSetWithValue(document.cookie, name, value)) {
        return;
    }

    const parsedValue = parseKeywordValue(value);

    if (!isValidCookiePath(path)) {
        logMessage(source, `Invalid cookie path: '${path}'`);
        return;
    }

    if (!document.location.origin.includes(domain)) {
        logMessage(source, `Cookie domain not matched by origin: '${domain}'`);
        return;
    }

    let cookieToSet = serializeCookie(name, parsedValue, path, domain, false);
    if (!cookieToSet) {
        logMessage(source, 'Invalid cookie name or value');
        return;
    }

    // TODO: Move this concat to serializeCookie
    if (offsetExpiresSec) {
        const parsedOffsetMs = getTrustedCookieOffsetMs(offsetExpiresSec);

        if (!parsedOffsetMs) {
            logMessage(source, `Invalid offsetExpiresSec value: ${offsetExpiresSec}`);
            return;
        }

        const expires = Date.now() + parsedOffsetMs;
        cookieToSet += `; expires=${new Date(expires).toUTCString()}`;
    }

    document.cookie = cookieToSet;
    hit(source);

    // Get cookie value, it's required for checking purpose
    // in case if $now$ or $currentDate$ value is used
    // https://github.com/AdguardTeam/Scriptlets/issues/291
    const cookieValueToCheck = parseCookieString(document.cookie)[name];

    // Only reload the page if cookie was set
    // https://github.com/AdguardTeam/Scriptlets/issues/212
    if (isCookieSetWithValue(document.cookie, name, cookieValueToCheck)) {
        window.location.reload();
    }
}

export const trustedSetCookieReloadNames = [
    'trusted-set-cookie-reload',
    // trusted scriptlets support no aliases
];

// eslint-disable-next-line prefer-destructuring
trustedSetCookieReload.primaryName = trustedSetCookieReloadNames[0];

trustedSetCookieReload.injections = [
    hit,
    logMessage,
    isCookieSetWithValue,
    serializeCookie,
    isValidCookiePath,
    getTrustedCookieOffsetMs,
    parseKeywordValue,
    parseCookieString,
    getCookiePath,
];
