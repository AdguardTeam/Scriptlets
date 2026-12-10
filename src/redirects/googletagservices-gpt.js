/* eslint-disable func-names */
import {
    hit,
    noopFunc,
    noopThis,
    noopNull,
    noopArray,
    noopStr,
    runProtected,
} from '../helpers';

/**
 * @redirect googletagservices-gpt
 *
 * @description
 * Mocks Google Publisher Tag API.
 * Rewarded ads are granted 5 s after `makeRewardedVisible()`, or after `googletag.rewardDelayMs` ms if a rule sets it.
 * The `payload` of `rewardedSlotGranted` is `null`, or the `{ type, amount }` which a `trusted-set-constant` rule
 * sets as `googletag.rewardPayload`: an object, not an array, with a string `type` and a finite number `amount`,
 * e.g. `{"type":"coins","amount":20}`, not `"20"`.
 *
 * Related UBO redirect resource:
 * https://github.com/gorhill/uBlock/blob/master/src/web_accessible_resources/googletagservices_gpt.js
 *
 * ### Examples
 *
 * ```adblock
 * ||googletagservices.com/tag/js/gpt.js$script,redirect=googletagservices-gpt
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
 * @added v1.0.10.
 */
export function GoogleTagServicesGpt(source) {
    const slotsById = new Map();
    const slotsPerPath = new Map();
    const eventCallbacks = new Map();

    const gTargeting = new Map();

    const addEventListener = function (name, listener) {
        if (!eventCallbacks.has(name)) {
            eventCallbacks.set(name, new Set());
        }
        eventCallbacks.get(name).add(listener);
        return this;
    };

    const removeEventListener = function (name, listener) {
        if (eventCallbacks.has(name)) {
            return eventCallbacks.get(name).delete(listener);
        }
        return false;
    };

    /**
     * Calls the listeners of an event as GPT does: directly, with the event as the only argument,
     * each in its own `try`, so that an error of one listener stops neither the others nor the mock.
     *
     * @param {string} name Name of the event.
     * @param {Function} getEvent Returns the event for each listener.
     */
    const callListeners = (name, getEvent) => {
        const listeners = Array.from(eventCallbacks.get(name) || []);
        for (let i = 0; i < listeners.length; i += 1) {
            const listener = listeners[i];
            runProtected(() => listener(getEvent()), []);
        }
    };

    const fireSlotEvent = (name, slot) => {
        return new Promise((resolve) => {
            requestAnimationFrame(() => {
                // each listener gets its own event object, so a change of its properties by one listener
                // does not reach the next one, while all of them get the same `size` array, as before
                const size = [0, 0];
                callListeners(name, () => ({ isEmpty: true, size, slot }));
                resolve();
            });
        });
    };

    const emptySlotElement = (slot) => {
        const node = document.getElementById(slot.getSlotElementId());
        while (node?.lastChild) {
            node.lastChild.remove();
        }
    };

    const recreateIframeForSlot = (slot) => {
        const eid = `google_ads_iframe_${slot.getId()}`;
        document.getElementById(eid)?.remove();
        const node = document.getElementById(slot.getSlotElementId());
        if (node) {
            const f = document.createElement('iframe');
            f.id = eid;
            f.srcdoc = '<body></body>';
            f.style = 'position:absolute; width:0; height:0; left:0; right:0; z-index:-1; border:0';
            f.setAttribute('width', 0);
            f.setAttribute('height', 0);
            // https://github.com/AdguardTeam/Scriptlets/issues/259
            f.setAttribute('data-load-complete', true);
            f.setAttribute('data-google-container-id', true);
            f.setAttribute('sandbox', '');
            node.appendChild(f);
        }
    };

    const displaySlot = (slot) => {
        if (!slot) {
            return;
        }
        const id = slot.getSlotElementId();
        if (!document.getElementById(id)) {
            return;
        }

        const parent = document.getElementById(id);
        if (parent) {
            parent.appendChild(document.createElement('div'));
        }

        emptySlotElement(slot);
        recreateIframeForSlot(slot);
        fireSlotEvent('slotRenderEnded', slot);
        fireSlotEvent('slotRequested', slot);
        fireSlotEvent('slotResponseReceived', slot);
        fireSlotEvent('slotOnload', slot);
        fireSlotEvent('impressionViewable', slot);
    };

    const companionAdsService = {
        addEventListener,
        removeEventListener,
        enableSyncLoading: noopFunc,
        setRefreshUnfilledSlots: noopFunc,
        getSlots: noopArray,
    };
    const contentService = {
        addEventListener,
        removeEventListener,
        setContent: noopFunc,
    };
    function PassbackSlot() { } // constructor

    PassbackSlot.prototype.display = noopFunc;
    PassbackSlot.prototype.get = noopNull;
    PassbackSlot.prototype.set = noopThis;
    PassbackSlot.prototype.setClickUrl = noopThis;
    PassbackSlot.prototype.setTagForChildDirectedTreatment = noopThis;
    PassbackSlot.prototype.setTargeting = noopThis;
    PassbackSlot.prototype.updateTargetingFromMap = noopThis;

    function SizeMappingBuilder() { } // constructor
    SizeMappingBuilder.prototype.addSize = noopThis;
    SizeMappingBuilder.prototype.build = noopNull;

    const getTargetingValue = (v) => {
        if (typeof v === 'string') {
            return [v];
        }
        try {
            return Array.prototype.flat.call(v);
        } catch {
            // do nothing
        }
        return [];
    };

    const updateTargeting = (targeting, map) => {
        if (typeof map === 'object') {
            for (const key in map) {
                if (Object.prototype.hasOwnProperty.call(map, key)) {
                    targeting.set(key, getTargetingValue(map[key]));
                }
            }
        }
    };

    const defineSlot = (adUnitPath, creatives, optDiv) => {
        if (slotsById.has(optDiv)) {
            document.getElementById(optDiv)?.remove();
            return slotsById.get(optDiv);
        }
        const attributes = new Map();
        const targeting = new Map();
        const exclusions = new Set();
        const response = {
            advertiserId: undefined,
            campaignId: undefined,
            creativeId: undefined,
            creativeTemplateId: undefined,
            lineItemId: undefined,
        };
        const sizes = [
            {
                getHeight: () => 2,
                getWidth: () => 2,
            },
        ];
        const num = (slotsPerPath.get(adUnitPath) || 0) + 1;
        slotsPerPath.set(adUnitPath, num);
        const id = `${adUnitPath}_${num}`;
        let clickUrl = '';
        let collapseEmptyDiv = null;
        const services = new Set();
        const config = {};
        const slot = {
            addService(e) {
                services.add(e);
                return slot;
            },
            clearCategoryExclusions: noopThis,
            clearTargeting(k) {
                if (k === undefined) {
                    targeting.clear();
                } else {
                    targeting.delete(k);
                }
            },
            // eslint-disable-next-line no-unused-vars
            defineSizeMapping(mapping) {
                return this;
            },
            get: (k) => attributes.get(k),
            getAdUnitPath: () => adUnitPath,
            getAttributeKeys: () => Array.from(attributes.keys()),
            getCategoryExclusions: () => Array.from(exclusions),
            getClickUrl: () => clickUrl,
            getCollapseEmptyDiv: () => collapseEmptyDiv,
            getConfig: (keys) => {
                const configKeys = Array.isArray(keys) ? keys : [keys];
                const googleTagServicesConfig = {};
                for (let i = 0; i < configKeys.length; i += 1) {
                    const key = configKeys[i];
                    if (key === 'clickUrl') {
                        googleTagServicesConfig[key] = clickUrl;
                    } else if (key === 'targeting') {
                        googleTagServicesConfig[key] = targeting;
                    } else {
                        googleTagServicesConfig[key] = config[key];
                    }
                }
                return Object.freeze(googleTagServicesConfig);
            },
            getContentUrl: () => '',
            getDivStartsCollapsed: () => null,
            getDomId: () => optDiv,
            getEscapedQemQueryId: () => '',
            getFirstLook: () => 0,
            getId: () => id,
            getHtml: () => '',
            getName: () => id,
            getOutOfPage: () => false,
            getResponseInformation: () => response,
            getServices: () => Array.from(services),
            getSizes: () => sizes,
            getSlotElementId: () => optDiv,
            getSlotId: () => slot,
            getTargeting: (k) => targeting.get(k) || gTargeting.get(k) || [],
            getTargetingKeys: () => Array.from(
                new Set(Array.of(...gTargeting.keys(), ...targeting.keys())),
            ),
            getTargetingMap: () => Object.assign(
                Object.fromEntries(gTargeting.entries()),
                Object.fromEntries(targeting.entries()),
            ),
            set(k, v) {
                attributes.set(k, v);
                return slot;
            },
            setCategoryExclusion(e) {
                exclusions.add(e);
                return slot;
            },
            setClickUrl(u) {
                clickUrl = u;
                return slot;
            },
            setCollapseEmptyDiv(v) {
                collapseEmptyDiv = !!v;
                return slot;
            },
            setConfig(obj) {
                try {
                    const entries = Object.entries(obj);
                    for (let i = 0; i < entries.length; i += 1) {
                        const entry = entries[i];
                        const key = entry[0];
                        const value = entry[1];
                        if (key === 'clickUrl') {
                            clickUrl = value;
                        } else if (key === 'targeting') {
                            updateTargeting(targeting, value);
                        } else {
                            config[key] = value;
                        }
                    }
                } catch (ex) {
                    // do nothing
                }
            },
            setSafeFrameConfig: noopThis,
            setTagForChildDirectedTreatment: noopThis,
            setTargeting(k, v) {
                targeting.set(k, getTargetingValue(v));
                return slot;
            },
            toString: () => id,
            updateTargetingFromMap(map) {
                updateTargeting(targeting, map);
                return slot;
            },
        };
        slotsById.set(optDiv, slot);
        return slot;
    };

    const REWARDED = 4;

    /**
     * Default delay of the reward of a rewarded ad after `makeRewardedVisible()`, in milliseconds.
     * Servers of sites check the time between the request of the ad and the reward, and refuse a reward
     * which comes too early; 5 s works on emojipedia.org, as its rule in AdGuard Base shows.
     */
    const DEFAULT_REWARD_DELAY = 5000;

    /**
     * Returns the delay of the reward: `googletag.rewardDelayMs` if it is a finite number >= 0, e.g. set by
     * a `set-constant` rule for a site whose server needs more time, otherwise `DEFAULT_REWARD_DELAY`.
     * It is read when the page calls `makeRewardedVisible()`, so a rule may set it before or after the mock runs.
     *
     * @returns {number} Delay in milliseconds.
     */
    const getRewardDelay = () => {
        try {
            const { rewardDelayMs } = window.googletag;
            // `Number.isFinite()` does not convert, so it is false for anything but a finite number
            if (Number.isFinite(rewardDelayMs) && rewardDelayMs >= 0) {
                return rewardDelayMs;
            }
        } catch (e) {
            // e.g. a getter of the page which throws
        }
        return DEFAULT_REWARD_DELAY;
    };

    /**
     * Returns the value of an own data property of an object, e.g. of `googletag.rewardPayload`.
     * No getter is called, and an inherited `value` of the descriptor, e.g. set on `Object.prototype`,
     * is ignored, as the `value` field is read by its own descriptor.
     *
     * @param {object} object The object.
     * @param {string} key Name of the property.
     * @returns {unknown} The value, or `undefined` for a getter or a property which is not own.
     */
    const getOwnDataValue = (object, key) => {
        const descriptor = Object.getOwnPropertyDescriptor(object, key);
        const valueDescriptor = descriptor ? Object.getOwnPropertyDescriptor(descriptor, 'value') : undefined;
        return valueDescriptor ? valueDescriptor.value : undefined;
    };

    /**
     * Returns the payload of a granted reward: a new `{ type, amount }` from `googletag.rewardPayload` if it is
     * an object which is not an array, with a string `type` and a finite number `amount`, e.g. set by
     * a `trusted-set-constant` rule for a site which shows the reward, otherwise `null`, as GPT gives for a reward
     * without a payload, e.g. also for an amount in quotes, which is a string.
     * `type` and `amount` are taken only from own data properties, which the JSON object of a `trusted-set-constant`
     * rule has, e.g. `{"type":"coins","amount":20}`, while plain `set-constant` rules define getters, so that
     * e.g. a `set-constant` rule of `googletag.rewardPayload` with `emptyObj` and rules of its `type` and `amount`
     * give `null`; so do a getter, an inherited property, or a read which throws, and no getter of the object
     * is called.
     * It is read at each grant, so a rule may set it before or after the mock runs, and each grant gets its own
     * object, which a change of the value of the rule or of an earlier payload does not change.
     *
     * @returns {{type: string, amount: number}|null} The payload.
     */
    const getRewardPayload = () => {
        try {
            const { rewardPayload } = window.googletag;
            if (typeof rewardPayload === 'object' && rewardPayload !== null && !Array.isArray(rewardPayload)) {
                // each property is read once, by its descriptor, so the payload has the values which are checked
                const type = getOwnDataValue(rewardPayload, 'type');
                const amount = getOwnDataValue(rewardPayload, 'amount');
                if (typeof type === 'string' && Number.isFinite(amount)) {
                    return { type, amount };
                }
            }
        } catch (e) {
            // e.g. a getter of the page which throws
        }
        return null;
    };

    /**
     * Rewarded slots mapped to the state of their flow: `defined`, `held` (displayed while the initial load
     * is disabled, so that the next `refresh()` starts it), or `started`. A destroyed slot is removed,
     * so its pending events are not fired.
     */
    const rewardedSlots = new Map();

    /**
     * Starts the flow of a rewarded slot without an ad: `rewardedSlotReady` is fired, after `DOMContentLoaded`
     * if the document is still parsed, and once the page calls `makeRewardedVisible()` of its event,
     * `rewardedSlotGranted`, `rewardedSlotVideoCompleted` and `rewardedSlotClosed`, after the delay
     * of `getRewardDelay()`. The events are deferred by timers, which are not paused with animation frames,
     * e.g. in a background tab, while pages wait for the events with a timeout; a frozen page still delays them.
     *
     * @param {object} slot The rewarded slot.
     */
    const startRewardedFlow = (slot) => {
        rewardedSlots.set(slot, 'started');
        /**
         * Fires an event of the slot unless the slot has been destroyed. `createEvent()` is called only then,
         * so that the payload of a grant, i.e. a getter of `googletag.rewardPayload`, is not read for a destroyed
         * slot, and the slot is checked again after it, as the getter may destroy the slot. All listeners get
         * the event which it returns.
         *
         * @param {string} name Name of the event.
         * @param {Function} createEvent Returns the event.
         */
        const fireIfNotDestroyed = (name, createEvent) => {
            if (!rewardedSlots.has(slot)) {
                return;
            }
            const event = createEvent();
            if (rewardedSlots.has(slot)) {
                callListeners(name, () => event);
            }
        };
        let isVisible = false;
        const readyEvent = {
            slot,
            makeRewardedVisible: () => {
                // as GPT, a second call returns `false`
                if (isVisible || !rewardedSlots.has(slot)) {
                    return false;
                }
                isVisible = true;
                setTimeout(() => {
                    fireIfNotDestroyed('rewardedSlotGranted', () => ({ slot, payload: getRewardPayload() }));
                    fireIfNotDestroyed('rewardedSlotVideoCompleted', () => ({ slot }));
                    fireIfNotDestroyed('rewardedSlotClosed', () => ({ slot }));
                }, getRewardDelay());
                return true;
            },
        };
        const fireReady = () => {
            setTimeout(() => {
                fireIfNotDestroyed('rewardedSlotReady', () => readyEvent);
            }, 0);
        };
        // the listeners of pages show the offer of the ad in their elements, e.g. Google's rewarded sample,
        // so while the document is parsed, e.g. a flow started at document start, it waits for the elements
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', fireReady, { once: true });
        } else {
            fireReady();
        }
    };

    /**
     * Defines an out-of-page slot as GPT does, for the arguments which a page can tell apart:
     * - an element id gives a slot of that element, which `display()` finds by the id;
     * - no element id (omitted, `null` or `''`) gives a slot with the element id which GPT generates,
     *   `gpt_unit_<adUnitPath>_<n>`, `n` being the number of slots defined for the path before;
     * - `REWARDED` of `googletag.enums.OutOfPageFormat` gives a rewarded slot with such an element id,
     *   whose element is not created, see `startRewardedFlow()`;
     * - another format of `googletag.enums.OutOfPageFormat`, or any other number, gives `null`,
     *   as GPT does on a page which does not support the format; so does any other value;
     * - an element which already has a slot, or an empty or non-string ad unit path, give `null`.
     *
     * @param {string} adUnitPath Ad unit path of the slot.
     * @param {string|number|null} [divOrFormat] Element id of the slot, or a format of `OutOfPageFormat`.
     * @returns {object|null} The slot, or `null` if no slot is defined.
     */
    const defineOutOfPageSlot = (adUnitPath, divOrFormat) => {
        if (typeof adUnitPath !== 'string' || adUnitPath === '') {
            return null;
        }
        const isRewarded = divOrFormat === REWARDED;
        let divId = divOrFormat;
        if (divOrFormat === undefined || divOrFormat === null || divOrFormat === '' || isRewarded) {
            divId = `gpt_unit_${adUnitPath}_${slotsPerPath.get(adUnitPath) || 0}`;
        } else if (typeof divOrFormat !== 'string') {
            return null;
        }
        if (slotsById.has(divId)) {
            return null;
        }
        const slot = defineSlot(adUnitPath, 0, divId);
        if (isRewarded) {
            rewardedSlots.set(slot, 'defined');
        }
        return slot;
    };

    let initialLoadDisabled = false;

    const pubAdsService = {
        addEventListener,
        removeEventListener,
        clear: noopFunc,
        clearCategoryExclusions: noopThis,
        clearTagForChildDirectedTreatment: noopThis,
        clearTargeting(k) {
            if (k === undefined) {
                gTargeting.clear();
            } else {
                gTargeting.delete(k);
            }
        },
        collapseEmptyDivs: noopFunc,
        defineOutOfPagePassback() { return new PassbackSlot(); },
        definePassback() { return new PassbackSlot(); },
        disableInitialLoad() {
            initialLoadDisabled = true;
        },
        display: noopFunc,
        enableAsyncRendering: noopFunc,
        enableLazyLoad: noopFunc,
        enableSingleRequest: noopFunc,
        enableSyncRendering: noopFunc,
        enableVideoAds: noopFunc,
        get: noopNull,
        getAttributeKeys: noopArray,
        getTargeting: noopArray,
        getTargetingKeys: noopArray,
        getSlots: noopArray,
        isInitialLoadDisabled: () => initialLoadDisabled,
        refresh(slotsToRefresh) {
            // starts the rewarded slots whose display has waited for it, all or the given ones
            rewardedSlots.forEach((state, slot) => {
                if (state === 'held' && (!Array.isArray(slotsToRefresh) || slotsToRefresh.includes(slot))) {
                    startRewardedFlow(slot);
                }
            });
        },
        set: noopThis,
        setCategoryExclusion: noopThis,
        setCentering: noopFunc,
        setCookieOptions: noopThis,
        setForceSafeFrame: noopThis,
        setLocation: noopThis,
        setPrivacySettings: noopThis,
        setPublisherProvidedId: noopThis,
        setRequestNonPersonalizedAds: noopThis,
        setSafeFrameConfig: noopThis,
        setTagForChildDirectedTreatment: noopThis,
        setTargeting: noopThis,
        setVideoContent: noopThis,
        updateCorrelator: noopFunc,
    };

    const config = {};

    /**
     * Creates an enum of GPT. GPT's enums have the shape of TypeScript numeric enums, which map
     * the names to their values and the values back to the names, e.g. `OutOfPageFormat[4] === 'REWARDED'`.
     *
     * @param {object} names Names of the enum mapped to their values.
     * @returns {object} The enum.
     */
    const createEnum = (names) => {
        const result = {};
        const keys = Object.keys(names);
        for (let i = 0; i < keys.length; i += 1) {
            const key = keys[i];
            result[key] = names[key];
            result[names[key]] = key;
        }
        return result;
    };

    const { googletag = {} } = window;
    const { cmd = [] } = googletag;

    // The command queue which the mock creates keeps its `googletag` in a non-enumerable property,
    // so that another run of the mock on the page, e.g. the redirect resource after the scriptlet,
    // which shares nothing else with it, keeps it with the listeners and slots of the page.
    // The page can find the property, e.g. by `Object.getOwnPropertyNames()`.
    const OWNER_KEY = 'googletagOwner';
    // the value of the data property is read, so a getter of the page is not taken for the record
    const ownerRecord = cmd ? Object.getOwnPropertyDescriptor(cmd, OWNER_KEY) : undefined;
    if (ownerRecord && ownerRecord.value === googletag) {
        hit(source);
        return;
    }

    // Not documented, but set by GPT and checked by pages, see https://github.com/AdguardTeam/Scriptlets/issues/591
    // eslint-disable-next-line no-underscore-dangle
    googletag._loaded_ = true;
    googletag.apiReady = true;
    googletag.cmd = [];
    Object.defineProperty(googletag.cmd, OWNER_KEY, { value: googletag });
    googletag.cmd.push = (a) => {
        try {
            a();
            // eslint-disable-next-line no-empty
        } catch (ex) { }
        return 1;
    };
    googletag.companionAds = () => companionAdsService;
    googletag.content = () => contentService;
    googletag.defineOutOfPageSlot = defineOutOfPageSlot;
    googletag.defineSlot = defineSlot;
    googletag.destroySlots = function (slotsToDestroy) {
        if (!Array.isArray(slotsToDestroy)) {
            slotsById.clear();
            rewardedSlots.clear();
            return;
        }
        // slots are found by identity, so no method of the values of the page is called
        slotsById.forEach((slot, id) => {
            if (slotsToDestroy.includes(slot)) {
                slotsById.delete(id);
                rewardedSlots.delete(slot);
            }
        });
    };
    googletag.disablePublisherConsole = noopFunc;
    googletag.display = function (arg) {
        // a real element is displayed by its own id, without calling its methods, also one created in another
        // frame, which is the element of its id in the page; anything else with `getSlotElementId()` is a slot
        const isElement = arg instanceof Element
            || (arg?.nodeType === 1 && document.getElementById(arg.id) === arg);
        const isSlot = !isElement && !!arg?.getSlotElementId;
        let id;
        if (isSlot) {
            id = arg.getSlotElementId();
        } else if (arg?.nodeType) {
            id = arg.id;
        } else {
            id = String(arg);
        }
        const slot = slotsById.get(id);
        // a slot is displayed only while it is defined, not another slot which has taken its element id since
        if (isSlot && slot !== arg) {
            return;
        }
        if (rewardedSlots.has(slot)) {
            // a rewarded slot has no element, and its flow is started once
            if (rewardedSlots.get(slot) === 'defined') {
                if (initialLoadDisabled) {
                    rewardedSlots.set(slot, 'held');
                } else {
                    startRewardedFlow(slot);
                }
            }
            return;
        }
        displaySlot(slot);
    };
    googletag.enableServices = noopFunc;
    // The enums of GPT m202612070101 (the same in 202612040101), in its order
    googletag.enums = {
        OutOfPageFormat: createEnum({
            REWARDED: 4,
            TOP_ANCHOR: 2,
            BOTTOM_ANCHOR: 3,
            INTERSTITIAL: 5,
            GAME_MANUAL_INTERSTITIAL: 7,
            LEFT_SIDE_RAIL: 8,
            RIGHT_SIDE_RAIL: 9,
            AD_INTENTS: 6,
            CONTENT_OVERLAY: 10,
            MANAGED_REWARDED: 13,
        }),
        TrafficSource: createEnum({
            PURCHASED: 1,
            ORGANIC: 2,
        }),
        TagForAgeTreatment: createEnum({
            UNSPECIFIED: 0,
            CHILD: 1,
            TEEN: 2,
        }),
    };
    googletag.getConfig = function (keys) {
        const configKeys = Array.isArray(keys) ? keys : [keys];
        const googleTagServicesConfig = {};
        for (let i = 0; i < configKeys.length; i += 1) {
            const key = configKeys[i];
            if (key === 'disableInitialLoad') {
                googleTagServicesConfig[key] = initialLoadDisabled;
            } else if (key === 'targeting') {
                googleTagServicesConfig[key] = gTargeting;
            } else {
                googleTagServicesConfig[key] = config[key];
            }
        }
        return Object.freeze(googleTagServicesConfig);
    };
    googletag.getVersion = noopStr;
    googletag.pubads = () => pubAdsService;
    googletag.pubadsReady = true;
    googletag.setAdIframeTitle = noopFunc;
    googletag.setConfig = function (obj) {
        try {
            const entries = Object.entries(obj);
            for (let i = 0; i < entries.length; i += 1) {
                const entry = entries[i];
                const key = entry[0];
                const value = entry[1];
                if (key === 'disableInitialLoad') {
                    initialLoadDisabled = !!value;
                } else if (key === 'targeting') {
                    updateTargeting(gTargeting, value);
                } else {
                    config[key] = value;
                }
            }
        } catch (ex) {
            // do nothing
        }
    };
    googletag.sizeMapping = () => new SizeMappingBuilder();

    window.googletag = googletag;
    while (cmd.length !== 0) {
        googletag.cmd.push(cmd.shift());
    }

    hit(source);
}

export const GoogleTagServicesGptNames = [
    'googletagservices-gpt',
    'ubo-googletagservices_gpt.js',
    'googletagservices_gpt.js',
];

// eslint-disable-next-line prefer-destructuring
GoogleTagServicesGpt.primaryName = GoogleTagServicesGptNames[0];

GoogleTagServicesGpt.injections = [
    hit,
    noopFunc,
    noopThis,
    noopNull,
    noopArray,
    noopStr,
    runProtected,
];
