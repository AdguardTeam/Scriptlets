/* eslint-disable no-underscore-dangle */
import { clearGlobalProps, getRedirectsInstance, runScriptlet } from '../helpers';

const { test, module } = QUnit;
const name = 'piano-analytics';

let redirects;

const before = async () => {
    redirects = await getRedirectsInstance();
};

const beforeEach = () => {
    window.__debug = () => {
        window.hit = 'FIRED';
    };
};

const afterEach = () => {
    clearGlobalProps('hit', '__debug', 'pa', 'pianoAnalytics', '_paq', '_pac', 'pdl');
};

module(name, { before, beforeEach, afterEach });

/**
 * Adds a script with `data-config`, whose content is blocked, or is the redirect resource.
 *
 * @param {object} config configuration of the page
 * @param {boolean} isRedirected whether the script is redirected
 */
const addPageScript = (config, isRedirected) => {
    const script = document.createElement('script');
    script.dataset.config = JSON.stringify(config);
    if (isRedirected) {
        script.textContent = redirects.getRedirect(name).content;
    }
    document.body.appendChild(script);
    script.remove();
};

test('Installs the API, which the page then uses', (assert) => {
    runScriptlet(name);
    assert.strictEqual(window.hit, 'FIRED', 'hit function fired');

    // as the page code of campusfrance.org after the blocked SDK
    const { pa } = window;
    pa.setConfigurations({ site: 1, collectDomain: 'https://log.xiti.com' });
    pa.setProperties({ page_type: 'catalog' });
    pa.sendEvent('page.display', { page: 'catalog' });
    window._paq = window._paq || [];
    window._paq.push(['privacy.setMode', 'exempt']);
    assert.strictEqual(pa.privacy.getMode(), 'exempt', 'queue pushed after the scriptlet is run');
});

test('Is not applied twice', (assert) => {
    runScriptlet(name);
    const first = window.pa;
    clearGlobalProps('hit');
    runScriptlet(name);
    assert.strictEqual(window.pa, first, 'second run keeps the first mock');
    assert.strictEqual(window.hit, undefined, 'hit function not fired again');
});

test('The default modes which the page configures after the scriptlet are not applied', (assert) => {
    runScriptlet(name);
    // e.g. the configuration of the page after document start
    window._pac = { privacyDefaultMode: 'exempt' };
    window.pdl = { requireConsent: 'v2', consent: { products: ['PA'], defaultPreset: { PA: 'opt-out' } } };
    const { pa } = window;
    assert.deepEqual([pa.privacy.getMode(), pa.consent.getMode()], ['optin', 'opt-in'], 'modes of the scriptlet');
    // as the SDK if the page sets pdl after it has loaded: the consent mode is set then
    pa.consent.setMode('essential');
    assert.strictEqual(pa.consent.getMode(), 'essential', 'consent mode with pdl.requireConsent of the page');
});

test('The consent modes enabled only by consentDefaultMode after the scriptlet are not enabled', (assert) => {
    runScriptlet(name);
    // the script of the page, blocked, which enables the consent modes only by its configuration
    addPageScript({ consentDefaultMode: 'essential' }, false);
    const { pa } = window;
    pa.consent.setMode('opt-out');
    assert.strictEqual(pa.consent.getMode(), 'opt-in', 'unlike by the SDK, the consent mode is not set');
});

test('The redirect resource after the scriptlet keeps its object and modes', (assert) => {
    runScriptlet(name);
    const first = window.pa;
    // the script of the page, redirected, with the configuration of the page
    addPageScript({ privacyDefaultMode: 'exempt', consentDefaultMode: 'essential' }, true);
    assert.strictEqual(window.pa, first, 'object of the scriptlet is kept');
    assert.strictEqual(first.getConfiguration('privacyDefaultMode'), 'exempt', 'new configuration is set');
    assert.strictEqual(first.getConfiguration('consentDefaultMode'), 'essential', 'new consent default is set');
    assert.deepEqual([first.privacy.getMode(), first.consent.getMode()], ['optin', 'opt-in'], 'modes are kept');
    first.consent.setMode('opt-out');
    assert.strictEqual(first.consent.getMode(), 'opt-in', 'consent modes are not enabled');
});
