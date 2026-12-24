/* eslint-disable no-underscore-dangle, no-console */
import {
    runScriptlet,
    clearGlobalProps,
    skipTest,
    IS_FETCH_PROXY_RESPONSE_SUPPORTED,
    FETCH_PROXY_RESPONSE_SKIP_REASON,
} from '../helpers';

const { test, module } = QUnit;
const name = 'trusted-replace-fetch-response';

const FETCH_OBJECTS_PATH = './test-files';
const nativeFetch = fetch;
const nativeConsole = console.log;
const nativeResponseJson = Response.prototype.json;

const beforeEach = () => {
    window.__debug = () => {
        window.hit = 'FIRED';
    };
};

const afterEach = () => {
    clearGlobalProps('hit', '__debug');
    fetch = nativeFetch; // eslint-disable-line no-global-assign
    console.log = nativeConsole;
    Response.prototype.json = nativeResponseJson;
};

module(name, { beforeEach, afterEach });

const isSupported = IS_FETCH_PROXY_RESPONSE_SUPPORTED;

if (!isSupported) {
    skipTest(name, 'unsupported', FETCH_PROXY_RESPONSE_SKIP_REASON);
} else {
    test('No arguments, no replacement, logging', async (assert) => {
        const INPUT_JSON_PATH = `${FETCH_OBJECTS_PATH}/test01.json`;
        const TEST_METHOD = 'GET';
        const init = {
            method: TEST_METHOD,
        };
        const expectedJson = {
            a1: 1,
            b2: 'test',
            c3: 3,
        };
        const done = assert.async();

        // mock console.log function for log checking
        console.log = function log(input) {
            if (input.includes('trace')) {
                return;
            }
            const EXPECTED_LOG_STR_START = `${name}: fetch( url:"${INPUT_JSON_PATH}" method:"${TEST_METHOD}"`;
            assert.ok(input.startsWith(EXPECTED_LOG_STR_START), 'console.hit input');
        };

        // no args -> just logging, no replacements
        runScriptlet(name);

        const response = await fetch(INPUT_JSON_PATH, init);
        const actualJson = await response.json();

        assert.strictEqual(window.hit, 'FIRED', 'hit function fired');
        assert.deepEqual(actualJson, expectedJson);
        done();
    });

    test('Match all requests, replace by substring', async (assert) => {
        const INPUT_JSON_PATH = `${FETCH_OBJECTS_PATH}/test01.json`;
        const TEST_METHOD = 'GET';
        const init = {
            method: TEST_METHOD,
        };

        const done = assert.async();

        const PATTERN = 'test';
        const REPLACEMENT = 'new content';
        runScriptlet(name, [PATTERN, REPLACEMENT]);

        const response = await fetch(INPUT_JSON_PATH, init);
        const actualJson = await response.json();

        const textContent = JSON.stringify(actualJson);

        assert.strictEqual(window.hit, 'FIRED', 'hit function fired');
        assert.notOk(textContent.includes(PATTERN), 'Pattern is removed');
        assert.ok(textContent.includes(REPLACEMENT), 'New content is set');
        done();
    });

    test('Match all requests, replace by regex', async (assert) => {
        const INPUT_JSON_PATH = `${FETCH_OBJECTS_PATH}/test01.json`;
        const TEST_METHOD = 'GET';
        const init = {
            method: TEST_METHOD,
        };

        const done = assert.async();

        const PATTERN = '/test/';
        const REPLACEMENT = 'new content';
        runScriptlet(name, [PATTERN, REPLACEMENT]);

        const response = await fetch(INPUT_JSON_PATH, init);
        const actualJson = await response.json();

        const textContent = JSON.stringify(actualJson);

        assert.strictEqual(window.hit, 'FIRED', 'hit function fired');
        assert.notOk(textContent.includes(PATTERN), 'Pattern is removed');
        assert.ok(textContent.includes(REPLACEMENT), 'New content is set');
        done();
    });

    test('Match all requests, replace by regex with flag', async (assert) => {
        const INPUT_JSON_PATH = `${FETCH_OBJECTS_PATH}/test03.json`;
        const TEST_METHOD = 'GET';
        const init = {
            method: TEST_METHOD,
        };

        const done = assert.async();

        const PATTERN = '/inner/g';
        const REPLACEMENT = 'qwerty';
        runScriptlet(name, [PATTERN, REPLACEMENT]);

        const response = await fetch(INPUT_JSON_PATH, init);
        const actualJson = await response.json();

        const textContent = JSON.stringify(actualJson);

        assert.strictEqual(window.hit, 'FIRED', 'hit function fired');
        assert.notOk(textContent.includes(PATTERN), 'Pattern is removed');
        assert.ok(textContent.includes(REPLACEMENT), 'New content is set');
        done();
    });

    test('Match all requests, replace multiline content', async (assert) => {
        const INPUT_JSON_PATH = `${FETCH_OBJECTS_PATH}/empty.html`;
        const TEST_METHOD = 'GET';
        const init = {
            method: TEST_METHOD,
        };

        const done = assert.async();

        const PATTERN = '*';
        const REPLACEMENT = '';
        runScriptlet(name, [PATTERN, REPLACEMENT]);

        const response = await fetch(INPUT_JSON_PATH, init);
        const textContent = await response.text();

        assert.strictEqual(window.hit, 'FIRED', 'hit function fired');
        assert.ok(textContent === '', 'Multiline content is removed');
        done();
    });

    test('Match request by url and method, remove all text content', async (assert) => {
        const INPUT_JSON_PATH = `${FETCH_OBJECTS_PATH}/test01.json`;
        const TEST_METHOD = 'GET';
        const init = {
            method: TEST_METHOD,
        };

        const done = assert.async();

        const PATTERN = '*';
        const REPLACEMENT = '';
        const PROPS_TO_MATCH = 'test01 method:GET';
        runScriptlet(name, [PATTERN, REPLACEMENT, PROPS_TO_MATCH]);

        const response = await fetch(INPUT_JSON_PATH, init);
        const actualTextContent = await response.text();

        assert.strictEqual(window.hit, 'FIRED', 'hit function fired');
        assert.strictEqual(actualTextContent, '', 'Content is removed');
        done();
    });

    test('Match request passed as URL object, remove all text content', async (assert) => {
        const INPUT_JSON_PATH = `${FETCH_OBJECTS_PATH}/test01.json`;

        const done = assert.async();

        const PATTERN = '*';
        const REPLACEMENT = '';
        const PROPS_TO_MATCH = 'test01';
        runScriptlet(name, [PATTERN, REPLACEMENT, PROPS_TO_MATCH]);

        const requestUrl = new URL(INPUT_JSON_PATH, window.location.href);
        const response = await fetch(requestUrl);
        const actualTextContent = await response.text();

        assert.strictEqual(window.hit, 'FIRED', 'hit function fired');
        assert.strictEqual(actualTextContent, '', 'Content is removed');
        done();
    });

    test('Match request by url and method, replace text content and log', async (assert) => {
        assert.expect(4);

        console.log = (...args) => {
            if (args.length === 1 && args[0].includes('Original text content:')) {
                assert.ok(args[0].includes('Original text content: {\n    "a1": 1,\n'), 'should log text in console');
            }
            if (args.length === 1 && args[0].includes('Modified text content:')) {
                assert.ok(args[0].includes('Modified text content: foo bar'), 'should log text in console');
            }
            nativeConsole(...args);
        };

        const INPUT_JSON_PATH = `${FETCH_OBJECTS_PATH}/test01.json`;
        const TEST_METHOD = 'GET';
        const init = {
            method: TEST_METHOD,
        };

        const done = assert.async();

        const PATTERN = '*';
        const REPLACEMENT = 'foo bar';
        const PROPS_TO_MATCH = 'test01 method:GET';
        const VERBOSE = 'true';
        runScriptlet(name, [PATTERN, REPLACEMENT, PROPS_TO_MATCH, VERBOSE]);

        const response = await fetch(INPUT_JSON_PATH, init);
        const actualTextContent = await response.text();

        assert.strictEqual(window.hit, 'FIRED', 'hit function fired');
        assert.strictEqual(actualTextContent, 'foo bar', 'Content is removed');
        done();
    });

    test('Unmatched request\'s content is not modified', async (assert) => {
        const INPUT_JSON_PATH = `${FETCH_OBJECTS_PATH}/test01.json`;
        const TEST_METHOD = 'GET';
        const init = {
            method: TEST_METHOD,
        };

        const expectedJson = {
            a1: 1,
            b2: 'test',
            c3: 3,
        };

        const PATTERN = '';
        const REPLACEMENT = '';
        const PROPS_TO_MATCH = 'test99 method:POST';
        runScriptlet(name, [PATTERN, REPLACEMENT, PROPS_TO_MATCH]);

        const done = assert.async();
        const response = await fetch(INPUT_JSON_PATH, init);
        const actualJson = await response.json();

        assert.strictEqual(window.hit, 'FIRED', 'hit function fired');
        assert.deepEqual(actualJson, expectedJson, 'Content is intact');
        done();
    });

    test('Forged response props are copied properly', async (assert) => {
        const INPUT_JSON_PATH = `${FETCH_OBJECTS_PATH}/test01.json`;
        const TEST_METHOD = 'GET';
        const init = {
            method: TEST_METHOD,
        };

        const done = assert.async();

        const PATTERN = '*';
        const REPLACEMENT = '';
        const PROPS_TO_MATCH = 'test01 method:GET';

        const expectedResponse = await fetch(INPUT_JSON_PATH, init);

        runScriptlet(name, [PATTERN, REPLACEMENT, PROPS_TO_MATCH]);

        const actualResponse = await fetch(INPUT_JSON_PATH, init);

        assert.strictEqual(window.hit, 'FIRED', 'hit function fired');

        const {
            ok: okExpected,
            redirected: redirectedExpected,
            status: statusExpected,
            statusText: statusTextExpected,
            type: typeExpected,
            url: urlExpected,
        } = expectedResponse;

        const {
            ok,
            redirected,
            status,
            statusText,
            type,
            url,
        } = actualResponse;

        assert.strictEqual(ok, okExpected, 'response prop is copied');
        assert.strictEqual(redirected, redirectedExpected, 'response prop is copied');
        assert.strictEqual(status, statusExpected, 'response prop is copied');
        assert.strictEqual(statusText, statusTextExpected, 'response prop is copied');
        assert.strictEqual(type, typeExpected, 'response prop is copied');
        assert.strictEqual(url, urlExpected, 'response prop is copied');
        done();
    });

    test('URL matches but content pattern does not match, response is not modified', async (assert) => {
        const INPUT_JSON_PATH = `${FETCH_OBJECTS_PATH}/test01.json`;
        const TEST_METHOD = 'GET';
        const init = {
            method: TEST_METHOD,
        };

        const expectedJson = {
            a1: 1,
            b2: 'test',
            c3: 3,
        };

        const done = assert.async();

        // Use a broad URL pattern that matches, but a content pattern that doesn't exist
        const PATTERN = 'nonexistent_pattern_xyz';
        const REPLACEMENT = 'replacement';
        // /\\W/ matches any non-word character, so it matches all URLs
        const PROPS_TO_MATCH = '/\\W/';
        runScriptlet(name, [PATTERN, REPLACEMENT, PROPS_TO_MATCH]);

        const response = await fetch(INPUT_JSON_PATH, init);
        const actualJson = await response.json();

        assert.strictEqual(window.hit, undefined, 'hit should NOT fire when content pattern does not match');
        assert.deepEqual(actualJson, expectedJson, 'Response content is intact');
        done();
    });

    test('URL matches with broad regex, content pattern matches, response is modified', async (assert) => {
        const INPUT_JSON_PATH = `${FETCH_OBJECTS_PATH}/test01.json`;
        const TEST_METHOD = 'GET';
        const init = {
            method: TEST_METHOD,
        };

        const done = assert.async();

        const PATTERN = 'test';
        const REPLACEMENT = 'modified';
        // /\\W/ matches any non-word character, so it matches all URLs
        const PROPS_TO_MATCH = '/\\W/';
        runScriptlet(name, [PATTERN, REPLACEMENT, PROPS_TO_MATCH]);

        const response = await fetch(INPUT_JSON_PATH, init);
        const textContent = await response.text();

        assert.strictEqual(window.hit, 'FIRED', 'hit function fired');
        assert.notOk(textContent.includes('test'), 'Pattern is replaced');
        assert.ok(textContent.includes('modified'), 'Replacement is present');
        done();
    });

    test('Data URL request, URL set by Object.defineProperty, content should NOT be replaced', async (assert) => {
        const JSON_CONTENT = '{"adPlacements":true,"playerAds":true,}';
        const BASE64 = btoa(JSON_CONTENT);
        const DATA_REQUEST = `data:application/json;base64,${BASE64}`;
        const REQUEST = new Request(DATA_REQUEST);
        Object.defineProperty(REQUEST, 'url', {
            get() {
                return 'https://www.example.org/ad_url_test';
            },
        });
        Object.defineProperty(REQUEST, 'method', {
            get() {
                return 'POST';
            },
        });
        Object.defineProperty(REQUEST, 'bodyUsed', {
            get() {
                return !0;
            },
        });
        Object.defineProperty(REQUEST, 'mode', {
            get() {
                return 'same-origin';
            },
        });
        Object.defineProperty(REQUEST, 'body', {
            get() {
                return new ReadableStream();
            },
        });

        const done = assert.async();

        const PATTERN = 'adPlacements';
        const REPLACEMENT = '';
        const PROPS_TO_MATCH = 'ad_url_test';
        runScriptlet(name, [PATTERN, REPLACEMENT, PROPS_TO_MATCH]);

        const response = await fetch(REQUEST);
        const actualTextContent = await response.text();

        assert.strictEqual(window.hit, undefined, 'hit should NOT fire');
        assert.strictEqual(actualTextContent, JSON_CONTENT, 'Content is intact');
        done();
    });
}
