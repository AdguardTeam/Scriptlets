import { clearGlobalProps, getRedirectsInstance, evalWrapper } from '../helpers';

const { test, module } = QUnit;
const name = 'googletagservices-gpt';

const changingProps = ['googletag'];

const afterEach = () => {
    clearGlobalProps(...changingProps);
};

let redirects;
const before = async () => {
    redirects = await getRedirectsInstance();
};

module(name, { afterEach, before });

const companionAdsService = {
    addEventListener: null,
    enableSyncLoading: null,
    setRefreshUnfilledSlots: null,
};
const contentService = {
    addEventListener: null,
    setContent: null,
};

test('Checking if alias name works', (assert) => {
    const codeByAdgParams = redirects.getRedirect(name).content;
    const codeByUboParams = redirects.getRedirect('ubo-googletagservices_gpt.js').content;

    assert.strictEqual(codeByAdgParams, codeByUboParams, 'ubo name - ok');
});

test('AdGuard Syntax', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);

    assert.ok(window.googletag, 'window.googletag have been created');
    assert.equal(window.googletag.apiReady, true, 'apiReady');
    assert.notDeepEqual(window.googletag.companionAds(), companionAdsService, 'companionAds() returns the mocked data');
    assert.notDeepEqual(window.googletag.content(), contentService, 'content() returns the mocked data');

    const mockedPubads = window.googletag.pubads();
    assert.ok(mockedPubads, 'pubads() returns data');
    assert.strictEqual(mockedPubads.display(), undefined, 'pubads().display() is mocked');
    assert.strictEqual(typeof mockedPubads.enableLazyLoad, 'function', 'pubads().enableLazyLoad() is function');
    assert.strictEqual(mockedPubads.enableLazyLoad(), undefined, 'pubads().enableLazyLoad() is mocked');
    assert.strictEqual(typeof mockedPubads.getTargeting, 'function', 'pubads().getTargeting() is function');
    assert.ok(mockedPubads.getTargeting() instanceof Array, 'pubads().getTargeting() returns array');
    assert.strictEqual(mockedPubads.getTargeting().length, 0, 'pubads().getTargeting() is mocked');
    assert.false(mockedPubads.isInitialLoadDisabled(), 'pubads().isInitialLoadDisabled() returns false');
});

test('Test Slot', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);

    assert.ok(window.googletag, 'window.googletag have been created');
    assert.strictEqual(typeof window.googletag.defineSlot(), 'object', 'Slot has been mocked');

    const optDiv = 3;

    const slot = window.googletag.defineSlot('1', 2, optDiv);
    assert.strictEqual(slot.getAdUnitPath(), '1', '.getAdUnitPath() has been mocked.');
    assert.strictEqual(slot.getDomId(), optDiv, 'getDomId has been mocked.');
    assert.strictEqual(slot.getAttributeKeys().length, 0, '.getAttributeKeys() has been mocked.');

    const sizes = slot.getSizes()[0];
    assert.strictEqual(sizes.getHeight(), 2, '.getSizes() has been mocked.');
    assert.strictEqual(sizes.getWidth(), 2, '.getSizes() has been mocked.');

    assert.strictEqual(typeof slot.addService(), 'object', '.addService() has been mocked.');
});

test('Test recreateIframeForSlot', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);

    assert.ok(window.googletag, 'window.googletag have been created');
    assert.strictEqual(typeof window.googletag.defineSlot(), 'object', 'Slot has been mocked');

    const slotId = 'slotId';
    const container = document.createElement('div');
    container.id = slotId;
    document.body.append(container);

    window.googletag.defineSlot('', '', slotId);
    window.googletag.display(slotId);

    const iframe = document.querySelector(`#${slotId} > iframe`);
    assert.ok(iframe instanceof HTMLIFrameElement, 'container was created');

    const srcdoc = '<body></body>';
    const mockStyle = 'position: absolute; width: 0px; height: 0px; left: 0px; right: 0px; z-index: -1; border: 0px;';
    assert.strictEqual(iframe.getAttribute('srcdoc'), srcdoc, 'srcdoc was mocked');
    assert.strictEqual(iframe.getAttribute('style'), mockStyle, 'slot was hidden by style attr');
    assert.strictEqual(iframe.getAttribute('width'), '0', 'slot was hidden by width attr');
    assert.strictEqual(iframe.getAttribute('height'), '0', 'slot was hidden by height attr');

    // https://github.com/AdguardTeam/Scriptlets/issues/259
    assert.ok(iframe.getAttribute('data-load-complete'), 'attr was mocked');
    assert.ok(iframe.getAttribute('data-google-container-id'), 'attr was mocked');
    assert.strictEqual(iframe.getAttribute('sandbox'), '', 'attr was mocked');
});

test('Test updateTargetingFromMap', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);

    assert.ok(window.googletag, 'window.googletag have been created');
    assert.strictEqual(typeof window.googletag.defineSlot(), 'object', 'Slot has been mocked');

    const slot = window.googletag.defineSlot('/1234567/sports', [160, 600], 'div');

    // https://github.com/AdguardTeam/Scriptlets/issues/293
    slot.updateTargetingFromMap({
        color: 'red',
        interests: ['sports', 'music', 'movies'],
    });

    assert.strictEqual(
        slot.getTargeting('color')[0],
        'red',
        '.getTargeting() has been mocked - color[0] = red.',
    );
    assert.strictEqual(
        slot.getTargeting('interests')[0],
        'sports',
        '.getTargeting() has been mocked - interests[0] = sports.',
    );
    assert.strictEqual(
        slot.getTargeting('interests')[1],
        'music',
        '.getTargeting() has been mocked - interests[1] = music.',
    );
});

test('Test setPrivacySettings', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);

    const setPrivacySettings = window.googletag.pubads().setPrivacySettings({});
    assert.ok(window.googletag, 'window.googletag have been created');
    assert.strictEqual(typeof setPrivacySettings, 'object', 'setPrivacySettings has been mocked');
});

test('Test slot setConfig and getConfig', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);

    const slot = window.googletag.defineSlot('/1234567/sports', [160, 600], 'slot-config-div');
    slot.setConfig({
        clickUrl: 'https://example.com/click',
        customKey: 'custom-value',
        targeting: {
            category: 'sports',
            tags: ['a', ['b', 'c']],
        },
    });

    const config = slot.getConfig(['clickUrl', 'customKey', 'targeting']);

    assert.ok(Object.isFrozen(config), 'slot.getConfig() returns a frozen object');
    assert.strictEqual(config.clickUrl, 'https://example.com/click', 'clickUrl from setConfig is stored');
    assert.strictEqual(config.customKey, 'custom-value', 'custom key from setConfig is stored');
    assert.ok(config.targeting instanceof Map, 'targeting is stored as Map');
    assert.strictEqual(config.targeting.get('category')[0], 'sports', 'targeting string value is converted to array');
    assert.strictEqual(config.targeting.get('tags')[2], 'c', 'nested targeting arrays are flattened');
});

test('Test googletag setConfig and getConfig', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);

    window.googletag.setConfig({
        customKey: 'global-value',
        disableInitialLoad: true,
        targeting: {
            placement: 'homepage',
            audiences: ['sports', 'news'],
        },
    });

    const config = window.googletag.getConfig(['customKey', 'disableInitialLoad', 'targeting']);
    const slot = window.googletag.defineSlot('/1234567/sports', [160, 600], 'global-config-div');

    assert.ok(Object.isFrozen(config), 'googletag.getConfig() returns a frozen object');
    assert.strictEqual(config.customKey, 'global-value', 'custom value is stored in googletag config');
    assert.true(config.disableInitialLoad, 'disableInitialLoad from setConfig is stored');
    assert.ok(config.targeting instanceof Map, 'global targeting is stored as Map');
    assert.strictEqual(slot.getTargeting('placement')[0], 'homepage', 'slot reads global targeting key');
    assert.strictEqual(slot.getTargeting('audiences')[1], 'news', 'slot reads global targeting array');
});

test('Test pubads disableInitialLoad state', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);

    const pubads = window.googletag.pubads();

    assert.false(pubads.isInitialLoadDisabled(), 'initial load is enabled by default');
    assert.strictEqual(pubads.disableInitialLoad(), undefined, 'disableInitialLoad() returns nothing');
    assert.true(pubads.isInitialLoadDisabled(), 'disableInitialLoad() sets initial-load state to disabled');

    window.googletag.setConfig({ disableInitialLoad: 0 });
    assert.false(pubads.isInitialLoadDisabled(), 'disableInitialLoad state is boolean-coerced by setConfig()');
});

/**
 * Own keys and values of `googletag.enums` of GPT m202612070101 (the same in 202612040101), in the order of
 * `Object.entries()`, which lists the numeric keys first.
 */
const GPT_ENUMS = {
    OutOfPageFormat: [
        ['2', 'TOP_ANCHOR'],
        ['3', 'BOTTOM_ANCHOR'],
        ['4', 'REWARDED'],
        ['5', 'INTERSTITIAL'],
        ['6', 'AD_INTENTS'],
        ['7', 'GAME_MANUAL_INTERSTITIAL'],
        ['8', 'LEFT_SIDE_RAIL'],
        ['9', 'RIGHT_SIDE_RAIL'],
        ['10', 'CONTENT_OVERLAY'],
        ['13', 'MANAGED_REWARDED'],
        ['REWARDED', 4],
        ['TOP_ANCHOR', 2],
        ['BOTTOM_ANCHOR', 3],
        ['INTERSTITIAL', 5],
        ['GAME_MANUAL_INTERSTITIAL', 7],
        ['LEFT_SIDE_RAIL', 8],
        ['RIGHT_SIDE_RAIL', 9],
        ['AD_INTENTS', 6],
        ['CONTENT_OVERLAY', 10],
        ['MANAGED_REWARDED', 13],
    ],
    TrafficSource: [
        ['1', 'PURCHASED'],
        ['2', 'ORGANIC'],
        ['PURCHASED', 1],
        ['ORGANIC', 2],
    ],
    TagForAgeTreatment: [
        ['0', 'UNSPECIFIED'],
        ['1', 'CHILD'],
        ['2', 'TEEN'],
        ['UNSPECIFIED', 0],
        ['CHILD', 1],
        ['TEEN', 2],
    ],
};

test('googletag.enums and googletag._loaded_ are set as by GPT', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);

    const { googletag } = window;
    // eslint-disable-next-line no-underscore-dangle
    assert.strictEqual(googletag._loaded_, true, '_loaded_ is true');
    assert.deepEqual(Object.keys(googletag.enums), Object.keys(GPT_ENUMS), 'enums has the enums of GPT in its order');
    Object.keys(GPT_ENUMS).forEach((enumName) => {
        assert.deepEqual(
            Object.entries(googletag.enums[enumName]),
            GPT_ENUMS[enumName],
            `${enumName} has the keys and values of GPT in its order`,
        );
    });
    assert.strictEqual(googletag.enums.OutOfPageFormat.REWARDED, 4, 'REWARDED is 4');
    assert.strictEqual(googletag.enums.OutOfPageFormat[4], 'REWARDED', '4 is REWARDED');
});

test('Checks of zeta-ai.io do not detect the mock', (assert) => {
    const detected = [];
    const detect = (reason) => {
        detected.push(reason);
    };
    const seenInCallbacks = [];
    const page = { cmd: [] };
    window.googletag = page;

    // Site code from AdguardTeam/Scriptlets#591 (zeta-ai.io):
    // window.googletag?.cmd?.push(() => { window.googletag.enums || detect('surrogate') });
    // window.googletag?._loaded_ === true || detect('gpt_noop');
    window.googletag?.cmd?.push(() => {
        // eslint-disable-next-line no-underscore-dangle
        seenInCallbacks.push(['queued', typeof window.googletag.enums, window.googletag._loaded_]);
        // eslint-disable-next-line no-unused-expressions
        window.googletag.enums || detect('surrogate');
    });

    evalWrapper(redirects.getRedirect(name).content);

    window.googletag?.cmd?.push(() => {
        // eslint-disable-next-line no-underscore-dangle
        seenInCallbacks.push(['pushed', typeof window.googletag.enums, window.googletag._loaded_]);
        // eslint-disable-next-line no-unused-expressions
        window.googletag.enums || detect('surrogate');
    });
    // eslint-disable-next-line no-underscore-dangle, no-unused-expressions
    window.googletag?._loaded_ === true || detect('gpt_noop');

    assert.strictEqual(window.googletag, page, 'googletag of the page is reused');
    assert.deepEqual(
        seenInCallbacks,
        [['queued', 'object', true], ['pushed', 'object', true]],
        'callbacks queued before and pushed after the mock see enums and _loaded_',
    );
    assert.deepEqual(detected, [], 'neither surrogate nor gpt_noop is detected');
});

test('defineOutOfPageSlot() with a format of OutOfPageFormat', (assert) => {
    const steps = [];
    window.googletag = { cmd: [] };
    window.googletag.cmd.push(() => {
        const { googletag } = window;
        const slot = googletag.defineOutOfPageSlot('/1234567/rewarded', googletag.enums.OutOfPageFormat.REWARDED);
        steps.push(['defined', typeof slot]);
        slot.addService(googletag.pubads());
        googletag.enableServices();
        googletag.display(slot);
        steps.push(['displayed']);
    });
    window.googletag.cmd.push(() => {
        steps.push(['next command']);
    });

    evalWrapper(redirects.getRedirect(name).content);

    assert.deepEqual(
        steps,
        [['defined', 'object'], ['displayed'], ['next command']],
        'the command runs to the end and the next one runs',
    );
});

/**
 * Runs the `set-constant` rule of `googletag._loaded_` and the mock after it,
 * and checks that the queue is run and the value of the rule is kept.
 *
 * @param {object} assert QUnit assert.
 * @param {boolean} hasPageStub Whether the page creates `googletag` before the rule is run.
 */
const checkSetConstantLoaded = (assert, hasPageStub) => {
    let ran = false;
    if (hasPageStub) {
        window.googletag = { cmd: [] };
    }
    evalWrapper(window.scriptlets.invoke({ name: 'set-constant', args: ['googletag._loaded_', 'true'] }));
    window.googletag = window.googletag || { cmd: [] };
    window.googletag.cmd.push(() => {
        ran = true;
    });

    evalWrapper(redirects.getRedirect(name).content);

    assert.true(ran, 'the queued command is run');
    // eslint-disable-next-line no-underscore-dangle
    assert.strictEqual(window.googletag._loaded_, true, '_loaded_ is true');
    assert.strictEqual(typeof window.googletag.enums, 'object', 'enums is set');

    clearGlobalProps('googletag');
    assert.strictEqual(
        Object.getOwnPropertyDescriptor(window, 'googletag'),
        undefined,
        'googletag is removed, also if the rule has trapped it, so that next tests are not affected',
    );
};

// zeta-ai.io#%#//scriptlet('set-constant', 'googletag._loaded_', 'true')
// from AdGuard Base filter (https://filters.adtidy.org/extension/chromium/filters/2.txt),
// and the same rule for other sites, e.g. exceldestek.com in AdGuard Popups filter
// (https://filters.adtidy.org/extension/chromium/filters/19.txt) and AdGuard Annoyances filter (14.txt)
test('set-constant googletag._loaded_ before the mock, googletag created by the page first', (assert) => {
    checkSetConstantLoaded(assert, true);
});

test('set-constant googletag._loaded_ before the mock, googletag created by the page later', (assert) => {
    checkSetConstantLoaded(assert, false);
});
