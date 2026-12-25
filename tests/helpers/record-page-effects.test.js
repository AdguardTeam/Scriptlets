/**
 * @file Tests of `recordPageEffects()` of the test helpers, which are run by QUnit in a browser,
 * as in the tests of the redirect resources which use it.
 */

import {
    recordPageEffects,
    HAS_RESOURCE_OBSERVER,
    HAS_RESOURCE_TIMING,
    testIf,
} from '../helpers';

const { test, module } = QUnit;
const name = 'recordPageEffects test helper';

// a URL of the test server, so that nothing is sent to another site if a request is not intercepted
const LOCAL_URL = './record-page-effects-probe';

module(name);

test('Records requests, cookies, storage items and elements, and restores the page', (assert) => {
    const nativeFetch = window.fetch;
    const nativeImage = window.Image;
    const nativeCreateElement = document.createElement;
    const storageKey = 'record-page-effects-test';
    const existing = nativeCreateElement.call(document, 'p');
    let recorder;
    let element;
    try {
        document.body.appendChild(existing);
        recorder = recordPageEffects();
        window.fetch(LOCAL_URL);
        new XMLHttpRequest().open('GET', LOCAL_URL);
        navigator.sendBeacon(LOCAL_URL);
        // eslint-disable-next-line no-new
        new window.Image();
        localStorage.setItem(storageKey, '1');
        // not by the method, which is replaced
        localStorage[storageKey] = '1';
        document.cookie = 'name=value';
        element = document.createElement('div');
        document.body.appendChild(element);
        // a node of the page, which is removed
        existing.remove();
        recorder.record('callback')();
        assert.deepEqual(recorder.getRecords(), [
            'fetch',
            'XMLHttpRequest',
            'sendBeacon',
            'Image',
            'setItem',
            'cookie:name=value',
            'createElement:div',
            'callback',
            'added:DIV',
            'removed:P',
            'storage length',
        ], 'all of them are recorded');
    } finally {
        if (recorder) {
            recorder.stop();
        }
        if (element) {
            element.remove();
        }
        existing.remove();
        localStorage.removeItem(storageKey);
    }
    assert.deepEqual(
        [window.fetch, window.Image, document.createElement, 'sendBeacon' in Navigator.prototype],
        [nativeFetch, nativeImage, nativeCreateElement, true],
        'the native functions are restored',
    );
    assert.false(Object.prototype.hasOwnProperty.call(document, 'cookie'), 'the cookie property is restored');
    assert.false(Object.prototype.hasOwnProperty.call(navigator, 'sendBeacon'), 'sendBeacon is restored');
});

const testTitle = 'Records a loaded resource, also after the buffer of the resource timing is cleared';
const callback = async (assert) => {
    const NativeImage = window.Image;
    const recorder = recordPageEffects();
    try {
        // e.g. by the page
        performance.clearResourceTimings();
        const url = new URL(`./styles.css?record-page-effects=${Date.now()}`, window.location.href).href;
        // A native Image produces a resource timing entry also where fetch() does not.
        const image = new NativeImage();
        await new Promise((resolve) => {
            image.onload = resolve;
            image.onerror = resolve;
            image.src = url;
        });
        let records = recorder.getRecords();
        // the entry of the resource timing may be added after the load event
        for (let i = 0; i < 50 && records.length === 0; i += 1) {
            await new Promise((resolve) => {
                setTimeout(resolve, 10);
            });
            records = recorder.getRecords();
        }
        assert.deepEqual(records, [`resource:${url}`], 'the resource is recorded');
    } finally {
        recorder.stop();
    }
};
testIf(
    HAS_RESOURCE_OBSERVER || HAS_RESOURCE_TIMING,
    name,
    testTitle,
    'PerformanceObserver and performance.getEntriesByType are not supported',
    callback,
);

test('Restores own properties of the test, e.g. spies, and deletes only the ones which it has added', (assert) => {
    let spyCalls = 0;
    const spy = () => {
        spyCalls += 1;
        return true;
    };
    navigator.sendBeacon = spy;
    let recorder;
    try {
        recorder = recordPageEffects();
        navigator.sendBeacon(LOCAL_URL);
        recorder.stop();
        navigator.sendBeacon(LOCAL_URL);
        assert.deepEqual(
            [navigator.sendBeacon === spy, spyCalls],
            [true, 1],
            'the spy is restored, and is not called while the recorder records',
        );
        assert.false(Object.prototype.hasOwnProperty.call(document, 'cookie'), 'an inherited property is deleted');
    } finally {
        // stopped before the spy is removed, also if the test fails before, as it would restore the spy afterwards
        if (recorder) {
            recorder.stop();
        }
        delete navigator.sendBeacon;
    }
    // once, as e.g. a `finally` may call it again, which would restore the spy
    recorder.stop();
    assert.false(Object.prototype.hasOwnProperty.call(navigator, 'sendBeacon'), 'stopped once');
});

test('Restores what it has replaced if it cannot record the page', (assert) => {
    const nativeFetch = window.fetch;
    const nativeImage = window.Image;
    const NativeMutationObserver = window.MutationObserver;
    window.MutationObserver = function MutationObserver() {
        throw new Error('observer of the test');
    };
    let recorder;
    try {
        // assigned, so that it is stopped if it does not throw
        assert.throws(() => {
            recorder = recordPageEffects();
        }, /observer of the test/, 'throws');
    } finally {
        if (recorder) {
            recorder.stop();
        }
        window.MutationObserver = NativeMutationObserver;
    }
    assert.deepEqual(
        [
            window.fetch === nativeFetch,
            window.Image === nativeImage,
            Object.prototype.hasOwnProperty.call(document, 'cookie'),
            Object.prototype.hasOwnProperty.call(navigator, 'sendBeacon'),
        ],
        [true, true, false, false],
        'the replaced functions are restored',
    );
});
