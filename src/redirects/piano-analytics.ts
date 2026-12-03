import {
    falseFunc,
    hit,
    noopFunc,
    noopObject,
    noopStr,
    runProtected,
    trueFunc,
} from '../helpers';
import { type Source } from '../scriptlets';

/**
 * @redirect piano-analytics
 *
 * @description
 * Mocks the JavaScript SDK of Piano Analytics (formerly AT Internet), e.g. `tag.aticdn.net/piano-analytics.js`.
 * It defines the `pa` global, and `pianoAnalytics`, the module of the SDK, whose `pianoAnalytics` is the same object
 * as `pa`. As by the SDK, the configuration of the page in `_pac` and in the `data-config` attribute
 * of the script is applied, so the names of the global and of the queue may be changed by `globalVarName`
 * and `queueVarName`.
 * See the SDK: https://developers.piano.io/analytics/data-collection/sdks/javascript/
 *
 * Should be used if a rule blocks the SDK and the page breaks without it, as page code usually calls it
 * without a check, e.g. `pa.setConfigurations()`, `pa.setProperties()` or `pa.sendEvent()`, so that the rest
 * of the page code is not run.
 *
 * Events are not sent, and properties, the user and the visitor id are not stored. As by the SDK:
 * - `getConfiguration()` returns the values set by `setConfiguration()` and `setConfigurations()`, which ignore
 *   empty values, i.e. `null`, `undefined` and an empty string, or `null` for an unknown name,
 * - `getVisitorId()` returns the id set by `setVisitorId()`, or `null`, and calls its callback with it,
 * - `getUser()` calls its callback with `null`, and `deleteUser()` calls its callback,
 * - `privacy` and `consent` keep the mode set by `setMode()`, which sets only a defined mode,
 *   and allow all events, properties and storage keys,
 * - `avInsights.Media` creates media objects whose methods do nothing,
 * - the commands queued in `_paq`, or in the queue named by `queueVarName`,
 *   e.g. `['sendEvent', 'page.display', {}]`, are run, also the ones which they push, and the ones pushed later
 *   are run at once.
 *
 * As by the SDK when it loads, the default modes are those of the configuration and of `window.pdl` of the page
 * when the resource runs, and a later `setConfiguration()` does not change them:
 * - with `pdl.requireConsent` or `consentDefaultMode`, the consent modes of Piano are used, so `privacy.getMode()`
 *   returns an empty string until the page sets a privacy mode, and the consent mode is the one of the product `PA`
 *   in `pdl.consent.defaultPreset` when `pdl.requireConsent` and a preset are set, `opt-in` if the mode of `PA`
 *   in that preset is not `opt-in`, `essential` or `opt-out`, and otherwise `consentDefaultMode`, or `opt-in`
 *   if it is not set,
 * - otherwise the privacy modes of AT Internet are used: the privacy mode is `privacyDefaultMode`, `optin`
 *   by default, or none if it is not a defined mode, and `privacy.init()` passes the last stored mode
 *   to `setMode()` if it is still defined, otherwise the configured default, while setting `no-consent`
 *   or `no-storage`, which the SDK does not store, clears the stored mode,
 * - `consent.setMode()` sets one of the modes `opt-in`, `essential`, `opt-out` and `custom` only while
 *   `pdl.requireConsent` of the page is set, or with `consentDefaultMode` without it, as the SDK sets it then,
 *   and clears the mode otherwise, so that `consent.getMode()` returns the default,
 * - `privacy.modes` has the modes of the SDK, i.e. `optin`, `optout`, `no-consent`, `no-storage` and `exempt`,
 *   and the ones created by `createMode()`, each with the values which `getModeMetadata()` returns in it.
 *
 * Unlike by the SDK, the mode which the SDK has stored on a previous page, e.g. in the `pa_privacy` cookie, is not
 * read, the stored mode, which is kept only in memory, never expires, as `storageLifetimePrivacy` is not used,
 * and the commands in `privacy` of `_pac` are not run, so a mode which they create cannot be the default.
 * `createMode()` does not copy the values which the page has added to `exempt`. `pdl.consent.products` is not read,
 * so `PA` always takes part in the consent.
 * Whether the consent modes are used, and the preset, are read from `pdl` only when the resource runs,
 * and `consent.initMode()` does nothing, so e.g. a preset set later is not used, while only `pdl.requireConsent`
 * is read again when a consent mode is set. `pdl` is not changed, so with `consentDefaultMode` and without
 * `pdl.requireConsent`, `consent.setMode()` sets the mode also if the page turns `pdl.requireConsent` off later.
 * `getModeMetadata()` returns an empty object without a mode, where the SDK throws.
 *
 * If the SDK is already on the page, e.g. as the real one is loaded, nothing is changed. An object of the page,
 * e.g. `pa` defined by the page, is neither replaced nor used: as by the SDK, the commands of the queue
 * are run by the object of the resource, which is in `pianoAnalytics.pianoAnalytics`.
 * If the resource has already run, e.g. the scriptlet before the redirect resource, a queue which it has
 * already taken is not run again: the object which has taken it is used for the global of this run,
 * e.g. of another name in `data-config`, and the values which it already has are kept, so, unlike by the SDK,
 * the global of this run has the values of the earlier one, e.g. its `site`, and its modes, so the default modes
 * of this run are not applied, also if it enables the consent modes. Unlike the SDK, which runs
 * the whole queue again, this run runs no command of it, and does not wrap again a `push()` of the page
 * which has replaced the one of the earlier run, so a command which the page adds to it without the `push()`
 * of the earlier run, e.g. by its own `push()` or at an index, is not run.
 * A queue of another name, or one which the page has replaced, gets its own object, as by the SDK.
 * To find the object of a queue, it is kept in the queue as a non-enumerable property, so the commands
 * of a queue which cannot have it, e.g. a frozen one, are run again by another run, as by the SDK.
 * No requests are sent, and no cookies or storage items are set.
 *
 * Related UBO redirect resource:
 * https://github.com/gorhill/uBlock/blob/master/src/web_accessible_resources/piano-analytics.js
 *
 * ### Examples
 *
 * ```adblock
 * ||tag.aticdn.net/piano-analytics.js$script,redirect=piano-analytics
 * ```
 *
 * @added unknown.
 */

type AnyRecord = Record<string, any>;

export function PianoAnalytics(source: Source) {
    const w = window as unknown as AnyRecord;
    const isObject = (value: unknown): value is AnyRecord => !!value && typeof value === 'object';
    const hasOwn = (obj: unknown, key: PropertyKey): boolean => Object.prototype.hasOwnProperty.call(obj, key);

    const configuration: AnyRecord = {
        globalVarName: 'pa',
        queueVarName: '_paq',
    };
    // the configuration of the page when the SDK is loaded, see `applyConfiguration()`
    const startConfiguration: AnyRecord = {};

    /**
     * Checks whether a configuration value is empty, i.e. `null`, `undefined` or an empty string.
     *
     * @param value Value of the page.
     * @returns `true` if it is empty.
     */
    const isEmpty = (value: unknown) => value === null || value === undefined || value === '';

    /**
     * Sets a value of the configuration, as `setConfiguration()` of the SDK: empty values,
     * i.e. `null`, `undefined` and an empty string, are ignored.
     *
     * @param name Name of the value.
     * @param value Value of the page.
     */
    const setConfigurationValue = (name: unknown, value: unknown) => {
        if (typeof name === 'string' && !isEmpty(value)) {
            configuration[name] = value;
        }
    };

    /**
     * Returns a value of the configuration, as `getConfiguration()` of the SDK: `null` for an unknown name,
     * and `optin` for `privacyDefaultMode` which is not set, as in the default configuration of the SDK.
     * The default is not set in the configuration, so that a later run can tell it from a value of the page.
     *
     * @param name Name of the value.
     * @returns Value.
     */
    const getConfigurationValue = (name: unknown) => {
        const value = typeof name === 'string' ? configuration[name] : undefined;
        if (value !== undefined) {
            return value;
        }
        return name === 'privacyDefaultMode' ? 'optin' : null;
    };

    /**
     * Applies a configuration of the page, except its privacy modes, as the SDK does.
     *
     * @param values Configuration of the page.
     */
    const applyConfiguration = (values: unknown) => {
        if (!isObject(values)) {
            return;
        }
        Object.keys(values).forEach((name) => {
            if (name === 'privacy') {
                return;
            }
            // read once, as it may be a getter of the page
            const value = values[name];
            if (!isEmpty(value)) {
                setConfigurationValue(name, value);
                startConfiguration[name] = value;
            }
        });
    };
    // as the SDK, the configuration of the page in the `data-config` attribute of the script, as JSON,
    // and in `_pac`, which may change the names of the global and of the queue
    try {
        const script = w.document.currentScript;
        if (script && script.dataset && typeof script.dataset.config === 'string') {
            applyConfiguration(JSON.parse(script.dataset.config));
        }
    } catch (e) {
        // invalid configuration of the page
    }
    // eslint-disable-next-line no-underscore-dangle
    applyConfiguration(w._pac);
    const globalName = typeof configuration.globalVarName === 'string' && configuration.globalVarName
        ? configuration.globalVarName
        : 'pa';
    const queueName = typeof configuration.queueVarName === 'string' && configuration.queueVarName
        ? configuration.queueVarName
        : '_paq';

    /**
     * Checks whether the value is the SDK, or the mock.
     *
     * @param value Value of the page.
     * @returns `true` if it is.
     */
    const isSdk = (value: unknown) => isObject(value) && typeof value.sendEvent === 'function';
    // the SDK, whose objects have its constructor, takes its global and its queue itself; its object
    // is in the module `pianoAnalytics`, also if the global is an object of the page
    const isRealSdk = (value: unknown) => isSdk(value) && typeof (value as AnyRecord).PA === 'function';
    if (isRealSdk(w[globalName]) || (isObject(w.pianoAnalytics) && isRealSdk(w.pianoAnalytics.pianoAnalytics))) {
        return;
    }

    /**
     * Creates the object of the mock, with the configuration of this run.
     *
     * @returns Object of the mock.
     */
    const createInstance = (): AnyRecord => {
        let visitorId: unknown = null;
        const returnArgument = (value: unknown) => value;

        const pa: AnyRecord = {};
        pa.setConfiguration = setConfigurationValue;
        pa.setConfigurations = (values: unknown) => {
            if (isObject(values)) {
                Object.keys(values).forEach((name) => {
                    setConfigurationValue(name, values[name]);
                });
            }
        };
        pa.getConfiguration = getConfigurationValue;
        pa.sendEvent = noopFunc;
        pa.sendEvents = noopFunc;
        pa.setProperty = noopFunc;
        pa.setProperties = noopFunc;
        pa.deleteProperty = noopFunc;
        pa.setContentProperty = noopFunc;
        pa.setContentProperties = noopFunc;
        pa.refresh = noopFunc;
        pa.setUser = noopFunc;
        pa.getUser = (callback: unknown) => runProtected(callback, [null]);
        pa.deleteUser = (callback: unknown) => runProtected(callback, []);
        pa.setVisitorId = (value: unknown) => {
            visitorId = value;
        };
        pa.getVisitorId = (callback?: unknown) => {
            runProtected(callback, [visitorId]);
            return callback === undefined ? visitorId : undefined;
        };

        /**
         * Returns an object with the methods of `include` or `exclude` of `privacy`, which do nothing.
         *
         * @returns Object.
         */
        const createPrivacyRules = () => ({
            properties: noopFunc,
            property: noopFunc,
            storageKeys: noopFunc,
            storageKey: noopFunc,
            events: noopFunc,
            event: noopFunc,
        });

        // As the SDK when it loads, `window.pdl` of the page, i.e. the Piano data layer, decides whether the consent
        // modes of Piano are used instead of the privacy modes of AT Internet, with `consentDefaultMode`
        // of the configuration, which only has `data-config` and `_pac` yet. The regime and the preset are read once,
        // here, each value once, as it may have getters of the page, while `pdl.requireConsent` is read again when
        // a consent mode is set. It is not changed, while the SDK writes it.
        let pdl: any;
        let requiresConsent = false;
        try {
            pdl = w.pdl;
            requiresConsent = !!pdl && !!pdl.requireConsent;
        } catch (e) {
            // a getter of the page which throws, i.e. no `pdl`
        }
        const consentDefaultMode = configuration.consentDefaultMode;
        const isLegacyPrivacy = !requiresConsent && !consentDefaultMode;
        // as the SDK, the default of the consent mode is captured once
        const consentDefault = consentDefaultMode || 'opt-in';
        // With `consentDefaultMode` and without `pdl.requireConsent`, the SDK sets `pdl.requireConsent` itself.
        // The mock does not write `pdl`, so the consent modes stay enabled then, also if the page turns
        // `pdl.requireConsent` off later, unlike by the SDK.
        const isConsentPinned = !requiresConsent && !!consentDefaultMode;
        // As the SDK, with `pdl.requireConsent`, the mode of the product `PA` in `pdl.consent.defaultPreset`
        // is the initial consent mode, `opt-in` if it is not one of the modes of a preset. Unlike by the SDK,
        // it is not read again, e.g. if the page replaces `pdl.consent`.
        let hasPreset = false;
        let presetMode: string | null = null;
        if (requiresConsent) {
            try {
                const consentOptions = pdl.consent;
                if (consentOptions) {
                    const preset = consentOptions.defaultPreset;
                    if (preset) {
                        // as the SDK, the name of the product in any case, and the last valid mode
                        Object.keys(preset).forEach((product) => {
                            if (product.toLowerCase() === 'pa') {
                                const mode = preset[product];
                                if (mode === 'opt-in' || mode === 'essential' || mode === 'opt-out') {
                                    presetMode = mode;
                                }
                            }
                        });
                        // only a preset which could be read, so the default is used otherwise
                        hasPreset = true;
                    }
                }
            } catch (e) {
                // a getter of the page which throws: the consent modes with the values read
            }
        }

        /**
         * Creates a privacy mode of the SDK, with only the values which it adds to the events.
         * Its events, properties and storage keys are not listed, as all of them are allowed.
         *
         * @param name Name of the mode.
         * @param consent Consent of the visitor in the mode.
         * @returns Privacy mode.
         */
        const createPrivacyMode = (name: string, consent: unknown) => ({
            name,
            properties: {
                include: {
                    visitor_privacy_consent: consent,
                    visitor_privacy_mode: name,
                },
            },
        });

        // `privacy` of the SDK, i.e. the privacy modes of AT Internet
        const privacy: AnyRecord = {
            currentMode: '',
            // the modes of the SDK, without its `*` template
            modes: {
                optin: createPrivacyMode('optin', true),
                optout: createPrivacyMode('optout', false),
                'no-consent': createPrivacyMode('no-consent', false),
                'no-storage': createPrivacyMode('no-storage', false),
                exempt: createPrivacyMode('exempt', false),
            },
        };

        // As the SDK, which keeps the mode in the `pa_privacy` cookie when the mode allows it, i.e. in all modes
        // except `no-consent` and `no-storage`, which delete it; `privacy.init()` applies it again.
        // The mock does not read the cookie, as it stores nothing, so the mode of the previous page is not kept.
        let storedPrivacyMode: string | null = null;

        /**
         * Checks whether a privacy mode is defined, as an own entry of `privacy.modes`,
         * so that e.g. `constructor` or the `*` template of the SDK is not a mode.
         *
         * @param mode Name of the mode.
         * @returns `true` if it is defined.
         */
        const isPrivacyMode = (mode: unknown): mode is string => {
            try {
                const modes = privacy.modes;
                return typeof mode === 'string' && hasOwn(modes, mode) && !!modes[mode];
            } catch (e) {
                // e.g. modes replaced by the page with `null`
                return false;
            }
        };

        /**
         * Sets the privacy mode, as `setMode()` of the SDK: a mode which is not defined is ignored.
         *
         * @param mode Name of the mode.
         */
        const setPrivacyMode = (mode: unknown) => {
            if (mode !== privacy.currentMode && isPrivacyMode(mode)) {
                privacy.currentMode = mode;
                if (mode === 'no-consent' || mode === 'no-storage') {
                    storedPrivacyMode = null;
                } else {
                    storedPrivacyMode = mode;
                }
            }
        };

        Object.assign(privacy, {
            include: createPrivacyRules(),
            exclude: createPrivacyRules(),
            // As the SDK, only with the privacy modes, the stored mode if it is defined, or the default mode
            // of the configuration then. Unlike by the SDK, `privacy` of `_pac` is not run.
            init: () => {
                if (isLegacyPrivacy) {
                    setPrivacyMode(isPrivacyMode(storedPrivacyMode)
                        ? storedPrivacyMode
                        : getConfigurationValue('privacyDefaultMode'));
                }
            },
            createMode: (name: unknown, consent: unknown) => {
                try {
                    // as the SDK, an existing mode is not replaced; unlike by it, the name must be a string
                    if (typeof name !== 'string' || privacy.modes[name]) {
                        return;
                    }
                    privacy.modes[name] = createPrivacyMode(name, consent);
                } catch (e) {
                    // e.g. modes replaced by the page with `null`
                }
            },
            setMode: (mode: unknown) => {
                setPrivacyMode(mode);
            },
            getMode: () => privacy.currentMode,
            // the values of the current mode which the SDK adds to the events; unlike by the SDK,
            // which throws without a mode, an empty object then
            getModeMetadata: () => {
                try {
                    const mode = privacy.currentMode;
                    const include = isPrivacyMode(mode) ? privacy.modes[mode].properties.include : null;
                    return isObject(include) ? include : {};
                } catch (e) {
                    // e.g. an entry replaced by the page
                    return {};
                }
            },
            isEventAllowed: trueFunc,
            isPropAllowed: trueFunc,
            isKeyAllowed: trueFunc,
            filterProps: returnArgument,
            filterEvents: returnArgument,
            filterKeys: noopFunc,
            setItem: (key: unknown, value: unknown, expiration: unknown, callback: unknown) => {
                runProtected(callback, []);
            },
        });
        pa.privacy = privacy;

        // as the SDK when it loads, the default privacy mode, only with the privacy modes, and no mode otherwise
        if (isLegacyPrivacy) {
            setPrivacyMode(getConfigurationValue('privacyDefaultMode'));
        }

        // As the SDK, the consent mode of the data layer of the page, which keeps it only while the consent modes
        // are enabled, i.e. while `pdl.requireConsent` is set, which is read when the mode is set.
        // The initial mode is the one of the preset, with the consent modes.
        let consentMode: string | null = hasPreset ? presetMode || 'opt-in' : null;

        /**
         * Checks whether the consent modes are enabled, as the data layer of the SDK does when the mode is set.
         *
         * @returns `true` if they are.
         */
        const isConsentEnabled = () => {
            if (isConsentPinned) {
                return true;
            }
            try {
                const currentPdl = w.pdl;
                return !!currentPdl && !!currentPdl.requireConsent;
            } catch (e) {
                // a getter of the page which throws, i.e. no `pdl`
                return false;
            }
        };

        // `consent` of the SDK, i.e. the consent modes of Piano
        pa.consent = {
            init: noopFunc,
            // unlike the SDK, which reads `pdl` again if it is called, only when the resource runs
            initMode: noopFunc,
            setMode: (mode: unknown) => {
                // as the data layer of the SDK, no mode is kept while the consent modes are disabled,
                // and only the modes of consent are set
                if (!isConsentEnabled()) {
                    consentMode = null;
                } else if (mode === 'opt-in' || mode === 'essential' || mode === 'opt-out' || mode === 'custom') {
                    consentMode = mode;
                }
            },
            getMode: () => consentMode || consentDefault,
            setPresets: noopFunc,
            setCustomModeMetadata: noopFunc,
            setAllPurposes: noopFunc,
            setByPurpose: noopFunc,
            getByPurpose: noopObject,
            getModeMetadata: noopObject,
            getConsentItems: noopObject,
            isPAConsentDisabled: falseFunc,
            isEventAllowed: trueFunc,
            isPropAllowed: trueFunc,
            isKeyAllowed: trueFunc,
            filterProps: returnArgument,
            filterEvents: returnArgument,
            filterKeys: noopFunc,
            setItem: (key: unknown, value: unknown, expiration: unknown, callback: unknown) => {
                runProtected(callback, []);
            },
        };

        /**
         * Media of AV Insights, whose methods do nothing; the getters return no values.
         */
        // eslint-disable-next-line func-names
        const Media = function () {} as unknown as { prototype: AnyRecord };
        const MEDIA_METHODS = [
            'set', 'setProps', 'del', 'delProps', 'track', 'heartbeat', 'bufferHeartbeat', 'rebufferHeartbeat',
            'play', 'bufferStart', 'playbackStart', 'playbackResumed', 'playbackPaused', 'playbackStopped',
            'playbackKill', 'seek', 'seekBackward', 'seekForward', 'seekStart', 'adClick', 'adSkip', 'error',
            'display', 'close', 'volume', 'subtitleOn', 'subtitleOff', 'fullscreenOn', 'fullscreenOff', 'quality',
            'speed', 'share', 'setPlaybackSpeed',
        ];
        MEDIA_METHODS.forEach((name) => {
            Media.prototype[name] = noopFunc;
        });
        Media.prototype.get = noopFunc;
        Media.prototype.getProps = noopObject;
        Media.prototype.getSessionID = noopStr;
        pa.avInsights = { Media };
        return pa;
    };

    /**
     * Runs a command of the queue, e.g. `['sendEvent', 'page.display', {}]`, or `['consent.setMode', 'essential']`,
     * as the SDK does.
     *
     * @param instance Object of the mock.
     * @param command Command of the page.
     */
    const runCommand = (instance: AnyRecord, command: unknown) => {
        if (!Array.isArray(command) || typeof command[0] !== 'string') {
            return;
        }
        const path = command[0].split('.');
        let owner: AnyRecord = instance;
        for (let i = 0; i < path.length - 1; i += 1) {
            if (!isObject(owner) || !hasOwn(owner, path[i])) {
                return;
            }
            owner = owner[path[i]];
        }
        const name = path[path.length - 1];
        if (isObject(owner) && hasOwn(owner, name) && typeof owner[name] === 'function') {
            try {
                // a spread call would need a Babel helper which is not in the built resources
                // eslint-disable-next-line prefer-spread
                owner[name].apply(owner, command.slice(1));
            } catch (e) {
                // ignore invalid arguments of the page
            }
        }
    };
    // The object of the mock which has taken a queue is kept in the queue, in a non-enumerable property,
    // so that another run of the mock, e.g. the redirect resource after the scriptlet, which shares nothing else
    // with it, neither runs the commands of the queue again nor takes a `push()` of the page for the one
    // of the mock, but uses the same object. As by the SDK, each queue has its own object.
    const QUEUE_RECORD_KEY = Symbol.for('adguard.piano-analytics.queue-owner');
    const pageQueue = w[queueName];
    const queue: any = Array.isArray(pageQueue) ? pageQueue : [];

    const record = hasOwn(queue, QUEUE_RECORD_KEY) ? queue[QUEUE_RECORD_KEY] : null;
    const taken = record ? record.pa : null;
    if (taken) {
        // values which its object already has, e.g. set by a command of the queue, are kept,
        // so only new values of this run are set, also a default privacy mode, which `getConfiguration()`
        // returns without a value; the modes of the object are kept, as by a later `setConfiguration()`
        const takenConfiguration = isObject(record.configuration) ? record.configuration : {};
        Object.keys(startConfiguration).forEach((name) => {
            if (takenConfiguration[name] === undefined) {
                taken.setConfiguration(name, startConfiguration[name]);
            }
        });
        // the global of this run, e.g. of another name in `data-config`
        if (!w[globalName]) {
            w[globalName] = taken;
            hit(source);
        }
        return;
    }

    const instance = createInstance();
    try {
        Object.defineProperty(queue, QUEUE_RECORD_KEY, { value: { pa: instance, configuration } });
    } catch (e) {
        // e.g. a frozen queue, whose commands are run anyway, but again by another run, as by the SDK
    }

    /**
     * Replaces `push()` of the queue with one which runs the pushed commands and then calls the replaced one,
     * e.g. the one of the page, as the SDK does. As by the SDK, a property of the page is assigned,
     * so it keeps its attributes, e.g. if it is not configurable. Nothing is changed if it cannot be replaced,
     * e.g. in a frozen queue.
     */
    const installPush = () => {
        const replaced = typeof queue.push === 'function' ? queue.push : Array.prototype.push;
        const handler = function push(...commands: unknown[]) {
            commands.forEach((command) => runCommand(instance, command));
            return replaced.apply(queue, commands);
        };
        if (hasOwn(queue, 'push')) {
            try {
                queue.push = handler;
            } catch (e) {
                // not writable
            }
        }
        if (queue.push !== handler) {
            try {
                Object.defineProperty(queue, 'push', { configurable: true, writable: true, value: handler });
            } catch (e) {
                // not configurable, or the queue is frozen
            }
        }
    };

    // as the SDK, each item is run, also the same command more than once, and the commands which the run
    // ones push are run as well; each item is read once, as it may be a getter of the page
    for (let i = 0; i < queue.length; i += 1) {
        try {
            runCommand(instance, queue[i]);
        } catch (e) {
            // e.g. a getter of the page which throws, so that the other items are run and `push()` is replaced,
            // as a later run does not take the queue again
        }
    }
    // as the SDK, `push()` is replaced only after the commands are run
    try {
        installPush();
    } catch (e) {
        // e.g. a getter of `push()` of the page which throws: the global is installed anyway
    }
    w[queueName] = queue;
    // as the SDK, its module has the object which is created last
    w.pianoAnalytics = { pianoAnalytics: instance };
    // as the SDK, the global is not replaced if the page has defined it, e.g. as its own object
    if (!w[globalName]) {
        w[globalName] = instance;
    }
    hit(source);
}

export const PianoAnalyticsNames = [
    'piano-analytics',
    'ubo-piano-analytics.js',
    'piano-analytics.js',
];

// eslint-disable-next-line prefer-destructuring
PianoAnalytics.primaryName = PianoAnalyticsNames[0];

PianoAnalytics.injections = [
    falseFunc,
    hit,
    noopFunc,
    noopObject,
    noopStr,
    runProtected,
    trueFunc,
];
