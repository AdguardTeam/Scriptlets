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
 * - `privacy` and `consent` keep the mode set by `setMode()`, `optin` or `opt-in` by default,
 *   and allow all events, properties and storage keys,
 * - `avInsights.Media` creates media objects whose methods do nothing,
 * - the commands queued in `_paq`, or in the queue named by `queueVarName`,
 *   e.g. `['sendEvent', 'page.display', {}]`, are run, also the ones which they push, and the ones pushed later
 *   are run at once.
 *
 * If the SDK is already on the page, e.g. as the real one is loaded, nothing is changed. An object of the page,
 * e.g. `pa` defined by the page, is neither replaced nor used: as by the SDK, the commands of the queue
 * are run by the object of the resource, which is in `pianoAnalytics.pianoAnalytics`.
 * If the resource has already run, e.g. the scriptlet before the redirect resource, a queue which it has
 * already taken is not run again: the object which has taken it is used for the global of this run,
 * e.g. of another name in `data-config`, and the values which it already has are kept, so, unlike by the SDK,
 * the global of this run has the values of the earlier one, e.g. its `site`. Unlike the SDK, which runs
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
        // as the SDK, `null` for an unknown name
        pa.getConfiguration = (name: unknown) => {
            const value = typeof name === 'string' ? configuration[name] : undefined;
            return value === undefined ? null : value;
        };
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

        // `privacy` of the SDK, i.e. the privacy modes of AT Internet
        const privacy: AnyRecord = {
            currentMode: '',
            modes: {},
            include: createPrivacyRules(),
            exclude: createPrivacyRules(),
            init: noopFunc,
            createMode: noopFunc,
            setMode(mode: unknown) {
                if (typeof mode === 'string') {
                    privacy.currentMode = mode;
                }
            },
            getMode: () => privacy.currentMode || 'optin',
            getModeMetadata: noopObject,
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
        pa.privacy = privacy;

        // `consent` of the SDK, i.e. the consent modes of Piano
        let consentMode = '';
        pa.consent = {
            init: noopFunc,
            initMode: noopFunc,
            setMode(mode: unknown) {
                if (typeof mode === 'string') {
                    consentMode = mode;
                }
            },
            getMode: () => consentMode || 'opt-in',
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

    const taken = hasOwn(queue, QUEUE_RECORD_KEY) ? queue[QUEUE_RECORD_KEY].pa : null;
    if (taken) {
        // values which its object already has, e.g. set by a command of the queue, are kept,
        // so only new values of this run are set
        Object.keys(startConfiguration).forEach((name) => {
            if (taken.getConfiguration(name) === null) {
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
        Object.defineProperty(queue, QUEUE_RECORD_KEY, { value: { pa: instance } });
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
