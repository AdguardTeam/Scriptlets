import { GoogleTagServicesGpt, GoogleTagServicesGptNames } from '../redirects/googletagservices-gpt';

/**
 * @scriptlet googletagservices-gpt
 *
 * @description
 * Mocks Google Publisher Tag API.
 * Rewarded ads are granted 5 s after `makeRewardedVisible()`, or after `googletag.rewardDelayMs` ms if a rule sets it.
 *
 * ### Examples
 *
 * ```adblock
 * example.org#%#//scriptlet('googletagservices-gpt')
 * ```
 *
 * ```adblock
 * ! Sets the rewarded-ad delay to 15 s on example.org
 * example.org#%#//scriptlet('set-constant', 'googletag.rewardDelayMs', '15000')
 * ```
 *
 * @added v1.10.25.
 */
export { GoogleTagServicesGpt, GoogleTagServicesGptNames };
