import { GoogleTagServicesGpt, GoogleTagServicesGptNames } from '../redirects/googletagservices-gpt';

/**
 * @scriptlet googletagservices-gpt
 *
 * @description
 * Mocks Google Publisher Tag API.
 * Rewarded ads are granted 5 s after `makeRewardedVisible()`, or after `googletag.rewardDelayMs` ms if a rule sets it.
 * The `payload` of `rewardedSlotGranted` is `null`, or the `{ type, amount }` which a `trusted-set-constant` rule
 * sets as `googletag.rewardPayload`: an object, not an array, with a string `type` and a finite number `amount`,
 * e.g. `{"type":"coins","amount":20}`, not `"20"`.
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
 * ```adblock
 * ! Sets the reward of rewarded ads on example.org to 20 coins
 * example.org#%#//scriptlet('trusted-set-constant', 'googletag.rewardPayload', '{"type":"coins","amount":20}')
 * ```
 *
 * @added v1.10.25.
 */
export { GoogleTagServicesGpt, GoogleTagServicesGptNames };
