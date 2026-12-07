import { PianoAnalytics, PianoAnalyticsNames } from '../redirects/piano-analytics';

/**
 * @scriptlet piano-analytics
 *
 * @description
 * Mocks the JavaScript SDK of Piano Analytics, i.e. the `pa` global, see the `piano-analytics` redirect resource.
 *
 * Should be used together with a rule which blocks the SDK, e.g. if redirects are not supported.
 * Unlike the redirect resource, it cannot fire the `load` event of the blocked script,
 * so pages which wait for it need the redirect resource.
 * As it runs at document start, a configuration which the page sets after it, e.g. in `_pac`, `window.pdl`
 * or the `data-config` attribute of the script, is not applied, as by the SDK for one set after it has loaded,
 * e.g. the names of the global and of the queue, or the default privacy and consent modes, which are `optin`
 * and `opt-in` then; only `pdl.requireConsent` is read when the page sets a consent mode. If the page enables
 * the consent modes only by `consentDefaultMode`, `consent.setMode()` sets no mode then, unlike by the SDK.
 * On such pages, use the redirect resource instead of the scriptlet, not together with it: the redirect resource
 * which runs after the scriptlet uses its object, so the modes of the scriptlet are kept.
 *
 * ### Examples
 *
 * ```adblock
 * ||tag.aticdn.net/piano-analytics.js$script,domain=example.org
 * example.org#%#//scriptlet('piano-analytics')
 * ```
 *
 * @added unknown.
 */
export { PianoAnalytics, PianoAnalyticsNames };
