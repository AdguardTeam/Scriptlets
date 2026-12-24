/* global sinon */
import { evalWrapper, getRedirectsInstance } from '../helpers';

const { test, module } = QUnit;
const name = 'click2load.html';

let html;
const before = async () => {
    const redirects = await getRedirectsInstance();
    html = redirects.getRedirect(name).content;
};

module(name, { before });

/**
 * Run the bundled resource with a detached document and record navigation without leaving the test page.
 *
 * @param {string} href Redirect URL.
 * @param {boolean} [inFrame] Whether the resource is shown in a frame.
 *
 * @returns {object} The link, navigation recorder and simulated user click.
 */
const runRedirect = (href, inFrame = true) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const link = doc.getElementById('clickToLoadLink');
    const location = new URL(href);
    location.replace = sinon.spy();
    const frame = { location };
    frame.self = frame;
    frame.top = inFrame ? {} : frame;

    // A programmatic DOM click is untrusted. Deliver the user click to the registered listener directly.
    const listen = sinon.spy(link, 'addEventListener');
    const click = (isTrusted = true) => {
        const preventDefault = sinon.spy();
        const event = { isTrusted, preventDefault, stopPropagation() {} };
        listen.withArgs('click').getCalls().forEach(({ args }) => args[1](event));
        return preventDefault;
    };
    const run = evalWrapper(`(function (window, document) { ${doc.querySelector('script').textContent}\n})`);
    run(frame, doc);
    return { link, replace: location.replace, click };
};

const extensionUrl = (origin) => {
    const params = new URLSearchParams();
    params.set('__origin', origin);
    params.set('__unblock', 'token');
    return `chrome-extension://example/redirects/click2load.html?${params}`;
};

test('MV2 loads HTTP and HTTPS content and preserves the original query', (assert) => {
    const cases = [
        ['http://example.org/video', 'http://example.org/video?__unblock=token'],
        [
            'https://example.org/video?q=a%20b+c&play=1#part',
            'https://example.org/video?q=a%20b+c&play=1&__unblock=token#part',
        ],
    ];
    cases.forEach(([origin, expected]) => {
        const { link, replace, click } = runRedirect(extensionUrl(origin));
        assert.strictEqual(link.href, origin, origin);
        click(false);
        assert.ok(replace.notCalled, origin);
        const preventDefault = click();
        assert.ok(preventDefault.calledOnce, origin);
        assert.deepEqual(replace.args, [[expected]], origin);
    });
});

test('Missing, invalid and non-web destinations have no link or navigation', (assert) => {
    const origins = [
        '',
        '/video',
        'https://',
        'ftp://example.org/video',
        'about:blank',
        'data:text/html,x',
        // eslint-disable-next-line no-script-url
        'javascript:void(0)',
    ];
    origins.forEach((origin) => {
        const { link, replace, click } = runRedirect(extensionUrl(origin));
        assert.notOk(link.isConnected, origin);
        assert.notOk(link.hasAttribute('href'), origin);
        click();
        assert.ok(replace.notCalled, origin);
    });
});

test('A valid destination without an unblock token stays blocked', (assert) => {
    const href = 'moz-extension://example/redirects/click2load.html?__origin=https%3A%2F%2Fexample.org';
    const { link, replace, click } = runRedirect(href);
    assert.notOk(link.hasAttribute('href'));
    click();
    assert.ok(replace.notCalled);
});

test('MV2 waits for a click outside a frame', (assert) => {
    const href = `${extensionUrl('https://example.org/video')}&__adg_blocking_rule=%24frame`;
    const { replace } = runRedirect(href, false);
    assert.ok(replace.notCalled);
});

test('CoreLibs recognizes encoded parameter names and keeps its metadata out of the link', (assert) => {
    const origin = 'https://example.org/video?q=a%20b+c&play=1';
    const mv2Params = '__unblock=x&__origin=https%3A%2F%2Fexample.com%2F';
    const href = `${origin}&__adg%5Funblock_token=token&__adg_blocking_rule=%24frame&${mv2Params}`;
    const { link, replace, click } = runRedirect(href);
    assert.strictEqual(link.href, origin);
    assert.ok(replace.notCalled);
    click();
    assert.ok(replace.calledOnceWithExactly(`${href}&__adg_unblock=1`));
});

test('CoreLibs keeps a question mark at the start of the original query', (assert) => {
    const origin = 'https://example.org/video??play=1';
    const { link } = runRedirect(`${origin}&__adg_unblock_token=token&__adg_blocking_rule=%24frame`);
    assert.strictEqual(link.href, origin);
});

test('CoreLibs decodes a frame rule before continuing outside a frame', (assert) => {
    const href = 'https://example.org/video?__adg_unblock_token=token&__adg_blocking_rule=%24subdocument';
    const { replace } = runRedirect(href, false);
    assert.ok(replace.calledOnceWithExactly(`${href}&__adg_unblock=1`));
});

test('CoreLibs uses its own blocking rule and not the one from the original URL', (assert) => {
    const origin = 'https://example.org/video?__adg%5Fblocking_rule=%24frame';
    const { replace } = runRedirect(`${origin}&__adg_unblock_token=token&__adg_blocking_rule=%24script`, false);
    assert.ok(replace.notCalled);
});
