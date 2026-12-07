/* eslint-disable no-underscore-dangle */
import {
    clearGlobalProps,
    evalWrapper,
    getRedirectsInstance,
    recordPageEffects,
} from '../helpers';

const { test, module } = QUnit;
const name = 'piano-analytics';

let redirects;

const before = async () => {
    redirects = await getRedirectsInstance();
};

const afterEach = () => {
    clearGlobalProps(
        'pa',
        'pianoAnalytics',
        '_paq',
        '_pac',
        'pdl',
        'customPA',
        'customQueue',
        'otherPA',
        'thirdPA',
        'sitePA',
        'siteQueue',
    );
};

module(name, { before, afterEach });

const runRedirect = () => {
    evalWrapper(redirects.getRedirect(name).content);
};

test('Checking if alias names work', (assert) => {
    const code = redirects.getRedirect(name).content;
    assert.strictEqual(redirects.getRedirect('ubo-piano-analytics.js').content, code, 'ubo- prefixed name - ok');
    assert.strictEqual(redirects.getRedirect('piano-analytics.js').content, code, 'ubo name - ok');
});

test('Installs the API, which the page uses without a check', (assert) => {
    runRedirect();
    const { pa } = window;
    // as the SDK, `pianoAnalytics` is its module
    assert.strictEqual(window.pianoAnalytics.pianoAnalytics, pa, 'pianoAnalytics of the module is pa');
    assert.strictEqual(window.pianoAnalytics.sendEvent, undefined, 'module is not pa');

    // as pages, e.g. campusfrance.org, toureiffel.paris and hikvision.com
    pa.setConfigurations({ site: 631934, collectDomain: 'https://log.xiti.com' });
    assert.strictEqual(pa.getConfiguration('site'), 631934, 'configuration is kept');
    assert.strictEqual(pa.getConfiguration('privacyDefaultMode'), 'optin', 'default privacy mode of the SDK');
    pa.setConfiguration('privacyDefaultMode', 'exempt');
    assert.strictEqual(pa.getConfiguration('privacyDefaultMode'), 'exempt', 'setConfiguration()');
    // observed with the SDK 6.18.1: a default set after the SDK has loaded is not applied
    assert.strictEqual(pa.privacy.getMode(), 'optin', 'privacy mode is not changed by setConfiguration()');
    assert.strictEqual(pa.getConfiguration('queueVarName'), '_paq', 'default queue name');
    // as the SDK: `null` for an unknown name, and empty values are ignored
    assert.strictEqual(pa.getConfiguration('unknown'), null, 'unknown configuration');
    assert.strictEqual(pa.getConfiguration(1), null, 'name which is not a string');
    pa.setConfiguration('site', '');
    pa.setConfiguration('site', null);
    pa.setConfigurations({ site: undefined, path: 'event' });
    assert.strictEqual(pa.getConfiguration('site'), 631934, 'empty values are ignored');
    assert.strictEqual(pa.getConfiguration('path'), 'event', 'other values are set');
    pa.setConfiguration('site', 0);
    assert.strictEqual(pa.getConfiguration('site'), 0, 'zero is not empty');
    [
        ['setProperties', { page_type: 'catalog' }, { persistent: true }],
        ['setProperty', 'page_chapter1', 'a'],
        ['deleteProperty', 'page_chapter1'],
        ['sendEvent', 'page.display', { page: 'home' }],
        ['sendEvents', [{ name: 'click.action', data: { click: 'a' } }]],
        ['setContentProperty', 'content_id', '1'],
        ['setContentProperties', { content_id: '1' }],
        ['setUser', 'user', 'premium'],
        ['refresh'],
    ].forEach((call) => {
        const method = call[0];
        assert.strictEqual(pa[method](...call.slice(1)), undefined, `${method}()`);
    });

    // visitor and user; unlike by the SDK, which generates a visitor id, calls getUser() back with the user set
    // by setUser(), and throws the error of a callback, the stubs of the mock
    assert.strictEqual(pa.getVisitorId(), null, 'no visitor id, unlike by the SDK');
    pa.setVisitorId('visitor');
    const ids = [];
    assert.strictEqual(pa.getVisitorId((id) => ids.push(id)), undefined, 'nothing is returned with a callback');
    assert.strictEqual(pa.getVisitorId(), 'visitor', 'visitor id set by the page');
    assert.deepEqual(ids, ['visitor'], 'callback is called with the visitor id');
    const users = [];
    pa.getUser((user) => users.push(user));
    pa.deleteUser(() => users.push('deleted'));
    pa.getUser(() => {
        throw new Error('error of the page');
    });
    assert.deepEqual(users, [null, 'deleted'], 'user callbacks are called, without the user, unlike by the SDK');

    // privacy modes, e.g. `privacy.include.event()` of integrations
    assert.strictEqual(pa.privacy.getMode(), 'optin', 'default privacy mode');
    pa.privacy.setMode('exempt');
    assert.strictEqual(pa.privacy.getMode(), 'exempt', 'privacy mode set by the page');
    ['properties', 'property', 'storageKeys', 'storageKey', 'events', 'event'].forEach((method) => {
        pa.privacy.include[method]('a', ['exempt']);
        pa.privacy.exclude[method]('a', ['exempt']);
    });
    assert.true(pa.privacy.isEventAllowed('page.display'), 'events are allowed');
    // the named modes of the SDK; unlike by the SDK, whose modes also have its `*` template, a deviation of the mock
    assert.deepEqual(
        Object.keys(pa.privacy.modes),
        ['optin', 'optout', 'no-consent', 'no-storage', 'exempt'],
        'privacy modes of the SDK, without its template',
    );
    // observed with the SDK 6.18.1
    assert.deepEqual(
        pa.privacy.getModeMetadata(),
        { visitor_privacy_consent: false, visitor_privacy_mode: 'exempt' },
        'metadata of the mode',
    );
    pa.privacy.createMode('custom', true);
    pa.privacy.setMode('custom');
    assert.strictEqual(pa.privacy.getMode(), 'custom', 'mode created by the page');

    // consent modes, e.g. of the CMP adapter of futura-sciences.com
    assert.strictEqual(pa.consent.getMode(), 'opt-in', 'default consent mode');
    // observed with the SDK 6.18.1: without `pdl.requireConsent`, the consent mode is not set
    pa.consent.setMode('essential');
    assert.strictEqual(pa.consent.getMode(), 'opt-in', 'consent mode without pdl.requireConsent');
    window.pdl = { requireConsent: 'v2' };
    pa.consent.setMode('essential');
    assert.strictEqual(pa.consent.getMode(), 'essential', 'consent mode set by the page');
    pa.consent.setAllPurposes('opt-in');
    pa.consent.setByPurpose('AM', 'opt-out');
    // unlike by the SDK, which returns its purposes, a stub of the mock
    assert.deepEqual(pa.consent.getByPurpose(), {}, 'no purposes, unlike by the SDK');
    assert.false(pa.consent.isPAConsentDisabled(), 'consent is not disabled');
    const stored = [];
    pa.consent.setItem('key', 'value', new Date(), () => stored.push('consent'));
    pa.privacy.setItem('key', 'value', new Date(), () => stored.push('privacy'));
    assert.deepEqual(stored, ['consent', 'privacy'], 'setItem() calls its callback without storing');

    // AV Insights; unlike by the SDK, whose media objects keep their session id and properties, and whose set()
    // throws for an object, the stubs of the mock
    const media = new pa.avInsights.Media(5, 5, 'session');
    assert.true(media instanceof pa.avInsights.Media, 'media object');
    ['play', 'playbackStart', 'playbackPaused', 'heartbeat', 'set', 'setProps', 'seek', 'close'].forEach((method) => {
        assert.strictEqual(media[method]({ av_content: 'a' }), undefined, `media.${method}()`);
    });
    assert.deepEqual(media.getProps(), {}, 'no media properties, unlike by the SDK');
    assert.strictEqual(media.getSessionID(), '', 'no media session, unlike by the SDK');
});

test('Runs the commands of the queue, and the ones pushed later', (assert) => {
    const ids = [];
    window._paq = [
        ['setConfigurations', { site: 1 }],
        ['privacy.setMode', 'optout'],
        ['getVisitorId', (id) => ids.push(id)],
        ['sendEvent', 'page.display', { page: 'home' }],
        'invalid',
        ['noSuchMethod'],
        ['consent.noSuchMethod'],
        ['noSuchObject.setMode', 'a'],
        ['hasOwnProperty', 'a'],
        ['setProperties', null],
    ];
    const queue = window._paq;
    runRedirect();
    const { pa } = window;
    assert.strictEqual(pa.getConfiguration('site'), 1, 'queued configuration');
    assert.strictEqual(pa.privacy.getMode(), 'optout', 'queued command of privacy');
    // unlike by the SDK, which calls it with `OPT-OUT` after optout, the mock has no visitor id
    assert.deepEqual(ids, [null], 'queued callback is called, without a visitor id, unlike by the SDK');
    assert.strictEqual(window._paq, queue, 'queue of the page is kept');

    const length = window._paq.push(['privacy.setMode', 'exempt']);
    window._paq.push(['setConfiguration', 'site', 2]);
    assert.strictEqual(pa.privacy.getMode(), 'exempt', 'pushed command is run at once');
    assert.strictEqual(pa.getConfiguration('site'), 2, 'pushed configuration');
    // unlike by the SDK, whose push() returns nothing
    assert.strictEqual(length, 11, 'push() returns the length, unlike by the SDK');
    assert.strictEqual(window._paq.length, 12, 'commands are kept in the queue, as by the SDK');
    // unlike by the SDK, which runs and keeps only the first command of a push() of more than one
    window._paq.push(['setConfiguration', 'site', 3], ['setConfiguration', 'path', 'event']);
    assert.deepEqual(
        [pa.getConfiguration('site'), pa.getConfiguration('path'), window._paq.length],
        [3, 'event', 14],
        'each command of one push() is run and kept, unlike by the SDK',
    );
});

test('Runs the commands which the queued ones push, as the SDK', (assert) => {
    const calls = [];
    window._paq = [
        ['getVisitorId', () => {
            calls.push('queued');
            // e.g. a command of the page which sends an event once the visitor id is known
            window._paq.push(['getVisitorId', () => {
                calls.push('pushed by the queued one');
                window._paq.push(['getUser', () => calls.push('pushed by the pushed one')]);
            }]);
        }],
        ['getVisitorId', () => calls.push('queued after it')],
    ];
    runRedirect();
    assert.deepEqual(calls, [
        'queued',
        'queued after it',
        'pushed by the queued one',
        'pushed by the pushed one',
    ], 'commands pushed while the queue is run are run after the queued ones');
    window._paq.push(['getVisitorId', () => calls.push('pushed later')]);
    assert.strictEqual(calls[calls.length - 1], 'pushed later', 'command pushed later is run at once');
    assert.strictEqual(calls.length, 5, 'each command is run once');
});

test('Applies the configuration of the page, also the names of the global and of the queue', (assert) => {
    // e.g. to avoid a conflict with `_paq` of Matomo
    const matomoQueue = [['trackPageView']];
    window._paq = matomoQueue;
    window._pac = {
        globalVarName: 'customPA',
        queueVarName: 'customQueue',
        site: 5,
        privacy: { modes: {} },
    };
    const ids = [];
    window.customQueue = [['getVisitorId', (id) => ids.push(id)]];
    runRedirect();
    const pa = window.customPA;
    assert.strictEqual(typeof pa, 'object', 'global of the configured name');
    assert.strictEqual(window.pa, undefined, 'no global of the default name');
    assert.strictEqual(window.pianoAnalytics.pianoAnalytics, pa, 'pianoAnalytics of the module');
    assert.strictEqual(pa.getConfiguration('site'), 5, 'configuration of _pac');
    // unlike by the SDK, which returns its configuration of the privacy modes, and has a visitor id
    assert.strictEqual(pa.getConfiguration('privacy'), null, 'privacy of _pac is not a configuration of the mock');
    assert.deepEqual(ids, [null], 'commands of the configured queue are run');
    window.customQueue.push(['privacy.setMode', 'exempt']);
    assert.strictEqual(pa.privacy.getMode(), 'exempt', 'commands pushed to the configured queue are run');
    assert.strictEqual(window._paq, matomoQueue, 'other queue is not changed');
    assert.strictEqual(window._paq.push, Array.prototype.push, 'other queue is not taken over');
});

test('Applies the configuration of the data-config attribute of the script', (assert) => {
    const script = document.createElement('script');
    script.dataset.config = JSON.stringify({ globalVarName: 'customPA', collectDomain: 'https://log.xiti.com' });
    // as the redirect resource loaded by the script of the page
    script.textContent = redirects.getRedirect(name).content;
    document.body.appendChild(script);
    script.remove();
    assert.strictEqual(typeof window.customPA, 'object', 'global of the configured name');
    assert.strictEqual(window.customPA.getConfiguration('collectDomain'), 'https://log.xiti.com', 'configuration');

    clearGlobalProps('customPA', 'pianoAnalytics');
    const invalid = document.createElement('script');
    invalid.dataset.config = '{invalid';
    invalid.textContent = redirects.getRedirect(name).content;
    document.body.appendChild(invalid);
    invalid.remove();
    assert.strictEqual(typeof window.pa, 'object', 'invalid configuration is ignored');
});

test('A later run with other names of the global and the queue installs them, but runs each queue once', (assert) => {
    const calls = [];
    window._paq = [['getVisitorId', () => calls.push('default queue')]];
    // e.g. the scriptlet at document start, before the configuration of the page
    runRedirect();
    const first = window.pa;

    // the script of the page, redirected, with other names in its configuration
    window.customQueue = [['getVisitorId', () => calls.push('custom queue')]];
    const script = document.createElement('script');
    script.dataset.config = JSON.stringify({ globalVarName: 'customPA', queueVarName: 'customQueue', site: 7 });
    script.textContent = redirects.getRedirect(name).content;
    document.body.appendChild(script);
    script.remove();
    const custom = window.customPA;
    assert.strictEqual(typeof custom.sendEvent, 'function', 'global of the other name is installed');
    assert.notStrictEqual(custom, first, 'as another object, as by the SDK');
    assert.strictEqual(custom.getConfiguration('site'), 7, 'with its configuration');
    assert.strictEqual(window.pianoAnalytics.pianoAnalytics, custom, 'module has the last object, as by the SDK');
    assert.strictEqual(window.pa, first, 'first global is kept');
    // as by the SDK, each queue has its own object, so their states are independent
    window._paq.push(['setConfiguration', 'site', 30]);
    assert.strictEqual(first.getConfiguration('site'), 30, 'value set by the first queue');
    assert.strictEqual(custom.getConfiguration('site'), 7, 'is not set for the object of the other queue');
    assert.deepEqual(calls, ['default queue', 'custom queue'], 'each queue is run once');
    window.customQueue.push(['getVisitorId', () => calls.push('pushed to the custom queue')]);
    window._paq.push(['getVisitorId', () => calls.push('pushed to the default queue')]);
    assert.deepEqual(calls.slice(2), [
        'pushed to the custom queue',
        'pushed to the default queue',
    ], 'commands pushed later are run once');
});

test('A later run with another name of the global uses the same object for the queue', (assert) => {
    const calls = [];
    window._paq = [['getVisitorId', () => calls.push('queued')]];
    runRedirect();
    const { push } = window._paq;
    window._pac = { globalVarName: 'otherPA' };
    runRedirect();
    assert.strictEqual(typeof window.otherPA.sendEvent, 'function', 'global of the other name is installed');
    // e.g. a setting of the page, which both globals have, as by the SDK
    window._paq.push(['setConfiguration', 'testSetting', 'fromQueue']);
    assert.strictEqual(window.otherPA.getConfiguration('testSetting'), 'fromQueue', 'other global');
    assert.strictEqual(window.pa.getConfiguration('testSetting'), 'fromQueue', 'first global');
    // unlike by the SDK, which creates another object, adds another handler to push() and runs the queue again,
    // so that it runs each command twice
    assert.strictEqual(window.otherPA, window.pa, 'object which has taken the queue');
    assert.strictEqual(window._paq.push, push, 'push() is not wrapped again');
    window._paq.push(['getVisitorId', () => calls.push('pushed')]);
    assert.deepEqual(calls, ['queued', 'pushed'], 'commands are run once');
});

test('A later run keeps the values which the object of the queue already has', (assert) => {
    window._pac = { site: 10 };
    window._paq = [['setConfiguration', 'site', 20]];
    runRedirect();
    assert.strictEqual(window.pa.getConfiguration('site'), 20, 'value set by a queued command');
    // the same configuration again, with a value which is not set yet
    window._pac = { site: 10, collectDomain: 'https://log.xiti.com' };
    runRedirect();
    assert.strictEqual(window.pa.getConfiguration('site'), 20, 'value is not reset to the one of the page');
    // unlike by the SDK, whose global keeps the values of its earlier run
    assert.strictEqual(
        window.pa.getConfiguration('collectDomain'),
        'https://log.xiti.com',
        'new value is set, unlike by the SDK',
    );
});

test('An object and a push() of the page are neither used nor replaced', (assert) => {
    // e.g. `pa` defined by rules with set-constant, and a queue with a `push()` of the page
    let sent = 0;
    const own = {
        sendEvent: () => {
            sent += 1;
        },
    };
    window.pa = own;
    const calls = [];
    window._paq = [
        ['sendEvent', 'page.display', {}],
        ['getVisitorId', () => calls.push('queued')],
    ];
    let pagePushes = 0;
    window._paq.push = function push(...commands) {
        pagePushes += 1;
        return Array.prototype.push.apply(this, commands);
    };
    runRedirect();
    assert.strictEqual(window.pa, own, 'object of the page is kept');
    assert.strictEqual(sent, 0, 'sendEvent() of the page is not called');
    const mock = window.pianoAnalytics.pianoAnalytics;
    assert.notStrictEqual(mock, own, 'module has the object of the mock');
    assert.strictEqual(typeof mock.getVisitorId, 'function', 'with the methods of the SDK');
    assert.deepEqual(calls, ['queued'], 'queued command is run by the mock');

    const length = window._paq.push(['getVisitorId', () => calls.push('pushed')]);
    assert.deepEqual(calls, ['queued', 'pushed'], 'pushed command is run by the mock');
    assert.strictEqual(pagePushes, 1, 'push() of the page is called');
    // unlike by the SDK, whose push() returns nothing
    assert.strictEqual(length, 3, 'with its result, unlike by the SDK');
    assert.strictEqual(window._paq.length, 3, 'command is kept in the queue');

    // another run: the queue is known by the object of the mock, not by its own push();
    // unlike by the SDK, which creates another module and runs the queue again
    runRedirect();
    window._paq.push(['sendEvent', 'click.action', {}]);
    assert.deepEqual(calls, ['queued', 'pushed'], 'commands are not run again');
    assert.strictEqual(sent, 0, 'sendEvent() of the page is still not called');
    assert.strictEqual(window.pianoAnalytics.pianoAnalytics, mock, 'module is kept');
});

test('Takes a queue whose push() of the page is not configurable, or which is frozen', (assert) => {
    const calls = [];
    window._paq = [['getVisitorId', () => calls.push('queued')]];
    let pagePushes = 0;
    Object.defineProperty(window._paq, 'push', {
        writable: true,
        configurable: false,
        enumerable: false,
        value(...commands) {
            pagePushes += 1;
            return Array.prototype.push.apply(this, commands);
        },
    });
    runRedirect();
    assert.strictEqual(typeof window.pa.sendEvent, 'function', 'global is installed');
    window._paq.push(['getVisitorId', () => calls.push('pushed')]);
    assert.deepEqual(calls, ['queued', 'pushed'], 'queued and pushed commands are run');
    assert.strictEqual(pagePushes, 1, 'push() of the page is called');
    const descriptor = Object.getOwnPropertyDescriptor(window._paq, 'push');
    assert.deepEqual(
        [descriptor.writable, descriptor.configurable, descriptor.enumerable],
        [true, false, false],
        'attributes of the property of the page are kept',
    );

    // push() which cannot be replaced: the commands of the queue are run anyway
    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    window._paq = Object.freeze([['getVisitorId', () => calls.push('queued in a frozen queue')]]);
    runRedirect();
    assert.strictEqual(typeof window.pa.sendEvent, 'function', 'global is installed for a frozen queue');
    assert.strictEqual(typeof window.pianoAnalytics.pianoAnalytics.sendEvent, 'function', 'and the module');
    assert.strictEqual(calls[calls.length - 1], 'queued in a frozen queue', 'its commands are run');

    // a queue whose push() cannot be read; unlike by the SDK, which then throws before it installs its global,
    // a guarantee of the mock
    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    window._paq = [['getVisitorId', () => calls.push('queued before a push() which throws')]];
    Object.defineProperty(window._paq, 'push', {
        configurable: true,
        get() {
            throw new Error('error of the page');
        },
    });
    runRedirect();
    assert.strictEqual(typeof window.pa.sendEvent, 'function', 'global is installed if push() cannot be read');
    assert.strictEqual(calls[calls.length - 1], 'queued before a push() which throws', 'its commands are run');
});

test('Runs each item of the queue, also the same command more than once, as the SDK', (assert) => {
    const calls = [];
    const first = ['setConfiguration', 'site', 1];
    const callback = ['getVisitorId', () => calls.push('callback')];
    window._paq = [first, ['setConfiguration', 'site', 2], first, callback, callback];
    runRedirect();
    assert.strictEqual(window.pa.getConfiguration('site'), 1, 'last command is the first one again');
    assert.deepEqual(calls, ['callback', 'callback'], 'command queued twice is run twice');
    window._paq.push(callback);
    assert.strictEqual(calls.length, 3, 'command pushed again is run again');
});

test('A command is run once if a wrapper of the page passes a copy of it, or passes it later', async (assert) => {
    // unlike by the SDK, which creates another object in the later run, runs the queue again and adds another
    // handler to push(), so that a command pushed after the later run is run twice
    const calls = [];
    window._paq = [];
    runRedirect();
    // the page wraps push() of the mock, and passes a copy of the command
    const inner = window._paq.push;
    window._paq.push = function push(command) {
        return inner.call(this, command.slice());
    };
    window._pac = { globalVarName: 'otherPA' };
    runRedirect();
    window._paq.push(['getVisitorId', () => calls.push('copied')]);
    assert.deepEqual(calls, ['copied'], 'command passed as a copy is run once');
    assert.strictEqual(window._paq.length, 1, 'copy is added to the queue');

    // the page passes the command later, e.g. in a microtask
    clearGlobalProps('pa', 'pianoAnalytics', '_paq', '_pac', 'otherPA');
    window._paq = [];
    runRedirect();
    const later = window._paq.push;
    window._paq.push = function push(command) {
        Promise.resolve().then(() => later.call(this, command));
        return this.length;
    };
    window._pac = { globalVarName: 'otherPA' };
    runRedirect();
    window._paq.push(['getVisitorId', () => calls.push('passed later')]);
    await Promise.resolve();
    await Promise.resolve();
    assert.strictEqual(window._paq.length, 1, 'command is added to the queue later');
    window._paq.push(['getVisitorId', () => calls.push('next')]);
    await Promise.resolve();
    await Promise.resolve();
    // another run runs no command of the taken queue
    window._pac = { globalVarName: 'thirdPA' };
    runRedirect();
    assert.deepEqual(calls.slice(1), ['passed later', 'next'], 'each command is run once');

    // the page passes a copy of the command later
    clearGlobalProps('pa', 'pianoAnalytics', '_paq', '_pac', 'otherPA', 'thirdPA');
    window._paq = [];
    runRedirect();
    const older = window._paq.push;
    const passed = [];
    window._paq.push = function push(command) {
        passed.push(() => older.call(this, command.slice()));
        return this.length;
    };
    runRedirect();
    window._paq.push(['getVisitorId', () => calls.push('copy passed later')]);
    passed.forEach((pass) => pass());
    runRedirect();
    assert.deepEqual(calls.slice(3), ['copy passed later'], 'copy passed later is run once');
});

test('A push() of the mock which the page has saved runs commands after another run', (assert) => {
    // unlike by the SDK, which creates another object in the later run, runs the queue again and adds another
    // handler to push(), so that a command pushed after the later run is run twice by push() of the queue,
    // and once by the saved one
    const calls = [];
    window._paq = [];
    runRedirect();
    const saved = window._paq.push.bind(window._paq);
    const inner = window._paq.push;
    window._paq.push = function push(...commands) {
        return inner.apply(this, commands);
    };
    runRedirect();
    saved(['getVisitorId', () => calls.push('saved push()')]);
    window._paq.push(['getVisitorId', () => calls.push('push() of the queue')]);
    assert.deepEqual(calls, ['saved push()', 'push() of the queue'], 'each command is run once, at once');
    runRedirect();
    assert.strictEqual(calls.length, 2, 'and not again by another run');
});

test('Each item of the queue is read once', (assert) => {
    const calls = [];
    let reads = 0;
    window._paq = [];
    // e.g. a getter which returns the command once
    Object.defineProperty(window._paq, 0, {
        configurable: true,
        enumerable: true,
        get() {
            reads += 1;
            return reads === 1 ? ['getVisitorId', () => calls.push('callback')] : undefined;
        },
    });
    window._paq.length = 1;
    window._paq[1] = 'not a command';
    window._paq[2] = ['getVisitorId', () => calls.push('second')];
    runRedirect();
    assert.deepEqual(calls, ['callback', 'second'], 'commands are run');
    assert.strictEqual(reads, 1, 'item is read once');
});

test('An item of the queue which throws does not stop the other items or the commands pushed later', (assert) => {
    // unlike by the SDK, which then throws before it installs its global, a guarantee of the mock
    const calls = [];
    window._paq = [];
    // e.g. a getter of the page which throws
    Object.defineProperty(window._paq, 0, {
        configurable: true,
        enumerable: true,
        get() {
            throw new Error('item of the page');
        },
    });
    window._paq[1] = ['getVisitorId', () => calls.push('after the item')];
    runRedirect();
    window._paq.push(['setConfiguration', 'last', 7]);
    assert.deepEqual(
        [calls, window.pa.getConfiguration('last')],
        [['after the item'], 7],
        'the next item is run, and push() is replaced',
    );
});

test('A later run does not run the commands which the page adds to a taken queue by its own push()', (assert) => {
    const calls = [];
    window._paq = [['getVisitorId', () => calls.push('queued')]];
    runRedirect();
    // e.g. a push() of the page which replaces the one of the mock without calling it
    window._paq.push = function push(...commands) {
        return Array.prototype.push.apply(this, commands);
    };
    window._paq.push(['getVisitorId', () => calls.push('added by the page')]);
    // e.g. the redirect resource after the scriptlet
    runRedirect();
    assert.deepEqual(calls, ['queued'], 'the queue is not run again, unlike by the SDK');
    // unlike by the SDK, which creates another object
    assert.strictEqual(window.pa, window.pianoAnalytics.pianoAnalytics, 'the object of the queue is used');
});

test('Each value of the configuration of the page is read once', (assert) => {
    let reads = 0;
    let privacyReads = 0;
    window._pac = {
        // e.g. a getter which returns the value once
        get site() {
            reads += 1;
            return reads === 1 ? 7 : undefined;
        },
        get privacy() {
            privacyReads += 1;
            return {};
        },
    };
    runRedirect();
    assert.strictEqual(window.pa.getConfiguration('site'), 7, 'value of the first read');
    assert.strictEqual(reads, 1, 'read once');
    // unlike by the SDK, which runs its commands, as documented
    assert.strictEqual(privacyReads, 0, 'privacy is not read as a value of the configuration');
});

test('The object of a queue is kept in it without changing how the page sees the queue', (assert) => {
    window._paq = [['setConfiguration', 'site', 1]];
    runRedirect();
    // unlike by the SDK, whose push() is enumerable, also push() of the mock is not
    assert.deepEqual(Object.keys(window._paq), ['0'], 'no enumerable property is added, unlike by the SDK');
    assert.strictEqual(JSON.stringify(window._paq), '[["setConfiguration","site",1]]', 'queue is serialized as before');
    assert.strictEqual(window._paq.length, 1, 'length');
    // e.g. `Object.assign()` copies enumerable symbol properties
    const copy = Object.assign([], window._paq);
    assert.strictEqual(Object.getOwnPropertySymbols(copy).length, 0, 'a copy of the queue is a new queue');
});

test('A later run takes a queue which the page has replaced, or of another name', (assert) => {
    const calls = [];
    window._paq = [['getVisitorId', () => calls.push('first queue')]];
    runRedirect();
    // the page replaces the queue before the SDK is loaded
    window._paq = [['getVisitorId', () => calls.push('replaced queue')]];
    window._pac = { globalVarName: 'sitePA' };
    runRedirect();
    window._paq.push(['getVisitorId', () => calls.push('pushed to the replaced queue')]);
    assert.deepEqual(calls, ['first queue', 'replaced queue', 'pushed to the replaced queue'], 'replaced queue');

    // only the name of the queue changes
    window.siteQueue = [['getVisitorId', () => calls.push('queue of another name')]];
    window._pac = { queueVarName: 'siteQueue' };
    runRedirect();
    window.siteQueue.push(['getVisitorId', () => calls.push('pushed to it')]);
    window._paq.push(['getVisitorId', () => calls.push('pushed to the default queue')]);
    assert.deepEqual(calls.slice(3), [
        'queue of another name',
        'pushed to it',
        'pushed to the default queue',
    ], 'queue of another name is taken, and each command is run once');
});

test('A later run installs the global which the page has cleared, without running the queue again', (assert) => {
    const calls = [];
    window._paq = [['getVisitorId', () => calls.push('queued')]];
    runRedirect();
    const first = window.pa;
    window.pa = null;
    runRedirect();
    assert.strictEqual(typeof window.pa.sendEvent, 'function', 'global is installed again, as by the SDK');
    // unlike by the SDK, which installs another object and runs the queue again
    assert.strictEqual(window.pa, first, 'as the object of the queue');
    assert.deepEqual(calls, ['queued'], 'queue is not run again');
});

test('Empty values of the configuration of the page are ignored, as by the SDK', (assert) => {
    window._pac = { site: '', globalVarName: '', collectDomain: null };
    const script = document.createElement('script');
    script.dataset.config = JSON.stringify({ site: 7, collectDomain: 'https://log.xiti.com' });
    script.textContent = redirects.getRedirect(name).content;
    document.body.appendChild(script);
    script.remove();
    const { pa } = window;
    assert.strictEqual(typeof pa, 'object', 'global of the default name');
    assert.strictEqual(pa.getConfiguration('globalVarName'), 'pa', 'default name is kept');
    assert.strictEqual(pa.getConfiguration('site'), 7, 'value of data-config is kept');
    assert.strictEqual(pa.getConfiguration('collectDomain'), 'https://log.xiti.com', 'null is ignored');
});

test('Keeps the SDK which is already on the page', (assert) => {
    // objects of the SDK have its constructor
    const sdk = { sendEvent: () => 'real', PA() {} };
    window.pa = sdk;
    runRedirect();
    assert.strictEqual(window.pa, sdk, 'SDK is kept');
    assert.strictEqual(window.pianoAnalytics, undefined, 'nothing is added');
    assert.strictEqual(window._paq, undefined, 'no queue is added');

    clearGlobalProps('pa');
    runRedirect();
    const mock = window.pa;
    runRedirect();
    assert.strictEqual(window.pa, mock, 'mock is not installed again');

    // an object of the page without the methods of the SDK, and another run
    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    const empty = {};
    window.pa = empty;
    runRedirect();
    const mockModule = window.pianoAnalytics;
    runRedirect();
    assert.strictEqual(window.pa, empty, 'object of the page without sendEvent() is kept, as by the SDK');
    // unlike by the SDK, which installs another module in each run
    assert.strictEqual(window.pianoAnalytics, mockModule, 'module of the mock is kept by another run');

    // the module of the SDK, whose global is an object of the page
    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    const sdkModule = { pianoAnalytics: { sendEvent: () => 'real', PA() {} } };
    window.pianoAnalytics = sdkModule;
    const own = {};
    window.pa = own;
    runRedirect();
    assert.strictEqual(window.pianoAnalytics, sdkModule, 'module of the SDK is kept');
    assert.strictEqual(window.pa, own, 'object of the page is kept');
    assert.strictEqual(window._paq, undefined, 'queue is not taken');
});

test('No requests, cookies or storage items', (assert) => {
    const recorder = recordPageEffects();
    try {
        window._paq = [['sendEvent', 'page.display', {}]];
        runRedirect();
        const { pa } = window;
        pa.setConfigurations({ site: 1, collectDomain: 'https://log.xiti.com' });
        pa.setUser('user', 'premium');
        pa.setVisitorId('visitor');
        pa.sendEvent('click.action', { click: 'a' });
        pa.privacy.setMode('optout');
        pa.consent.setMode('opt-out');
        pa.privacy.createMode('custom', true);
        pa.privacy.setMode('custom');
        pa.privacy.getModeMetadata();
        pa.privacy.setMode('no-storage');
        pa.privacy.init();
        window.pdl = { requireConsent: 'v2' };
        pa.consent.setMode('essential');
        pa.consent.getMode();
        // the default modes of the page
        clearGlobalProps('pa', 'pianoAnalytics', '_paq');
        window._pac = { privacyDefaultMode: 'optout', consentDefaultMode: 'essential' };
        window.pdl = { requireConsent: 'v2', consent: { products: ['PA'], defaultPreset: { PA: 'opt-out' } } };
        runRedirect();
        window.pa.consent.setMode('opt-in');
        assert.deepEqual(recorder.getRecords(), [], 'no request, cookie, storage item, element or resource');
    } finally {
        recorder.stop();
    }
});

/**
 * Runs the redirect resource in a script with `data-config`, as the script of the page.
 *
 * @param {object} config configuration of the page
 */
const runRedirectWithConfig = (config) => {
    const script = document.createElement('script');
    script.dataset.config = JSON.stringify(config);
    script.textContent = redirects.getRedirect(name).content;
    document.body.appendChild(script);
    script.remove();
};

test('Applies the default modes of the page, as the SDK when it loads', (assert) => {
    const v2 = (consent) => ({ requireConsent: 'v2', consent });
    // [_pac, pdl, [privacy.getMode(), consent.getMode()]], observed with the SDK 6.18.1
    const rows = [
        [undefined, undefined, ['optin', 'opt-in']],
        [{ privacyDefaultMode: 'exempt' }, undefined, ['exempt', 'opt-in']],
        [{ privacyDefaultMode: 'bogus' }, undefined, ['', 'opt-in']],
        [{ privacyDefaultMode: 5 }, undefined, ['', 'opt-in']],
        [{ privacyDefaultMode: '' }, undefined, ['optin', 'opt-in']],
        [{ privacyDefaultMode: 'no-storage' }, undefined, ['no-storage', 'opt-in']],
        [{ consentDefaultMode: 'essential' }, undefined, ['', 'essential']],
        [{ consentDefaultMode: 'bogus' }, undefined, ['', 'bogus']],
        [{ consentDefaultMode: 'opt-out', privacyDefaultMode: 'exempt' }, undefined, ['', 'opt-out']],
        [undefined, {}, ['optin', 'opt-in']],
        [undefined, { requireConsent: 'v2' }, ['', 'opt-in']],
        [{ consentDefaultMode: 'essential' }, { requireConsent: 'v2' }, ['', 'essential']],
        [undefined, { requireConsent: true, consent: { products: ['PA'], defaultPreset: { PA: 'essential' } } }, [
            '',
            'essential',
        ]],
        [undefined, v2({ defaultPreset: { PA: 'opt-out' } }), ['', 'opt-out']],
        [{ consentDefaultMode: 'essential' }, v2({ defaultPreset: { PA: 'opt-out' } }), ['', 'opt-out']],
        [{ consentDefaultMode: 'bogus' }, v2({ defaultPreset: { PA: 'essential' } }), ['', 'essential']],
        [undefined, v2({ defaultPreset: { PA: 'bogus' } }), ['', 'opt-in']],
        [{ consentDefaultMode: 'opt-out' }, v2({ defaultPreset: { PA: 'bogus' } }), ['', 'opt-in']],
        [undefined, v2({ defaultPreset: { PA: 'custom' } }), ['', 'opt-in']],
        [undefined, v2({ defaultPreset: { DL: 'opt-out' } }), ['', 'opt-in']],
        [{ consentDefaultMode: 'opt-out' }, v2({ defaultPreset: {} }), ['', 'opt-in']],
        [undefined, v2({ defaultPreset: { pA: 'essential' } }), ['', 'essential']],
        [undefined, v2({ defaultPreset: { PA: 'essential', pa: 'opt-out' } }), ['', 'opt-out']],
        [undefined, v2({ defaultPreset: { PA: 'essential', pa: 'bogus' } }), ['', 'essential']],
        // without `pdl.requireConsent`, the preset is not used
        [undefined, { consent: { products: ['PA'], defaultPreset: { PA: 'essential' } } }, ['optin', 'opt-in']],
        [undefined, { requireConsent: false, consent: { defaultPreset: { PA: 'essential' } } }, ['optin', 'opt-in']],
        [{ consentDefaultMode: 'essential' }, { consent: { defaultPreset: { PA: 'opt-out' } } }, ['', 'essential']],
    ];
    rows.forEach(([pac, pdl, expected]) => {
        if (pac !== undefined) {
            window._pac = pac;
        }
        if (pdl !== undefined) {
            window.pdl = pdl;
        }
        runRedirect();
        assert.deepEqual(
            [window.pa.privacy.getMode(), window.pa.consent.getMode()],
            expected,
            `_pac ${JSON.stringify(pac)}, pdl ${JSON.stringify(pdl)}`,
        );
        clearGlobalProps('pa', 'pianoAnalytics', '_paq', '_pac', 'pdl');
    });
});

test('The default modes are those of the configuration when the SDK loads', (assert) => {
    // observed with the SDK 6.18.1
    runRedirectWithConfig({ privacyDefaultMode: 'optout' });
    assert.strictEqual(window.pa.privacy.getMode(), 'optout', 'default of data-config');

    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    window._pac = { privacyDefaultMode: 'exempt' };
    runRedirectWithConfig({ privacyDefaultMode: 'optout' });
    assert.strictEqual(window.pa.privacy.getMode(), 'exempt', '_pac is applied after data-config');

    clearGlobalProps('pa', 'pianoAnalytics', '_paq', '_pac');
    runRedirectWithConfig({ consentDefaultMode: 'essential' });
    assert.deepEqual([window.pa.privacy.getMode(), window.pa.consent.getMode()], ['', 'essential'], 'consent mode');

    // a queued configuration is applied after the SDK has loaded
    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    window._paq = [['setConfiguration', 'privacyDefaultMode', 'exempt']];
    runRedirect();
    assert.strictEqual(window.pa.getConfiguration('privacyDefaultMode'), 'exempt', 'queued configuration');
    assert.strictEqual(window.pa.privacy.getMode(), 'optin', 'queued default is not applied');

    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    window._paq = [['setConfiguration', 'consentDefaultMode', 'essential']];
    runRedirect();
    window.pa.consent.setMode('opt-out');
    assert.deepEqual(
        [window.pa.privacy.getMode(), window.pa.consent.getMode()],
        ['optin', 'opt-in'],
        'queued consent default enables no consent mode',
    );

    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    window._pac = { privacyDefaultMode: 'optout' };
    window._paq = [['privacy.setMode', 'exempt']];
    runRedirect();
    assert.strictEqual(window.pa.privacy.getMode(), 'exempt', 'queued mode wins over the default');

    // e.g. a queued consent mode without pdl.requireConsent (cerbahealthcare.it)
    clearGlobalProps('pa', 'pianoAnalytics', '_paq', '_pac');
    window._paq = [['consent.setMode', 'essential']];
    runRedirect();
    assert.strictEqual(window.pa.consent.getMode(), 'opt-in', 'queued consent mode without pdl.requireConsent');

    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    window._pac = { consentDefaultMode: 'essential' };
    runRedirect();
    window.pa.setConfiguration('consentDefaultMode', 'opt-out');
    window.pa.consent.init();
    window.pa.consent.initMode();
    assert.strictEqual(window.pa.consent.getMode(), 'essential', 'later consent default is not applied');
    // the privacy modes still work with the consent modes
    window.pa.privacy.setMode('exempt');
    assert.strictEqual(window.pa.privacy.getMode(), 'exempt', 'privacy mode with the consent modes');
});

test('privacy.init() applies the mode which the SDK has stored, or the default, as the SDK', (assert) => {
    // [_pac, calls of the page, privacy.getMode() after them], observed with the SDK 6.18.1, in which
    // init() applies the mode stored in a cookie, which is not stored by no-consent and no-storage
    const rows = [
        [undefined, (pa) => pa.setConfiguration('privacyDefaultMode', 'exempt'), 'optin'],
        [{ privacyDefaultMode: 'bogus' }, (pa) => pa.setConfiguration('privacyDefaultMode', 'exempt'), 'exempt'],
        [{ privacyDefaultMode: 'no-storage' }, (pa) => pa.setConfiguration('privacyDefaultMode', 'exempt'), 'exempt'],
        [undefined, (pa) => {
            pa.privacy.setMode('optout');
            pa.setConfiguration('privacyDefaultMode', 'no-storage');
        }, 'optout'],
        [undefined, (pa) => {
            pa.privacy.setMode('no-consent');
            pa.setConfiguration('privacyDefaultMode', 'exempt');
        }, 'exempt'],
        [undefined, (pa) => {
            pa.privacy.setMode('no-storage');
            pa.setConfiguration('privacyDefaultMode', 'exempt');
        }, 'exempt'],
        [undefined, (pa) => {
            pa.privacy.createMode('c1', true);
            pa.privacy.setMode('c1');
            pa.setConfiguration('privacyDefaultMode', 'optout');
        }, 'c1'],
        [undefined, (pa) => {
            pa.privacy.setMode('no-consent');
            pa.setConfiguration('privacyDefaultMode', 'bogus');
        }, 'no-consent'],
        [undefined, (pa) => {
            pa.privacy.setMode('optout');
            pa.privacy.setMode('optin');
            pa.setConfiguration('privacyDefaultMode', 'exempt');
        }, 'optin'],
        [undefined, (pa) => {
            pa.privacy.setMode('no-storage');
            pa.privacy.setMode('bogus');
            pa.setConfiguration('privacyDefaultMode', 'exempt');
        }, 'exempt'],
        [undefined, (pa) => {
            pa.privacy.setMode('exempt');
            window.pdl = { requireConsent: 'v2' };
            pa.consent.setMode('opt-out');
            pa.setConfiguration('privacyDefaultMode', 'optout');
        }, 'exempt'],
        [{ privacyDefaultMode: 'exempt' }, () => {}, 'exempt'],
        // with the consent modes, init() does nothing
        [{ consentDefaultMode: 'essential', privacyDefaultMode: 'exempt' }, () => {}, ''],
        [{ consentDefaultMode: 'essential' }, (pa) => {
            pa.privacy.setMode('optout');
            pa.setConfiguration('privacyDefaultMode', 'exempt');
        }, 'optout'],
    ];
    rows.forEach(([pac, calls, expected], index) => {
        if (pac !== undefined) {
            window._pac = pac;
        }
        runRedirect();
        const { pa } = window;
        calls(pa);
        assert.strictEqual(pa.privacy.init(), undefined, `init() returns nothing, row ${index}`);
        assert.strictEqual(pa.privacy.getMode(), expected, `row ${index}`);
        clearGlobalProps('pa', 'pianoAnalytics', '_paq', '_pac', 'pdl');
    });
    window.pdl = { requireConsent: 'v2' };
    runRedirect();
    window.pa.privacy.init();
    assert.strictEqual(window.pa.privacy.getMode(), '', 'init() with pdl.requireConsent');
});

test('Sets only the defined privacy modes, and creates modes, as the SDK', (assert) => {
    runRedirect();
    const { pa } = window;
    // observed with the SDK 6.18.1
    assert.strictEqual(pa.privacy.getModeMetadata(), pa.privacy.modes.optin.properties.include, 'metadata of the mode');
    assert.deepEqual(
        pa.privacy.getModeMetadata(),
        { visitor_privacy_consent: true, visitor_privacy_mode: 'optin' },
        'metadata of optin',
    );
    ['bogus', '', 5, undefined, null].forEach((mode) => {
        assert.strictEqual(pa.privacy.setMode(mode), undefined, `setMode(${String(mode)}) returns nothing`);
        assert.strictEqual(pa.privacy.getMode(), 'optin', `undefined mode ${String(mode)} is ignored`);
    });
    // Deviations of the mock: the SDK selects its `*` template, and throws for names of `Object.prototype`,
    // e.g. `constructor`, while the mock ignores them, as only own entries of `modes` are modes.
    ['*', 'constructor', 'hasOwnProperty', '__proto__'].forEach((mode) => {
        assert.strictEqual(pa.privacy.setMode(mode), undefined, `setMode(${String(mode)}) returns nothing`);
        assert.strictEqual(pa.privacy.getMode(), 'optin', `${String(mode)} is not a mode of the mock`);
    });
    pa.privacy.setMode('optout');
    assert.deepEqual(
        pa.privacy.getModeMetadata(),
        { visitor_privacy_consent: false, visitor_privacy_mode: 'optout' },
        'metadata of optout',
    );
    assert.strictEqual(pa.privacy.createMode('custom', true), undefined, 'createMode() returns nothing');
    pa.privacy.setMode('custom');
    assert.deepEqual(
        [pa.privacy.getMode(), pa.privacy.getModeMetadata()],
        ['custom', { visitor_privacy_consent: true, visitor_privacy_mode: 'custom' }],
        'mode created by the page',
    );
    // an existing mode is not replaced
    const { optin } = pa.privacy.modes;
    pa.privacy.createMode('optin', false);
    pa.privacy.createMode('custom', false);
    pa.privacy.setMode('optin');
    assert.strictEqual(pa.privacy.modes.optin, optin, 'optin is kept');
    assert.true(pa.privacy.modes.custom.properties.include.visitor_privacy_consent, 'created mode is kept');
    assert.deepEqual(
        pa.privacy.getModeMetadata(),
        { visitor_privacy_consent: true, visitor_privacy_mode: 'optin' },
        'metadata of optin is kept',
    );
    pa.privacy.setMode('optin');
    // unlike by the SDK, which creates the mode `5`
    pa.privacy.createMode(5, true);
    assert.false(
        Object.prototype.hasOwnProperty.call(pa.privacy.modes, '5'),
        'name which is not a string, unlike by the SDK',
    );
    // unlike by the SDK, which throws, no metadata without a mode, or for an entry replaced by the page
    pa.privacy.modes.optin = null;
    assert.deepEqual(pa.privacy.getModeMetadata(), {}, 'entry replaced by the page');
    pa.privacy.currentMode = 'x';
    assert.strictEqual(pa.privacy.getMode(), 'x', 'current mode set by the page');
    assert.deepEqual(pa.privacy.getModeMetadata(), {}, 'mode which is not defined');
    pa.privacy.modes = null;
    pa.privacy.setMode('optout');
    pa.privacy.createMode('other', true);
    assert.strictEqual(pa.privacy.getMode(), 'x', 'modes replaced by the page');

    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    window.pdl = { requireConsent: 'v2' };
    runRedirect();
    assert.deepEqual(window.pa.privacy.getModeMetadata(), {}, 'no metadata with the consent modes');
});

test('Sets only the consent modes, while they are enabled, as the SDK', (assert) => {
    // observed with the SDK 6.18.1
    window.pdl = { requireConsent: 'v2' };
    runRedirect();
    const { pa } = window;
    [
        ['essential', 'essential'],
        ['opt-out', 'opt-out'],
        ['custom', 'custom'],
        ['bogus', 'custom'],
        [5, 'custom'],
        ['OPT-OUT', 'custom'],
        ['optout', 'custom'],
        ['not-acquired', 'custom'],
        ['opt-in', 'opt-in'],
    ].forEach((step) => {
        assert.strictEqual(pa.consent.setMode(step[0]), undefined, `setMode(${String(step[0])}) returns nothing`);
        assert.strictEqual(pa.consent.getMode(), step[1], `after setMode(${String(step[0])})`);
    });
    pa.consent.setMode('custom');
    pa.consent.setMode();
    assert.strictEqual(pa.consent.getMode(), 'custom', 'after setMode() without a mode');

    // a mode is kept while the consent modes are disabled, but not set then, and cleared
    pa.consent.setMode('essential');
    window.pdl.requireConsent = false;
    assert.strictEqual(pa.consent.getMode(), 'essential', 'mode is kept when they are disabled');
    window.pdl.requireConsent = 'v2';
    assert.strictEqual(pa.consent.getMode(), 'essential', 'and when they are enabled again');
    window.pdl.requireConsent = false;
    pa.consent.setMode('opt-out');
    assert.strictEqual(pa.consent.getMode(), 'opt-in', 'setMode() clears the mode while they are disabled');
    window.pdl.requireConsent = 'v2';
    assert.strictEqual(pa.consent.getMode(), 'opt-in', 'and it stays cleared');
    pa.consent.setMode('opt-out');
    assert.strictEqual(pa.consent.getMode(), 'opt-out', 'mode is set when they are enabled again');
    window.pdl.requireConsent = false;
    pa.consent.setMode('bogus');
    window.pdl.requireConsent = 'v2';
    assert.strictEqual(pa.consent.getMode(), 'opt-in', 'also an undefined mode clears it while they are disabled');
    pa.consent.setMode('essential');
    window.pdl = {};
    pa.consent.setMode('opt-out');
    assert.strictEqual(pa.consent.getMode(), 'opt-in', 'pdl replaced by the page');

    // the page enables them after the SDK has loaded, e.g. tarteaucitron on toureiffel.paris
    clearGlobalProps('pa', 'pianoAnalytics', '_paq', 'pdl');
    runRedirect();
    window.pa.consent.setMode('essential');
    assert.strictEqual(window.pa.consent.getMode(), 'opt-in', 'without pdl');
    window.pdl = { requireConsent: 'v2', consent: { products: ['PA'], defaultPreset: { PA: 'opt-out' } } };
    assert.deepEqual(
        [window.pa.privacy.getMode(), window.pa.consent.getMode()],
        ['optin', 'opt-in'],
        'pdl set later changes no mode',
    );
    window.pa.consent.setMode('essential');
    assert.strictEqual(window.pa.consent.getMode(), 'essential', 'mode set after pdl.requireConsent');
    clearGlobalProps('pdl');
    window.pa.consent.setMode('bogus');
    assert.strictEqual(window.pa.consent.getMode(), 'opt-in', 'pdl removed by the page');

    // with consentDefaultMode and an explicit pdl.requireConsent, which the page may turn off
    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    window.pdl = { requireConsent: 'v2' };
    window._pac = { consentDefaultMode: 'essential' };
    runRedirect();
    window.pa.consent.setMode('opt-out');
    window.pdl.requireConsent = false;
    assert.strictEqual(window.pa.consent.getMode(), 'opt-out', 'mode is kept when it is turned off');
    window.pa.consent.setMode('custom');
    assert.strictEqual(window.pa.consent.getMode(), 'essential', 'default after setMode() while it is off');
    window.pdl.requireConsent = 'v2';
    window.pa.consent.setMode('custom');
    assert.strictEqual(window.pa.consent.getMode(), 'custom', 'mode set while it is on');

    // with consentDefaultMode and without pdl.requireConsent, which the SDK sets itself
    clearGlobalProps('pa', 'pianoAnalytics', '_paq', 'pdl');
    window._pac = { consentDefaultMode: 'essential' };
    runRedirect();
    window.pa.consent.setMode('opt-out');
    assert.strictEqual(window.pa.consent.getMode(), 'opt-out', 'consentDefaultMode without pdl');
    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    window.pdl = {};
    runRedirect();
    window.pa.consent.setMode('opt-out');
    assert.strictEqual(window.pa.consent.getMode(), 'opt-out', 'consentDefaultMode with pdl without requireConsent');
    assert.strictEqual(window.pdl.requireConsent, undefined, 'pdl is not changed, unlike by the SDK');
    // unlike by the SDK, which then sets no mode, the mock cannot tell that the page turns it off
    window.pdl.requireConsent = false;
    window.pa.consent.setMode('opt-in');
    assert.strictEqual(window.pa.consent.getMode(), 'opt-in', 'turned off by the page, unlike by the SDK');
});

test('The configuration of pdl is read once, and its getters which throw are ignored', (assert) => {
    // unlike by the SDK, which then throws before it installs its global, and reads pdl.consent
    // without requireConsent as well, the read counts and the recovery are guarantees of the mock
    let consentReads = 0;
    window.pdl = {
        requireConsent: true,
        get consent() {
            consentReads += 1;
            throw new Error('getter of the page');
        },
    };
    window._pac = { consentDefaultMode: 'essential' };
    runRedirect();
    assert.deepEqual(
        [window.pa.privacy.getMode(), window.pa.consent.getMode()],
        ['', 'essential'],
        'consent modes with the configured default',
    );
    assert.strictEqual(consentReads, 1, 'consent is read once');

    clearGlobalProps('pa', 'pianoAnalytics', '_paq', '_pac', 'pdl');
    const throwingPreset = {
        requireConsent: 'v2',
        consent: {
            products: ['PA'],
            defaultPreset: {
                get PA() {
                    throw new Error('getter of the page');
                },
            },
        },
    };
    window.pdl = throwingPreset;
    runRedirect();
    assert.deepEqual(
        [window.pa.privacy.getMode(), window.pa.consent.getMode()],
        ['', 'opt-in'],
        'consent modes with the default if the preset cannot be read',
    );
    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    window._pac = { consentDefaultMode: 'essential' };
    runRedirect();
    assert.deepEqual(
        [window.pa.privacy.getMode(), window.pa.consent.getMode()],
        ['', 'essential'],
        'consent modes with the configured default if the preset cannot be read',
    );
    clearGlobalProps('_pac');

    clearGlobalProps('pa', 'pianoAnalytics', '_paq', 'pdl');
    let nestedReads = 0;
    const pdlWithoutConsent = {
        requireConsent: false,
        get consent() {
            nestedReads += 1;
            return { products: ['PA'], defaultPreset: { PA: 'essential' } };
        },
    };
    window.pdl = pdlWithoutConsent;
    runRedirect();
    assert.deepEqual(
        [window.pa.privacy.getMode(), window.pa.consent.getMode()],
        ['optin', 'opt-in'],
        'privacy modes without requireConsent',
    );
    assert.strictEqual(nestedReads, 0, 'consent is not read without requireConsent, unlike by the SDK');
    clearGlobalProps('pa', 'pianoAnalytics', '_paq');
    window._pac = { consentDefaultMode: 'essential' };
    runRedirect();
    assert.strictEqual(nestedReads, 0, 'consent is not read with consentDefaultMode');
    clearGlobalProps('_pac');

    clearGlobalProps('pa', 'pianoAnalytics', '_paq', 'pdl');
    Object.defineProperty(window, 'pdl', {
        configurable: true,
        get() {
            throw new Error('getter of the page');
        },
    });
    runRedirect();
    assert.deepEqual(
        [window.pa.privacy.getMode(), window.pa.consent.getMode()],
        ['optin', 'opt-in'],
        'pdl which cannot be read',
    );
    window.pa.consent.setMode('essential');
    assert.strictEqual(window.pa.consent.getMode(), 'opt-in', 'no consent mode is set then');
});

test('A later run keeps the modes of the object of the queue, and a queue of its own gets its own', (assert) => {
    // e.g. the scriptlet at document start, and then the redirect resource with the configuration of the page;
    // unlike by the SDK, whose later run on the same queue creates another object with its default modes,
    // as documented
    window._paq = [];
    runRedirect();
    const first = window.pa;
    first.privacy.setMode('optout');
    window._pac = { privacyDefaultMode: 'exempt', consentDefaultMode: 'essential' };
    window.pdl = { requireConsent: 'v2', consent: { defaultPreset: { PA: 'opt-out' } } };
    runRedirect();
    assert.strictEqual(window.pa, first, 'object of the queue is kept');
    assert.deepEqual([first.privacy.getMode(), first.consent.getMode()], ['optout', 'opt-in'], 'its modes are kept');
    assert.strictEqual(first.getConfiguration('privacyDefaultMode'), 'exempt', 'new default privacy mode is set');
    assert.strictEqual(first.getConfiguration('consentDefaultMode'), 'essential', 'new default consent mode is set');
    // as the SDK after setConfiguration(): the stored mode is applied
    first.privacy.init();
    assert.strictEqual(first.privacy.getMode(), 'optout', 'init() applies the stored mode');

    // a default which the page has set is kept
    clearGlobalProps('pa', 'pianoAnalytics', '_paq', '_pac', 'pdl');
    window._paq = [['setConfiguration', 'privacyDefaultMode', 'optout']];
    runRedirect();
    window._pac = { privacyDefaultMode: 'exempt' };
    runRedirect();
    assert.strictEqual(window.pa.getConfiguration('privacyDefaultMode'), 'optout', 'default set by the page is kept');

    // a queue which the page has replaced gets its own object and modes
    window._paq = [];
    window._pac = { privacyDefaultMode: 'exempt', globalVarName: 'otherPA' };
    runRedirect();
    const other = window.otherPA;
    assert.notStrictEqual(other, window.pa, 'object of the replaced queue');
    // unlike by the SDK, which applies the privacy mode it has stored on the page (its `pa_privacy` cookie),
    // the object of a replaced queue starts with the default of its run, a behaviour of the mock
    assert.strictEqual(other.privacy.getMode(), 'exempt', 'with the default of its run, unlike by the SDK');
    assert.strictEqual(window.pa.privacy.getMode(), 'optin', 'other object keeps its mode');
    clearGlobalProps('otherPA');
});
