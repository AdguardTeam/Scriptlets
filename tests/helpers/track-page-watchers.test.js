/**
 * @file Tests of `trackPageWatchers()` of the test helpers, which are run by QUnit in a browser, as in the tests
 * which use it, as the global object of Vitest is not the window of jsdom.
 */

import { trackPageWatchers, testIf } from '../helpers';

const { test, module } = QUnit;
const name = 'trackPageWatchers test helper';

const TYPE = 'track-page-watchers-test';

const throwsOnInvalidListener = (() => {
    const probeType = 'track-page-watchers-probe';
    try {
        document.addEventListener(probeType, 'not a listener');
        return false;
    } catch (e) {
        return e instanceof TypeError;
    } finally {
        try {
            document.removeEventListener(probeType, 'not a listener');
        } catch (e) {
            // the invalid listener was not registered, so there is nothing to remove
        }
    }
})();

const throwsOnNonWritableWrite = (() => {
    const property = '__trackPageWatchersReadonlyProbe';
    let throws = false;
    try {
        const descriptor = Object.getOwnPropertyDescriptor(window, property);
        try {
            Object.defineProperty(window, property, {
                configurable: true,
                writable: false,
                value: 0,
            });
            try {
                (function assignReadonlyProperty() {
                    window[property] = 1;
                }());
            } catch (e) {
                throws = e instanceof TypeError;
            }
        } finally {
            if (descriptor) {
                Object.defineProperty(window, property, descriptor);
            } else {
                delete window[property];
            }
        }
    } catch (e) {
        throws = false;
    }
    return throws;
})();

let stop = () => {};

const afterEach = () => {
    stop();
    stop = () => {};
};

module(name, { afterEach });

/**
 * Creates a listener which counts its calls.
 *
 * @returns {{ listener: Function, calls: number }} listener and the number of its calls
 */
const createListener = () => {
    const counter = {
        calls: 0,
        listener: () => {
            counter.calls += 1;
        },
    };
    return counter;
};

test('Removes the listeners added to window and document, and keeps the ones added before', (assert) => {
    const before = createListener();
    document.addEventListener(TYPE, before.listener);
    const onDocument = createListener();
    const onWindow = createListener();
    try {
        stop = trackPageWatchers();
        document.addEventListener(TYPE, onDocument.listener, { once: true });
        window.addEventListener(TYPE, onWindow.listener);
        stop();
        document.dispatchEvent(new Event(TYPE));
        window.dispatchEvent(new Event(TYPE));
    } finally {
        // added before the tracking, so it is not removed by it, also if the test fails
        document.removeEventListener(TYPE, before.listener);
    }
    assert.deepEqual([before.calls, onDocument.calls, onWindow.calls], [1, 0, 0], 'only the one added before');
});

testIf(
    throwsOnInvalidListener,
    name,
    'Records a listener only once it has been added, so that an invalid one does not stop the cleanup',
    'addEventListener does not throw TypeError for an invalid listener',
    (assert) => {
        stop = trackPageWatchers();
        // e.g. caught by the code which adds it, as `Kameleoon.API.Utils.addEventListener()`
        assert.throws(() => document.addEventListener(TYPE, 'not a listener'), TypeError, 'invalid listener');
        const valid = createListener();
        document.addEventListener(TYPE, valid.listener);
        stop();
        document.dispatchEvent(new Event(TYPE));
        assert.strictEqual(valid.calls, 0, 'the valid listener is removed');
    },
);

test('Removes a listener from the target and with the capture flag which it has been added with', (assert) => {
    stop = trackPageWatchers();
    // the method of window, called on document
    const borrowed = createListener();
    window.addEventListener.call(document, TYPE, borrowed.listener);
    // options which are changed after the listener is added
    const options = { capture: true };
    const captured = createListener();
    document.addEventListener(TYPE, captured.listener, options);
    options.capture = false;
    // a getter which returns another value on each read
    let reads = 0;
    const getterOptions = {
        get capture() {
            reads += 1;
            return reads === 1;
        },
    };
    const fromGetter = createListener();
    document.addEventListener(TYPE, fromGetter.listener, getterOptions);
    stop();
    document.dispatchEvent(new Event(TYPE));
    assert.deepEqual([borrowed.calls, captured.calls, fromGetter.calls], [0, 0, 0], 'all are removed');
    assert.strictEqual(reads, 1, 'the options are read once');
});

test('Passes the arguments as they are, with options and a name converted once', (assert) => {
    // a spy installed before, which gets the arguments which the helper passes
    const counts = [];
    let fourth;
    const spy = function addEventListener(...args) {
        counts.push(args.length);
        [, , , fourth] = args;
        return EventTarget.prototype.addEventListener.apply(this, args);
    };
    document.addEventListener = spy;
    try {
        stop = trackPageWatchers();
        const listener = createListener();
        document.addEventListener(TYPE, listener.listener);
        document.addEventListener(TYPE, listener.listener, false);
        // e.g. `wantsUntrusted` of Firefox, which other browsers ignore
        document.addEventListener(TYPE, listener.listener, false, false);
        assert.deepEqual([counts, fourth], [[2, 3, 4], false], 'the number of the arguments is kept');
        // as without the helper, a missing listener throws
        assert.throws(() => document.addEventListener(TYPE), TypeError, 'missing listener');

        // a function is an options dictionary, so without `capture` the listener is not one of the capture phase
        const phases = [];
        const functionOptions = () => {};
        document.addEventListener(`${TYPE}-phase`, (event) => phases.push(event.eventPhase), functionOptions);
        document.body.dispatchEvent(new Event(`${TYPE}-phase`, { bubbles: true }));
        assert.deepEqual(phases, [Event.BUBBLING_PHASE], 'function as options');

        // a name converted once, which another conversion would change
        let conversions = 0;
        const changingName = {
            toString: () => {
                conversions += 1;
                return conversions === 1 ? `${TYPE}-name` : `${TYPE}-other`;
            },
        };
        const named = createListener();
        document.addEventListener(changingName, named.listener);
        stop();
        document.dispatchEvent(new Event(TYPE));
        document.dispatchEvent(new Event(`${TYPE}-name`));
        assert.deepEqual([listener.calls, named.calls, conversions], [0, 0, 1], 'removed, the name converted once');
    } finally {
        // stopped before the spy is removed, also if the test fails before, as it would restore the spy afterwards
        stop();
        delete document.addEventListener;
    }
});

testIf(
    throwsOnNonWritableWrite,
    name,
    'Restores what it has replaced if it cannot replace a function',
    'Strict assignment to a non-writable property does not throw TypeError',
    (assert) => {
        const descriptor = Object.getOwnPropertyDescriptor(window, 'MutationObserver');
        // e.g. of a fixture, configurable but not writable
        Object.defineProperty(window, 'MutationObserver', { ...descriptor, writable: false });
        try {
            // assigned, so that `afterEach` stops it if it does not throw
            assert.throws(() => {
                stop = trackPageWatchers();
            }, TypeError, 'throws');
            assert.deepEqual(
                [
                    Object.prototype.hasOwnProperty.call(window, 'addEventListener'),
                    Object.prototype.hasOwnProperty.call(document, 'addEventListener'),
                ],
                [false, false],
                'the methods of window and document are restored',
            );
        } finally {
            Object.defineProperty(window, 'MutationObserver', descriptor);
        }
    },
);

test('Restores an own addEventListener, e.g. a spy of the test, or the method of the prototype', (assert) => {
    let spyCalls = 0;
    const spy = function addEventListener(...args) {
        spyCalls += 1;
        return EventTarget.prototype.addEventListener.apply(this, args);
    };
    // not writable, so that it is replaced by its descriptor
    Object.defineProperty(document, 'addEventListener', { configurable: true, writable: false, value: spy });
    try {
        stop = trackPageWatchers();
        const listener = createListener();
        document.addEventListener(TYPE, listener.listener);
        stop();
        document.dispatchEvent(new Event(TYPE));
        assert.deepEqual([spyCalls, listener.calls], [1, 0], 'added by the spy, and removed');
        assert.strictEqual(document.addEventListener, spy, 'the spy is restored');
        assert.false(Object.prototype.hasOwnProperty.call(window, 'addEventListener'), 'own method of window removed');
        assert.false(Object.getOwnPropertyDescriptor(document, 'addEventListener').writable, 'with its descriptor');
    } finally {
        // stopped before the spy is removed, also if the test fails before, as it would restore the spy afterwards
        stop();
        delete document.addEventListener;
    }
    // e.g. by `afterEach` after the test, which does not restore the spy again
    stop();
    assert.false(Object.prototype.hasOwnProperty.call(document, 'addEventListener'), 'stopped once');
});

test('Stops the observers and timers created while a test runs', async (assert) => {
    stop = trackPageWatchers();
    let calls = 0;
    const count = () => {
        calls += 1;
    };
    window.setTimeout(count, 0);
    window.setInterval(count, 0);
    new window.MutationObserver(count).observe(document.body, { childList: true });
    stop();
    document.body.appendChild(document.createElement('div')).remove();
    await new Promise((resolve) => {
        setTimeout(resolve, 20);
    });
    assert.strictEqual(calls, 0, 'none of them runs');
});
