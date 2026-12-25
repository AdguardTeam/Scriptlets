import { SKIP_REASON_SEPARATOR } from './skip-reason';

/**
 * Whether the browser supports fetch, Proxy and Response.
 */
export const IS_FETCH_PROXY_RESPONSE_SUPPORTED = typeof fetch !== 'undefined'
    && typeof Proxy !== 'undefined'
    && typeof Response !== 'undefined';

/**
 * Skip reason for browsers without fetch, Proxy or Response.
 */
export const FETCH_PROXY_RESPONSE_SKIP_REASON = 'fetch, Proxy or Response is not supported';

/**
 * Whether the browser supports Proxy.
 */
export const IS_PROXY_SUPPORTED = typeof Proxy !== 'undefined';

/**
 * Skip reason for browsers without Proxy.
 */
export const PROXY_SKIP_REASON = 'Proxy is not supported';

/**
 * Whether Element.prototype.attachShadow is a function.
 */
export const IS_ATTACH_SHADOW_SUPPORTED = typeof Element !== 'undefined'
    && typeof Element.prototype.attachShadow === 'function';

/**
 * Skip reason for browsers without Element.prototype.attachShadow.
 */
export const ATTACH_SHADOW_SKIP_REASON = 'Element.prototype.attachShadow is not supported';

/**
 * Skip reason for scriptlet tests which are disabled in Safari. The scriptlets
 * themselves still run in Safari.
 */
export const SAFARI_STORAGE_SKIP_REASON = 'The tests are disabled in Safari';

export const clearGlobalProps = (...props) => {
    props.forEach((prop) => {
        try {
            delete window[prop];
        } catch (e) {
            try {
                // Safari does not allow to delete property
                window[prop] = null;
            } catch (e) {
                // some tests can not set property of window which has only a getter.
                // e.g. 'popAdsProp' and 'popns' for set-popads-dummy scriptlet
            }
        }
    });
};

/**
 * Returns random number from range inclusively min and max
 *
 * @param {number} min minimum range limit
 * @param {number} max maximum range limit
 * @returns {number}
 */
export const getRandomNumber = (min, max) => {
    min = Math.ceil(min);
    max = Math.floor(max);
    return Math.floor(Math.random() * (max - min + 1)) + min;
};

// eslint-disable-next-line no-eval
export const evalWrapper = eval;

/**
 * Saves the methods of `Storage.prototype`, in which scriptlets replace methods of storages,
 * i.e. `localStorage` and `sessionStorage`.
 *
 * @returns {Function} function which restores the methods and clears both storages
 */
export const saveStorageMethods = () => {
    const methodNames = ['getItem', 'setItem', 'removeItem', 'clear', 'key'];
    const nativeMethods = methodNames.map((methodName) => Storage.prototype[methodName]);

    return () => {
        methodNames.forEach((methodName, i) => {
            Storage.prototype[methodName] = nativeMethods[i];
        });
        localStorage.clear();
        sessionStorage.clear();
    };
};

/**
 * Makes stack traces of errors created in Chrome look like the ones of Firefox and Safari,
 * i.e. without the error message line, so the first line is the frame which has created the error,
 * e.g. `objectWrapper@https://example.org/script.js:1:2`.
 *
 * It uses `Error.prepareStackTrace()` of V8, i.e. Chrome and Node.js, while in Firefox it changes nothing,
 * so the stack traces have their native format there.
 *
 * @returns {Function} function which restores the format of stack traces
 */
export const useFirefoxStackTraceFormat = () => {
    const nativePrepareStackTrace = Error.prepareStackTrace;
    Error.prepareStackTrace = (error, callSites) => callSites
        .map((callSite) => {
            const location = `${callSite.getFileName()}:${callSite.getLineNumber()}:${callSite.getColumnNumber()}`;
            return `${callSite.getFunctionName() || ''}@${location}`;
        })
        .join('\n');

    return () => {
        Error.prepareStackTrace = nativePrepareStackTrace;
    };
};

/**
 * Makes reading the stack trace of errors throw, as the page may do it,
 * e.g. by `Error.prepareStackTrace()` in Chrome, or by a getter of `Error.prototype.stack` in Firefox.
 *
 * @returns {Function} function which makes the stack trace readable again
 */
export const useUnreadableStackTrace = () => {
    const nativePrepareStackTrace = Error.prepareStackTrace;
    const nativeStackDescriptor = Object.getOwnPropertyDescriptor(Error.prototype, 'stack');
    const throwError = () => {
        throw new Error('Stack trace cannot be read');
    };
    Error.prepareStackTrace = throwError;
    // eslint-disable-next-line no-extend-native
    Object.defineProperty(Error.prototype, 'stack', { configurable: true, get: throwError });

    return () => {
        Error.prepareStackTrace = nativePrepareStackTrace;
        if (nativeStackDescriptor) {
            // eslint-disable-next-line no-extend-native
            Object.defineProperty(Error.prototype, 'stack', nativeStackDescriptor);
        } else {
            delete Error.prototype.stack;
        }
    };
};

/**
 * Replaces `Error` with a constructor which throws, as the page may do it,
 * so an error to read the stack trace of cannot be even created.
 *
 * @param {*} [thrownValue] value which the constructor throws instead of a `TypeError`, e.g. a primitive,
 * which has no message, so getting its message by creating another error throws as well
 * @returns {Function} function which restores `Error`
 */
export const useThrowingErrorConstructor = (thrownValue) => {
    const NativeError = window.Error;
    window.Error = function ThrowingError() {
        throw thrownValue === undefined ? new TypeError('Error cannot be created') : thrownValue;
    };

    return () => {
        window.Error = NativeError;
    };
};

/**
 * Runs given function and returns the number of errors created by it synchronously by `new Error()`,
 * e.g. to check whether the stack trace is read only when it is needed.
 *
 * @param {Function} fn function to run
 * @returns {number} number of created errors
 */
export const countCreatedErrors = (fn) => {
    const NativeError = window.Error;
    let count = 0;
    window.Error = new Proxy(NativeError, {
        construct: (target, args, newTarget) => {
            count += 1;
            return Reflect.construct(target, args, newTarget);
        },
    });
    try {
        fn();
    } finally {
        window.Error = NativeError;
    }
    return count;
};

/**
 * Fetches and parses the redirects YAML file, returning an instance of Redirects.
 * @typedef {import('./path/to/redirects').Redirects} Redirects
 * @returns {Promise<Redirects>} A promise that resolves to an instance of Redirects.
 */
export const getRedirectsInstance = async () => {
    const yamlResponse = await fetch('./scriptlets/redirects.yml');
    const yamlString = await yamlResponse.text();
    return new window.Redirects(yamlString);
};

/**
 * Runs scriptlet with given args
 *
 * @param {string} name scriptlet name
 * @param {Array|undefined} args array of scriptlet args
 * @param {boolean} [verbose=true]
 */
export const runScriptlet = (name, args, verbose = true) => {
    const params = {
        name,
        args,
        verbose,
    };
    const resultString = window.scriptlets.invoke(params);

    // Create a trustedTypes policy for eval,
    // it's required for a test with CSP "require-trusted-types-for" for "trusted-replace-node-text" scriptlet
    if (window.trustedTypes) {
        const policy = window.trustedTypes.createPolicy('myEscapePolicy', {
            createScript: (string) => string,
        });
        const sanitizedString = policy.createScript(resultString);
        evalWrapper(sanitizedString);
    } else {
        evalWrapper(resultString);
    }
};

/**
 * Runs redirect
 *
 * @param {string} name redirect name
 * @param {boolean} [verbose=true]
 */
export const runRedirect = (name, verbose = true) => {
    const params = {
        name,
        verbose,
    };
    const resultString = window.scriptlets.redirects.getCode(params);
    evalWrapper(resultString);
};

/**
 * Clear cookie by name
 *
 * @param {string} cName
 */
export const clearCookie = (cName) => {
    // Without "path=/;" cookie is not to be re-set with no value
    document.cookie = `${cName}=; path=/; max-age=0`;
};

/**
 * Removes the cookies of the Visitor API of Adobe which the tests of the Adobe resources may leave, i.e.
 * `AMCV_<orgId>`, which the mocks set, `AMCVS_<orgId>`, and `adobeujs-optin`, the stored decision of its
 * opt-in service, e.g. if a test fails before its own cleanup.
 */
export const removeAdobeCookies = () => {
    document.cookie.split(';').map((cookie) => cookie.split('=')[0].trim())
        .filter((cookieName) => {
            return cookieName.startsWith('AMCV_') || cookieName.startsWith('AMCVS_') || cookieName === 'adobeujs-optin';
        })
        .forEach((cookieName) => {
            document.cookie = `${cookieName}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
        });
};

export const isSafariBrowser = () => navigator.vendor === 'Apple Computer, Inc.';

export const PANEL_ID = 'panel';
export const CLICKABLE_NAME = 'clickable';
export const SELECTORS_DELIMITER = ',';

/**
 * Generates a CSS selector string based on the order of clicked elements.
 *
 * @param {number[]} clickOrder - An array of numbers representing the order in which elements were clicked.
 * @returns {string} A string of CSS selectors corresponding to the click order.
 */
export const createSelectorsString = (clickOrder) => {
    const selectors = clickOrder.map((elemNum) => `#${PANEL_ID} > #${CLICKABLE_NAME}${elemNum}`);
    return selectors.join(SELECTORS_DELIMITER);
};

/**
 * Creates a clickable checkbox element with a unique ID and an onClick assertion.
 *
 * @param {number} elementNum - The number for this element.
 * @param {string} [text=''] - Optional text content for the checkbox.
 * @returns {HTMLInputElement} The created checkbox element.
 */
export const createClickable = (elementNum, text = '') => {
    const clickableId = `${CLICKABLE_NAME}${elementNum}`;
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = clickableId;
    checkbox.textContent = text;
    checkbox.onclick = (e) => {
        e.currentTarget.setAttribute('clicked', true);
        window.clickOrder.push(elementNum);
    };
    return checkbox;
};
/**
 * Creates a panel div element with the specified ID and appends it to the body.
 *
 * @returns {HTMLDivElement} The created panel element.
 */
export const createPanel = () => {
    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    document.body.appendChild(panel);
    return panel;
};

/**
 * Removes the panel element from the document.
 */
export const removePanel = () => document.getElementById('panel').remove();

/**
 * Wraps `Object.defineProperty()`, so that the property which stores spoofed clicks of `trusted-click-element`
 * on `EventTarget.prototype` is defined as configurable, and tests can delete it to install the hook again.
 * Outside of tests, it is not configurable, so the page cannot replace it.
 *
 * @returns {() => void} Function which restores the native `Object.defineProperty()`.
 */
export const allowSpoofedClicksReset = () => {
    const SPOOFED_CLICKS_KEY = Symbol.for('adg-spoof-click-isTrusted');
    const nativeDefineProperty = Object.defineProperty;
    Object.defineProperty = function defineProperty(target, key, descriptor) {
        const isSpoofedClicks = target === EventTarget.prototype && key === SPOOFED_CLICKS_KEY;
        return nativeDefineProperty(target, key, isSpoofedClicks ? { ...descriptor, configurable: true } : descriptor);
    };
    return () => {
        Object.defineProperty = nativeDefineProperty;
    };
};

/**
 * Time to let attribute scriptlets apply initial values and let their throttled DOM observers settle.
 */
export const ATTR_SETTLE_DELAY_MS = 100;

/**
 * Idle window during which no attribute mutations are expected once attribute scriptlets have settled.
 */
export const ATTR_IDLE_WINDOW_MS = 300;

/**
 * Records the mutation observers, intervals, timeouts, and event listeners of `window` and `document` which are
 * created while a test runs, e.g. by a redirect resource which keeps watching the page as the mocked library does,
 * without an API to stop it, and returns a function which stops them, i.e. removes the listeners as well,
 * and restores the native functions, e.g. in `afterEach`, so that they do not run during the next tests
 * of the page, e.g. a `load` or `DOMContentLoaded` listener when a next test dispatches the event.
 * Timers which QUnit itself has saved before are not affected.
 *
 * @returns {Function} Function which stops the recorded observers, timers and listeners, once.
 * @throws {TypeError} If `addEventListener` of `window` or `document`, or another function, cannot be replaced,
 * after what has been replaced before is restored.
 */
export const trackPageWatchers = () => {
    const NativeMutationObserver = window.MutationObserver;
    const nativeSetInterval = window.setInterval;
    const nativeSetTimeout = window.setTimeout;
    const observers = [];
    const intervals = [];
    const timeouts = [];
    const listeners = [];
    // functions which restore what has been replaced, in the order of the replacements
    const restores = [];
    /**
     * Replaces `addEventListener` of `window` or `document` with a function which records the added listeners.
     *
     * @param {EventTarget} owner `window` or `document`
     */
    const trackListeners = (owner) => {
        // e.g. a spy of the test, which is restored as it is, otherwise the method of the prototype
        const descriptor = Object.getOwnPropertyDescriptor(owner, 'addEventListener');
        const previousAddEventListener = owner.addEventListener;
        const trackedAddEventListener = function addEventListener(...args) {
            // the target on which it is called, e.g. `document` by the method of `window`
            const target = this === undefined || this === null ? window : this;
            // the arguments as they are passed, also their number, e.g. the fourth one of Firefox, or a missing
            // listener, which throws; only the name and the options are converted once, as by the browser,
            // and the values are passed to it, so the listener is removed with the name and the `capture`
            // which it has been added with, also if they are changed later, or return another value on the next read
            const nativeArgs = args.slice();
            if (nativeArgs.length > 0) {
                // a template literal, which throws for a symbol, as the browser
                nativeArgs[0] = `${nativeArgs[0]}`;
            }
            const options = nativeArgs[2];
            let capture = !!options;
            // objects, also functions, are options dictionaries, as for the browser
            if (options !== null && (typeof options === 'object' || typeof options === 'function')) {
                capture = !!options.capture;
                nativeArgs[2] = {
                    capture,
                    once: options.once,
                    passive: options.passive,
                    signal: options.signal,
                };
            }
            const result = previousAddEventListener.apply(this, nativeArgs);
            // only if it has been added, as an invalid listener throws, e.g. caught by the code which adds it
            listeners.push({
                target,
                type: nativeArgs[0],
                listener: nativeArgs[1],
                capture,
            });
            return result;
        };
        // defined, so that also an own property which is not writable, e.g. of a spy, is replaced
        Object.defineProperty(owner, 'addEventListener', {
            configurable: true,
            enumerable: descriptor ? descriptor.enumerable : false,
            writable: true,
            value: trackedAddEventListener,
        });
        restores.push(() => {
            if (descriptor) {
                Object.defineProperty(owner, 'addEventListener', descriptor);
            } else {
                delete owner.addEventListener;
            }
        });
    };
    try {
        trackListeners(window);
        trackListeners(document);
        window.MutationObserver = class extends NativeMutationObserver {
            constructor(callback) {
                super(callback);
                observers.push(this);
            }
        };
        restores.push(() => {
            window.MutationObserver = NativeMutationObserver;
        });
        window.setInterval = function setInterval(...args) {
            const id = nativeSetInterval.apply(window, args);
            intervals.push(id);
            return id;
        };
        restores.push(() => {
            window.setInterval = nativeSetInterval;
        });
        window.setTimeout = function setTimeout(...args) {
            const id = nativeSetTimeout.apply(window, args);
            timeouts.push(id);
            return id;
        };
        restores.push(() => {
            window.setTimeout = nativeSetTimeout;
        });
    } catch (e) {
        // e.g. a property which cannot be replaced, so that nothing which has been replaced before is kept
        restores.forEach((restore) => restore());
        throw e;
    }
    let isStopped = false;
    return () => {
        // once, as e.g. `afterEach` may call it again after the test, which has restored a spy itself
        if (isStopped) {
            return;
        }
        isStopped = true;
        restores.forEach((restore) => restore());
        observers.forEach((observer) => observer.disconnect());
        intervals.forEach((id) => clearInterval(id));
        timeouts.forEach((id) => clearTimeout(id));
        listeners.forEach(({
            target,
            type,
            listener,
            capture,
        }) => {
            try {
                EventTarget.prototype.removeEventListener.call(target, type, listener, capture);
            } catch (e) {
                // e.g. a target which is not an event target, so that the other listeners are removed
            }
        });
    };
};

/**
 * Sets `document.readyState` of the page to a state, e.g. `loading`, as at document start, when a scriptlet runs
 * before the page, and returns a function which restores it, once, e.g. in `finally`.
 *
 * @param {string} state State of the document, i.e. `loading`, `interactive` or `complete`.
 * @returns {Function} Function which restores the state of the document.
 */
export const stubReadyState = (state) => {
    const original = Object.getOwnPropertyDescriptor(document, 'readyState');
    Object.defineProperty(document, 'readyState', { configurable: true, get: () => state });
    let isRestored = false;
    return () => {
        if (isRestored) {
            return;
        }
        isRestored = true;
        if (original) {
            Object.defineProperty(document, 'readyState', original);
        } else {
            // the getter of the prototype
            delete document.readyState;
        }
    };
};

/**
 * Whether the browser can observe resource timing entries with `PerformanceObserver`.
 */
export const HAS_RESOURCE_OBSERVER = /* #__PURE__ */ (() => {
    if (typeof window === 'undefined' || typeof window.PerformanceObserver !== 'function') {
        return false;
    }
    const PerformanceObserverConstructor = window.PerformanceObserver;
    try {
        if (
            Array.isArray(PerformanceObserverConstructor.supportedEntryTypes)
            && !PerformanceObserverConstructor.supportedEntryTypes.includes('resource')
        ) {
            return false;
        }
        let observer;
        try {
            observer = new PerformanceObserverConstructor(() => {});
            observer.observe({ type: 'resource' });
            return true;
        } catch (e) {
            return false;
        } finally {
            if (observer) {
                observer.disconnect();
            }
        }
    } catch (e) {
        return false;
    }
})();

/**
 * Whether the browser can read resource timing entries with `performance.getEntriesByType()`.
 */
export const HAS_RESOURCE_TIMING = typeof performance !== 'undefined'
    && typeof performance.getEntriesByType === 'function';

/**
 * Returns the names of the attributes of an element, also if
 * `Element.prototype.getAttributeNames()` is not supported.
 *
 * @param {Element} el element
 * @returns {string[]} attribute names in their original order
 */
export const getAttributeNames = (el) => (
    typeof el.getAttributeNames === 'function'
        ? el.getAttributeNames()
        : Array.from(el.attributes).map((attribute) => attribute.name)
);

/**
 * Records what a resource which must not track the visitor does on the page while a test runs, until it is stopped:
 * requests, i.e. `fetch()`, `XMLHttpRequest`, `navigator.sendBeacon()` and `Image`, which are not sent, cookies
 * and storage items, which are not set, created elements, nodes added to or removed from the page outside
 * the QUnit report, changed lengths of the storages, and loaded resources.
 *
 * @returns {{
 *     record: (label: string) => Function,
 *     getRecords: () => string[],
 *     stop: Function,
 * }} `record()` returns a function which records its label, e.g. a callback which must not be called,
 * `getRecords()` returns all records, e.g. `cookie:<value>`, `added:DIV` or `resource:<url>`, and `stop()`
 * restores the page, once.
 * @throws {Error} If the page cannot be recorded, after what has been replaced before is restored.
 */
export const recordPageEffects = () => {
    const records = [];
    const resources = [];
    /**
     * Returns whether a resource timing entry has a numeric start time.
     *
     * @param {PerformanceEntry} entry Resource timing entry.
     * @returns {boolean} Whether the entry has a numeric start time.
     */
    const hasNumericStartTime = (entry) => (
        typeof entry.startTime === 'number' && Number.isFinite(entry.startTime)
    );
    /**
     * Returns the keys of the current resource timing buffer slice: name and start time
     * for entries with a numeric start time, or name and position in the slice otherwise.
     *
     * @returns {Array<{ name: string, key: string }>} Entries of the slice with keys.
     */
    const getResourceTimingSnapshot = () => {
        return performance.getEntriesByType('resource').map((entry, index) => ({
            name: entry.name,
            key: hasNumericStartTime(entry)
                ? JSON.stringify([entry.name, entry.startTime])
                : JSON.stringify([entry.name, null, index]),
        }));
    };
    let previousResourceTimingKeys = !HAS_RESOURCE_OBSERVER && HAS_RESOURCE_TIMING
        ? getResourceTimingSnapshot().map(({ key }) => key)
        : [];
    const record = (label) => () => {
        records.push(label);
    };
    const storageLengths = [localStorage.length, sessionStorage.length];
    // functions which restore what has been replaced, in the order of the replacements
    const restores = [];
    /**
     * Replaces a property of an object, and saves its own descriptor, e.g. of a spy of the test, to restore it,
     * or deletes it if it is inherited.
     *
     * @param {object} owner Object, e.g. `navigator`.
     * @param {string} property Name of the property, e.g. `sendBeacon`.
     * @param {PropertyDescriptor} descriptor Descriptor of the replacement.
     */
    const replace = (owner, property, descriptor) => {
        const original = Object.getOwnPropertyDescriptor(owner, property);
        Object.defineProperty(owner, property, { configurable: true, ...descriptor });
        restores.push(() => {
            if (original) {
                Object.defineProperty(owner, property, original);
            } else {
                delete owner[property];
            }
        });
    };
    /**
     * Records the nodes added to or removed from the page, except the ones of the QUnit report.
     *
     * @param {MutationRecord[]} mutations Mutation records.
     */
    const recordNodes = (mutations) => {
        const qunit = document.getElementById('qunit');
        mutations.forEach((mutation) => {
            if (qunit && qunit.contains(mutation.target)) {
                return;
            }
            mutation.addedNodes.forEach((node) => records.push(`added:${node.nodeName}`));
            mutation.removedNodes.forEach((node) => records.push(`removed:${node.nodeName}`));
        });
    };
    /**
     * Records the loaded resources, which are observed, as the page may clear the buffer of the resource timing.
     *
     * @param {PerformanceEntry[]} entries Entries of the resource timing.
     */
    const recordResources = (entries) => {
        entries.forEach((entry) => resources.push(`resource:${entry.name}`));
    };
    /**
     * Records entries of the current resource timing buffer slice which are missing from the
     * previous slice multiset, so repeated reads do not duplicate entries while new loads are recorded.
     */
    const recordResourceTimingEntries = () => {
        if (!HAS_RESOURCE_TIMING) {
            return;
        }
        const snapshot = getResourceTimingSnapshot();
        // a shorter buffer was cleared or truncated, so all its entries are new
        const previousKeys = snapshot.length < previousResourceTimingKeys.length
            ? []
            : previousResourceTimingKeys;
        const previousCounts = new Map();
        previousKeys.forEach((key) => {
            previousCounts.set(key, (previousCounts.get(key) || 0) + 1);
        });
        const currentCounts = new Map();
        snapshot.forEach(({ name, key }) => {
            const occurrence = (currentCounts.get(key) || 0) + 1;
            currentCounts.set(key, occurrence);
            if (occurrence > (previousCounts.get(key) || 0)) {
                resources.push(`resource:${name}`);
            }
        });
        previousResourceTimingKeys = snapshot.map(({ key }) => key);
    };
    let observer;
    let resourceObserver;
    try {
        const nativeCreateElement = document.createElement;
        replace(window, 'fetch', { writable: true, value: record('fetch') });
        replace(XMLHttpRequest.prototype, 'open', { writable: true, value: record('XMLHttpRequest') });
        replace(navigator, 'sendBeacon', { writable: true, value: record('sendBeacon') });
        // a function, as a constructor
        replace(window, 'Image', {
            writable: true,
            value: function Image() {
                records.push('Image');
            },
        });
        replace(Storage.prototype, 'setItem', { writable: true, value: record('setItem') });
        replace(document, 'createElement', {
            writable: true,
            value: function createElement(...args) {
                records.push(`createElement:${args[0]}`);
                return nativeCreateElement.apply(document, args);
            },
        });
        replace(document, 'cookie', {
            get: () => '',
            set: (value) => {
                records.push(`cookie:${value}`);
            },
        });
        if (!HAS_RESOURCE_OBSERVER && HAS_RESOURCE_TIMING
            && typeof performance.clearResourceTimings === 'function') {
            const nativeClearResourceTimings = performance.clearResourceTimings;
            replace(performance, 'clearResourceTimings', {
                writable: true,
                value: function clearResourceTimings(...args) {
                    recordResourceTimingEntries();
                    previousResourceTimingKeys = [];
                    return nativeClearResourceTimings.apply(this, args);
                },
            });
        }
        observer = new MutationObserver(recordNodes);
        // the document, so that a replaced root element is recorded as well
        observer.observe(document, { childList: true, subtree: true });
        if (HAS_RESOURCE_OBSERVER) {
            resourceObserver = new window.PerformanceObserver((list) => recordResources(list.getEntries()));
            resourceObserver.observe({ type: 'resource' });
        }
    } catch (e) {
        if (observer) {
            observer.disconnect();
        }
        if (resourceObserver) {
            resourceObserver.disconnect();
        }
        restores.forEach((restore) => restore());
        throw e;
    }
    let isStopped = false;
    return {
        record,
        getRecords: () => {
            recordNodes(observer.takeRecords());
            if (resourceObserver) {
                recordResources(resourceObserver.takeRecords());
            } else {
                recordResourceTimingEntries();
            }
            const result = records.concat(resources);
            if (localStorage.length !== storageLengths[0] || sessionStorage.length !== storageLengths[1]) {
                result.push('storage length');
            }
            return result;
        },
        stop: () => {
            if (isStopped) {
                return;
            }
            isStopped = true;
            observer.disconnect();
            if (resourceObserver) {
                resourceObserver.disconnect();
            }
            restores.forEach((restore) => restore());
        },
    };
};

/**
 * Returns a promise which resolves after given delay.
 *
 * @param {number} ms delay in milliseconds
 * @returns {Promise<void>}
 */
export const sleep = (ms) => new Promise((resolve) => {
    setTimeout(resolve, ms);
});

/**
 * Makes an unrelated DOM mutation which wakes up DOM observers of scriptlet rules
 * and waits until they handle it.
 *
 * @param {number} [delay=ATTR_SETTLE_DELAY_MS] time to wait for observers in milliseconds
 * @returns {Promise<void>}
 */
export const makeUnrelatedDomChange = async (delay = ATTR_SETTLE_DELAY_MS) => {
    const unrelatedElem = document.createElement('div');
    document.body.appendChild(unrelatedElem);
    unrelatedElem.remove();

    await sleep(delay);
};

/**
 * Replaces `console.log` to collect logged messages.
 *
 * @returns {{logs: string[], restore: Function}} collected messages and function which restores `console.log`
 */
const interceptConsoleLog = () => {
    const logs = [];
    // eslint-disable-next-line no-console
    const nativeConsoleLog = console.log;
    // eslint-disable-next-line no-console
    console.log = (...args) => {
        logs.push(args.join(' '));
    };
    const restore = () => {
        // eslint-disable-next-line no-console
        console.log = nativeConsoleLog;
    };
    return { logs, restore };
};

/**
 * Runs given function and returns messages logged by it synchronously.
 * Observers of rules from previous tests are still active, but they log asynchronously,
 * so their messages are not collected.
 *
 * @param {Function} fn function to run
 * @returns {string[]} logged messages
 */
export const getSyncLogs = (fn) => {
    const { logs, restore } = interceptConsoleLog();
    try {
        fn();
    } finally {
        restore();
    }
    return logs;
};

/**
 * Runs given async function and returns messages logged until it is finished,
 * including messages of observers of rules from previous tests, which are still active.
 *
 * @param {Function} fn async function to run
 * @returns {Promise<string[]>} logged messages
 */
export const getLogs = async (fn) => {
    const { logs, restore } = interceptConsoleLog();
    try {
        await fn();
    } finally {
        restore();
    }
    return logs;
};

/**
 * Runs scriptlet rule, makes an unrelated DOM mutation which wakes up the rule observer, if any,
 * and counts how many times given message has been logged.
 *
 * @param {string} name scriptlet name
 * @param {string[]} args scriptlet args
 * @param {string} message message to count, should be unique for the rule
 * @returns {Promise<number>} number of logged messages
 */
export const countLogsAfterDomChange = async (name, args, message) => {
    const logs = await getLogs(async () => {
        runScriptlet(name, args);
        await makeUnrelatedDomChange();
    });
    return logs.filter((log) => log === message).length;
};

/**
 * Counts attribute mutations on given elements.
 *
 * Each element is observed directly, so mutations are counted even if the element is detached
 * or inside a shadow root. Elements are deduplicated, because calling `observe()` again for
 * an already observed node replaces its options instead of merging them.
 *
 * @param {Element[]} elems elements to observe, duplicates are allowed
 * @param {string[]} attrs attribute names to observe
 * @returns {object} counter with `count`, `reset()` and `disconnect()`
 */
export const createAttrMutationCounter = (elems, attrs) => {
    let count = 0;
    const observer = new MutationObserver((mutations) => {
        count += mutations.length;
    });
    new Set(elems).forEach((elem) => observer.observe(elem, { attributes: true, attributeFilter: attrs }));
    // records which are queued but not yet delivered to the callback
    const flush = () => {
        count += observer.takeRecords().length;
    };
    return {
        get count() {
            flush();
            return count;
        },
        reset() {
            flush();
            count = 0;
        },
        disconnect() {
            observer.disconnect();
        },
    };
};

/**
 * Runs scriptlet rules which change attributes, lets them settle and then counts attribute mutations and hits
 * while the page is idle, except for one unrelated DOM mutation which wakes up the rules' observers.
 * Non-zero counts mean that the rules keep re-applying themselves, e.g. due to a mutation loop.
 * `window.__debug` set by the test is still called and restored when the function is finished.
 *
 * @param {string} name scriptlet name
 * @param {Array<{elem: Element, attr: string, args: string[]}>} rules rules to run,
 * `elem` and `attr` are the element and the attribute changed by the rule, `args` are the scriptlet args
 * @param {boolean} [verbose=true] whether logging (hit) is enabled
 * @returns {Promise<{initialMutations: number, mutations: number, hits: number}>} `initialMutations` is
 * the number of mutations made while the rules were applied, non-zero value proves that the counter observes
 * the right elements and attributes; `mutations` and `hits` are counts collected during the idle window,
 * `hits` includes only hits of given rules
 */
export const runRulesAndCountIdleChanges = async (name, rules, verbose = true) => {
    const rulesArgs = new Set(rules.map(({ args }) => JSON.stringify(args)));
    let hits = 0;
    // eslint-disable-next-line no-underscore-dangle
    const testDebug = window.__debug;
    // eslint-disable-next-line no-underscore-dangle
    window.__debug = (source) => {
        // observers of rules from previous tests are still active, so their hits are not counted
        if (rulesArgs.has(JSON.stringify(source.args))) {
            hits += 1;
        }
        // so that e.g. `window.hit` set by the test's handler is still updated
        if (typeof testDebug === 'function') {
            testDebug(source);
        }
    };

    const counter = createAttrMutationCounter(
        rules.map((rule) => rule.elem),
        rules.map((rule) => rule.attr),
    );

    try {
        rules.forEach(({ args }) => {
            runScriptlet(name, args, verbose);
        });

        await sleep(ATTR_SETTLE_DELAY_MS);
        const initialMutations = counter.count;
        counter.reset();
        hits = 0;

        await makeUnrelatedDomChange(ATTR_IDLE_WINDOW_MS);
        const mutations = counter.count;

        return { initialMutations, mutations, hits };
    } finally {
        counter.disconnect();
        // eslint-disable-next-line no-underscore-dangle
        window.__debug = testDebug;
    }
};

/**
 * Runs scriptlet rules which change attributes and checks that after they are applied the page stays idle,
 * i.e. attributes are not re-set and hit is not called on unrelated DOM mutations,
 * see `runRulesAndCountIdleChanges` for details.
 *
 * @param {object} assert QUnit assert
 * @param {string} name scriptlet name
 * @param {Array<{elem: Element, attr: string, args: string[]}>} rules rules to run,
 * see `runRulesAndCountIdleChanges`
 * @param {Function} checkApplied function which checks the result of the rules, called after they are applied
 * @param {boolean} [verbose=true] whether logging (hit) is enabled
 */
export const checkRulesSettle = async (assert, name, rules, checkApplied, verbose = true) => {
    const { initialMutations, mutations, hits } = await runRulesAndCountIdleChanges(name, rules, verbose);

    checkApplied();
    assert.ok(initialMutations > 0, 'initial attribute changes are counted');
    assert.strictEqual(mutations, 0, 'no attribute mutations while page is idle');
    if (verbose) {
        assert.strictEqual(hits, 0, 'hit is not called while page is idle');
    }
};

/**
 * Converts attribute scriptlet rules to rules for `runRulesAndCountIdleChanges`,
 * each rule matches its element by id.
 *
 * @param {Array<{elem: Element, attr: string, value: string}>} rules attribute rules
 * @returns {Array<{elem: Element, attr: string, args: string[]}>} rules with scriptlet args
 */
const toAttrScriptletRules = (rules) => rules.map(({ elem, attr, value }) => ({
    elem,
    attr,
    args: [`#${elem.id}`, attr, value],
}));

/**
 * Runs attribute scriptlet rules and counts attribute mutations and hits while the page is idle,
 * see `runRulesAndCountIdleChanges` for details.
 *
 * @param {string} name scriptlet name
 * @param {Array<{elem: Element, attr: string, value: string}>} rules rules to run,
 * each rule matches its element by id
 * @param {boolean} [verbose=true] whether logging (hit) is enabled
 * @returns {Promise<{initialMutations: number, mutations: number, hits: number}>} counts,
 * see `runRulesAndCountIdleChanges`
 */
export const runAttrRulesAndCountIdleChanges = (name, rules, verbose = true) => runRulesAndCountIdleChanges(
    name,
    toAttrScriptletRules(rules),
    verbose,
);

/**
 * Runs two non-conflicting attribute scriptlet rules and checks that after they are applied
 * the page stays idle, i.e. there is no mutation loop and no repeated hits.
 *
 * @param {object} assert QUnit assert
 * @param {string} name scriptlet name
 * @param {object} options options
 * @param {Element} options.firstElem element matched by the first rule
 * @param {Element} options.secondElem element matched by the second rule, may be the same as `firstElem`
 * @param {string} [options.secondValue='1'] value argument of the second rule
 * @param {string} [options.secondExpected] expected attribute value set by the second rule,
 * defaults to `secondValue`
 * @param {boolean} [options.verbose=true] whether logging (hit) is enabled
 */
export const checkTwoAttrRulesSettle = async (assert, name, {
    firstElem,
    secondElem,
    secondValue = '1',
    secondExpected = secondValue,
    verbose = true,
}) => {
    const first = { elem: firstElem, attr: 'data-ag-test-a', value: '1' };
    const second = { elem: secondElem, attr: 'data-ag-test-b', value: secondValue };

    await checkRulesSettle(assert, name, toAttrScriptletRules([first, second]), () => {
        assert.strictEqual(firstElem.getAttribute(first.attr), first.value, `${first.attr} is set`);
        assert.strictEqual(secondElem.getAttribute(second.attr), secondExpected, `${second.attr} is set`);
    }, verbose);
};

/**
 * Message of the error thrown by the page for an element in {@link checkErrorForOneElement}.
 */
const PAGE_ERROR_MESSAGE = 'ag-test-page-error';

/**
 * Checks that an error for one element matched by a scriptlet rule, e.g. caused by the page,
 * does not stop processing of other elements, including ones added later, does not prevent hit
 * for processed elements, is logged only once and is not thrown to the page.
 * The failing element is on the page when the rule is applied, so it is also checked that the error
 * on the initial run does not prevent the rule observer from being started.
 * Should be called once per scriptlet test page, since the rule observer is still active after the check.
 *
 * @param {object} assert QUnit assert
 * @param {string} name scriptlet name
 * @param {object} options options
 * @param {string[]} options.args scriptlet args
 * @param {Function} options.createElem creates an element matched by the rule, adds it to the page and returns it
 * @param {Function} options.makeFailing makes processing of the given element throw, e.g. by overriding
 * its method or property with the function passed as the second argument, which throws the page error
 * @param {Function} options.isProcessed checks whether the given element has been processed by the rule,
 * should not throw for the failing element
 * @param {string} [options.errorLogPrefix] start of the message which logs the error,
 * defaults to `<name>: Failed to`
 */
export const checkErrorForOneElement = async (assert, name, {
    args,
    createElem,
    makeFailing,
    isProcessed,
    errorLogPrefix = `${name}: Failed to`,
}) => {
    const elems = [];
    const addElem = () => {
        const elem = createElem();
        elems.push(elem);
        return elem;
    };
    const throwPageError = () => {
        throw new Error(PAGE_ERROR_MESSAGE);
    };

    // failing element is in the middle, so the rule should process one element before the error and one after it
    const before = addElem();
    const failing = addElem();
    const after = addElem();
    makeFailing(failing, throwPageError);

    let hits = 0;
    // eslint-disable-next-line no-underscore-dangle
    const testDebug = window.__debug;
    // eslint-disable-next-line no-underscore-dangle
    window.__debug = (source) => {
        // observers of rules from previous tests are still active, so their hits are not counted
        if (JSON.stringify(source.args) === JSON.stringify(args)) {
            hits += 1;
        }
        if (typeof testDebug === 'function') {
            testDebug(source);
        }
    };

    // uncaught error would be taken by QUnit as a global failure, so it is counted instead
    let uncaughtErrors = 0;
    const qunitOnError = window.onerror;
    window.onerror = (message, ...rest) => {
        if (String(message).includes(PAGE_ERROR_MESSAGE)) {
            uncaughtErrors += 1;
            return true;
        }
        return qunitOnError.call(window, message, ...rest);
    };

    try {
        let initialHits;
        let added;
        const logs = await getLogs(async () => {
            runScriptlet(name, args);
            await makeUnrelatedDomChange();
            initialHits = hits;
            added = addElem();
            await makeUnrelatedDomChange();
        });

        // elements are checked before they are removed, since the rule may remove them
        assert.ok(isProcessed(before), 'element before the failing one is processed');
        assert.ok(isProcessed(after), 'element after the failing one is processed');
        assert.ok(isProcessed(added), 'element added later is processed by the DOM observer');
        assert.notOk(isProcessed(failing), 'failing element is not processed');
        assert.strictEqual(initialHits, 1, 'hit is called once for elements processed on the initial run');
        assert.strictEqual(hits, 2, 'hit is called for element added later');
        const errorLogs = logs.filter((log) => log.startsWith(errorLogPrefix));
        assert.strictEqual(errorLogs.length, 1, 'error is logged only once');
        assert.strictEqual(uncaughtErrors, 0, 'error is not thrown to the page');
    } finally {
        // eslint-disable-next-line no-underscore-dangle
        window.__debug = testDebug;
        window.onerror = qunitOnError;
        // native method is used, since the page may override it for the failing element
        elems.forEach((elem) => Element.prototype.remove.call(elem));
    }
};

/**
 * Checks {@link checkErrorForOneElement} for an attribute scriptlet rule, which sets the attribute.
 *
 * @param {object} assert QUnit assert
 * @param {string} name scriptlet name
 */
export const checkAttrErrorForOneElement = (assert, name) => {
    const className = `ag-test-attr-error-${name}`;
    const attr = 'data-ag-test-error';
    const value = '1';

    return checkErrorForOneElement(assert, name, {
        args: [`.${className}`, attr, value],
        createElem: () => {
            const elem = document.createElement('div');
            elem.classList.add(className);
            document.body.appendChild(elem);
            return elem;
        },
        // e.g. the page overrides the method for the element
        makeFailing: (elem, throwPageError) => {
            Object.defineProperty(elem, 'setAttribute', { value: throwPageError, configurable: true });
        },
        isProcessed: (elem) => elem.getAttribute(attr) === value,
        errorLogPrefix: `${name}: Failed to set [${attr}="${value}"]`,
    });
};

/**
 * Registers a skipped QUnit test and stores its skip reason by the full test
 * name, which is the module path and test name joined with `SKIP_REASON_SEPARATOR`.
 *
 * @param {string} modulePath module path
 * @param {string} testName test name
 * @param {string|null} [reason] skip reason
 * @throws {Error} when the same full test name has already been skipped
 */
export const skipTest = (modulePath, testName, reason) => {
    // eslint-disable-next-line no-underscore-dangle
    if (!window.__skipReasons) {
        // eslint-disable-next-line no-underscore-dangle
        window.__skipReasons = {};
    }
    const key = `${modulePath}${SKIP_REASON_SEPARATOR}${testName}`;
    // eslint-disable-next-line no-underscore-dangle
    if (Object.prototype.hasOwnProperty.call(window.__skipReasons, key)) {
        throw new Error(`Duplicate skipped test "${key}"`);
    }
    window.QUnit.skip(testName);
    // eslint-disable-next-line no-underscore-dangle
    window.__skipReasons[key] = reason ?? null;
};

/**
 * Registers a regular QUnit test when the condition is true, or a skipped test
 * with the given reason otherwise.
 *
 * @param {boolean} condition whether the test can run
 * @param {string} modulePath module path
 * @param {string} testName test name
 * @param {string|null} reason skip reason
 * @param {Function} callback test callback
 */
export const testIf = (condition, modulePath, testName, reason, callback) => {
    if (condition) {
        window.QUnit.test(testName, callback);
    } else {
        skipTest(modulePath, testName, reason);
    }
};
