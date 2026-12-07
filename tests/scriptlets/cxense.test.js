/* eslint-disable no-underscore-dangle */
import { clearGlobalProps, runScriptlet, sleep } from '../helpers';

const { test, module } = QUnit;
const name = 'cxense';

const WIDGET_WATCH_AFTER_LOAD_MS = 10000;
const nativeSetTimeout = window.setTimeout;
// functions which stop watching for widget elements, 10 seconds after the page is loaded
let stopWatching = [];

const beforeEach = () => {
    window.__debug = () => {
        window.hit = 'FIRED';
    };
    // the timers which stop watching are kept, so that a scriptlet does not show widgets in the next tests
    window.setTimeout = (callback, delay, ...args) => {
        if (delay === WIDGET_WATCH_AFTER_LOAD_MS) {
            stopWatching.push(callback);
            return 0;
        }
        return nativeSetTimeout(callback, delay, ...args);
    };
};

const afterEach = () => {
    // the resources run a last search when they stop, after the test has restored the real `fetch()`,
    // so that a widget pending when a test fails, e.g. as its element is in the page, is not requested
    const realFetch = window.fetch;
    window.fetch = () => Promise.reject(new Error('No request after the test'));
    try {
        stopWatching.forEach((stop) => stop());
    } finally {
        window.fetch = realFetch;
    }
    stopWatching = [];
    window.setTimeout = nativeSetTimeout;
    // callbacks of the JSONP requests of the tests
    Object.keys(window)
        .filter((key) => key.indexOf('cXJsonpCB') === 0)
        .forEach((key) => clearGlobalProps(key));
    clearGlobalProps('hit', '__debug', 'cX');
};

module(name, { beforeEach, afterEach });

test('Installs the API, which the page then uses', (assert) => {
    runScriptlet(name);
    assert.strictEqual(window.hit, 'FIRED', 'hit function fired');

    // as the documented snippet, after the scriptlet
    const calls = [];
    window.cX = window.cX || {};
    window.cX.callQueue = window.cX.callQueue || [];
    window.cX.callQueue.push(['setSiteId', '1234567890']);
    window.cX.callQueue.push(['invoke', () => calls.push('invoke')]);
    assert.strictEqual(window.cX.getSiteId(), '1234567890', 'pushed command is applied at once');
    assert.deepEqual(calls, [], 'invoke callback is not run');
    assert.strictEqual(window.cX.JSON.stringify({ q: 'a' }), '{"q":"a"}', 'cX.JSON');
});

test('Is not applied twice', (assert) => {
    runScriptlet(name);
    const first = window.cX;
    const { getSegments } = first;
    clearGlobalProps('hit');
    runScriptlet(name);
    assert.strictEqual(window.cX.getSegments, getSegments, 'second run keeps the first API');
    assert.strictEqual(window.hit, undefined, 'hit function not fired again');

    // the scriptlet for cx.cce.js after a real cx.js: only CCE is added
    clearGlobalProps('cX');
    const realGetUserId = () => 'real';
    window.cX = { getUserId: realGetUserId };
    runScriptlet(name);
    assert.strictEqual(window.cX.getUserId, realGetUserId, 'real cx.js is kept');
    assert.strictEqual(typeof window.cX.CCE.run, 'function', 'CCE is added');
    assert.strictEqual(window.hit, 'FIRED', 'hit function fired for the added CCE');
});

test('Shows a widget of an element named after it', async (assert) => {
    const WIDGET = '778bbff92ceb25d61d6157ffad062a3240da6995';
    const target = document.createElement('div');
    target.id = `cx_${WIDGET}`;
    document.body.appendChild(target);
    const urls = [];
    const nativeFetch = window.fetch;
    window.fetch = (url) => {
        urls.push(String(url));
        return Promise.resolve(new Response(JSON.stringify({
            items: [
                { id: 'a', title: 'Article', url: `${window.location.origin}/articles/1` },
                { slot: '1', title: 'Sponsored', url: `${window.location.origin}/articles/2` },
            ],
            template: '<!--% window.hit = "template"; %-->',
        })));
    };
    try {
        runScriptlet(name);
        await sleep(120);
        assert.deepEqual(
            urls,
            [`https://api.cxense.com/public/widget/data?json=%7B%22widgetId%22%3A%22${WIDGET}%22%7D`],
            'widget is requested by its id only',
        );
        const links = target.firstElementChild.shadowRoot.querySelectorAll('a');
        assert.strictEqual(links.length, 1, 'recommended page is shown, sponsored one is not');
        assert.strictEqual(links[0].textContent, 'Article', 'title of the page');
        assert.strictEqual(window.hit, 'FIRED', 'hit function fired, and no code of the response is run');
    } finally {
        window.fetch = nativeFetch;
        target.remove();
    }
});

test('Logs a failed search request', async (assert) => {
    runScriptlet(name);
    const searchUrl = 'https://api.cxense.com/document/search?callback={{callback}}&json=%7B%7D';
    const nativeFetch = window.fetch;
    // eslint-disable-next-line no-console
    const nativeLog = console.log;
    const logs = [];
    // the message of the parser of this browser, which differs between browsers
    let parseMessage = '';
    try {
        JSON.parse('<html>');
    } catch (e) {
        parseMessage = e.message;
    }
    // eslint-disable-next-line no-console
    console.log = (...args) => logs.push(args.join(' '));
    try {
        // a network error, e.g. a blocked request, a response which is not JSON, and `fetch()` which throws
        window.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
        window.cX.jsonpRequest(searchUrl, () => {});
        window.fetch = () => Promise.resolve(new Response('<html>'));
        window.cX.jsonpRequest(searchUrl, () => {});
        window.fetch = () => {
            throw new Error('fetch of the page');
        };
        window.cX.jsonpRequest(searchUrl, () => {});
        await sleep(20);

        // `console.log()` of the page which throws does not change the failed request
        // eslint-disable-next-line no-console
        console.log = () => {
            throw new Error('log of the page');
        };
        assert.strictEqual(window.cX.jsonpRequest(searchUrl, () => {}), undefined, 'jsonpRequest() does not throw');
    } finally {
        window.fetch = nativeFetch;
        // eslint-disable-next-line no-console
        console.log = nativeLog;
    }
    const failures = logs.filter((log) => log.includes('Search request failed'));
    assert.strictEqual(failures.length, 3, 'each failure is logged');
    // the one of `fetch()` which throws is logged at once, the others when the request fails
    const isLogged = (message) => message !== '' && failures.some((log) => log.includes(message));
    assert.true(isLogged('Failed to fetch'), 'with the error of the request');
    assert.true(isLogged(parseMessage), 'with the error of the parser');
    assert.true(isLogged('fetch of the page'), 'with the error of fetch()');
});

test('Reads no error of a failed search request without verbose', async (assert) => {
    runScriptlet(name, [], false);
    const nativeFetch = window.fetch;
    let reads = 0;
    const error = {
        get message() {
            reads += 1;
            return 'error of the page';
        },
    };
    try {
        window.fetch = () => {
            throw error;
        };
        window.cX.jsonpRequest('https://api.cxense.com/document/search?callback={{callback}}&json=%7B%7D');
        window.fetch = () => Promise.reject(error);
        window.cX.jsonpRequest('https://api.cxense.com/document/search?callback={{callback}}&json=%7B%7D');
        await sleep(20);
    } finally {
        window.fetch = nativeFetch;
    }
    assert.strictEqual(reads, 0, 'the message of the error is not read');
});
