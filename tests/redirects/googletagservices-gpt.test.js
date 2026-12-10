import {
    clearGlobalProps,
    getRedirectsInstance,
    evalWrapper,
    sleep,
    stubReadyState,
} from '../helpers';

const { test, module } = QUnit;
const name = 'googletagservices-gpt';

const changingProps = ['googletag', '__debug'];

const addedElements = [];

/**
 * Adds a `div` with the given id to the document, which is removed after the test.
 *
 * @param {string} id Id of the element.
 * @returns {HTMLDivElement} The element.
 */
const addElement = (id) => {
    const element = document.createElement('div');
    element.id = id;
    document.body.append(element);
    addedElements.push(element);
    return element;
};

const afterEach = () => {
    clearGlobalProps(...changingProps);
    while (addedElements.length) {
        addedElements.pop().remove();
    }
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

const OUT_OF_PAGE_FORMATS = [
    'TOP_ANCHOR',
    'BOTTOM_ANCHOR',
    'INTERSTITIAL',
    'GAME_MANUAL_INTERSTITIAL',
    'LEFT_SIDE_RAIL',
    'RIGHT_SIDE_RAIL',
    'AD_INTENTS',
    'CONTENT_OVERLAY',
    'MANAGED_REWARDED',
];

test('defineOutOfPageSlot() returns null for an invalid ad unit path and registers nothing', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    addElement('ad');

    assert.strictEqual(googletag.defineOutOfPageSlot('', 'ad'), null, 'empty path gives null');
    assert.strictEqual(googletag.defineOutOfPageSlot(123, 'ad'), null, 'path which is not a string gives null');
    assert.strictEqual(googletag.defineOutOfPageSlot(), null, 'no arguments give null');

    const slot = googletag.defineOutOfPageSlot('/1234567/sports', 'ad');
    assert.notStrictEqual(slot, null, 'the element has no slot after the rejected calls');
    assert.strictEqual(slot?.getSlotElementId(), 'ad', 'the slot is of the element');
    assert.ok(document.getElementById('ad'), 'the element is kept');
});

test('defineOutOfPageSlot() returns null for a managed format and other numbers', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const path = '/1234567/formats';

    OUT_OF_PAGE_FORMATS.forEach((format) => {
        const value = googletag.enums.OutOfPageFormat[format];
        assert.strictEqual(typeof value, 'number', `${format} is a format of OutOfPageFormat`);
        assert.strictEqual(googletag.defineOutOfPageSlot(path, value), null, `${format} gives null`);
    });
    [0, 99, NaN].forEach((value) => {
        assert.strictEqual(googletag.defineOutOfPageSlot(path, value), null, `${value} gives null`);
    });

    const slot = googletag.defineOutOfPageSlot(path);
    assert.strictEqual(
        slot?.getSlotElementId(),
        `gpt_unit_${path}_0`,
        'no slot number of the path is used by the rejected calls',
    );
});

test('defineOutOfPageSlot() returns null for true, a plain object and a DOM element', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const path = '/1234567/values';
    const element = addElement('element');

    assert.strictEqual(googletag.defineOutOfPageSlot(path, true), null, 'true gives null');
    assert.strictEqual(googletag.defineOutOfPageSlot(path, {}), null, 'object gives null');
    assert.strictEqual(googletag.defineOutOfPageSlot(path, element), null, 'element gives null');

    const slot = googletag.defineOutOfPageSlot(path);
    assert.strictEqual(slot?.getSlotElementId(), `gpt_unit_${path}_0`, 'nothing is registered for the path');
    assert.strictEqual(
        googletag.defineOutOfPageSlot(path, 'element')?.getSlotElementId(),
        'element',
        'nor for the element',
    );
});

test('defineOutOfPageSlot() with an element id gives a slot of the element', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;

    const first = googletag.defineOutOfPageSlot('/1234567/first', 'div-1');
    const second = googletag.defineOutOfPageSlot('/1234567/second', 'div-2');
    const numeric = googletag.defineOutOfPageSlot('/1234567/numeric', '5');

    [[first, 'div-1', '/1234567/first'], [second, 'div-2', '/1234567/second'], [numeric, '5', '/1234567/numeric']]
        .forEach(([slot, id, path]) => {
            assert.strictEqual(slot?.getSlotElementId(), id, `getSlotElementId() is ${id}`);
            assert.strictEqual(slot?.getDomId(), id, `getDomId() is ${id}`);
            assert.strictEqual(slot?.getAdUnitPath(), path, `getAdUnitPath() is ${path}`);
        });
    assert.notStrictEqual(first, second, 'different element ids give different slots');
    assert.notStrictEqual(second, numeric, 'a numeric string is an element id of another slot');
});

/**
 * Displays an out-of-page slot by `display()` and checks that its iframe is put into its element
 * and that a `slotRenderEnded` listener added before is called with the slot.
 *
 * @param {object} assert QUnit assert.
 * @param {boolean} bySlot Whether the slot is displayed by the slot, otherwise by its element id.
 */
const checkOutOfPageDisplay = (assert, bySlot) => {
    assert.timeout(1000);
    const done = assert.async();
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const element = addElement('oop-display');

    const slot = googletag.defineOutOfPageSlot('/1234567/display', 'oop-display');
    slot.addService(googletag.pubads());
    googletag.pubads().addEventListener('slotRenderEnded', (event) => {
        assert.strictEqual(event.slot, slot, 'slotRenderEnded is fired for the slot');
        done();
    });
    googletag.enableServices();
    googletag.display(bySlot ? slot : 'oop-display');

    const iframe = document.getElementById(`google_ads_iframe_${slot.getId()}`);
    assert.ok(iframe instanceof HTMLIFrameElement, 'the iframe of the slot is created');
    assert.strictEqual(iframe.parentElement, element, 'the iframe is in the element of the slot');
};

test('defineOutOfPageSlot() with an element id, displayed by the id', (assert) => {
    checkOutOfPageDisplay(assert, false);
});

test('defineOutOfPageSlot() with an element id, displayed by the slot', (assert) => {
    checkOutOfPageDisplay(assert, true);
});

// Google's sample "Display an out-of-page ad":
// https://googleads.github.io/google-publisher-tag-samples/display-out-of-page-ad/js/demo.html
test('Google\'s out-of-page sample displays the slot of its element', (assert) => {
    assert.timeout(1000);
    const done = assert.async();
    const steps = [];
    const element = addElement('out-of-page-ad');
    window.googletag = { cmd: [] };
    window.googletag.cmd.push(() => {
        const { googletag } = window;
        googletag
            .defineOutOfPageSlot('/6355419/Travel', 'out-of-page-ad')
            .addService(googletag.pubads())
            .setConfig({ targeting: { test: 'outofpage' } });
        steps.push('defined');
        googletag.pubads().addEventListener('slotRenderEnded', (event) => {
            assert.strictEqual(event.slot.getSlotElementId(), 'out-of-page-ad', 'slotRenderEnded of the slot');
            done();
        });
        googletag.enableServices();
    });
    window.googletag.cmd.push(() => {
        window.googletag.display('out-of-page-ad');
        steps.push('displayed');
    });

    evalWrapper(redirects.getRedirect(name).content);

    assert.deepEqual(steps, ['defined', 'displayed'], 'both commands run to the end');
    assert.strictEqual(
        document.getElementById('google_ads_iframe_/6355419/Travel_1')?.parentElement,
        element,
        'the iframe of the slot is in the element',
    );
});

test('defineOutOfPageSlot() without an element id generates one as GPT', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const plain = googletag.defineSlot('/1234567/plain', [300, 250]);

    const path = '/1234567/fresh';
    const generated = [
        googletag.defineOutOfPageSlot(path),
        googletag.defineOutOfPageSlot(path, undefined),
        googletag.defineOutOfPageSlot(path, null),
        googletag.defineOutOfPageSlot(path, ''),
    ];
    assert.deepEqual(
        generated.map((slot) => slot?.getSlotElementId()),
        [`gpt_unit_${path}_0`, `gpt_unit_${path}_1`, `gpt_unit_${path}_2`, `gpt_unit_${path}_3`],
        'element ids are numbered by the slots of the path',
    );
    assert.strictEqual(new Set(generated).size, generated.length, 'each call gives another slot');
    assert.notOk(generated.includes(plain), 'none of them is the slot of defineSlot() without an element id');
    assert.notOk(
        generated.includes(googletag.defineSlot('/1234567/plain2', [300, 250])),
        'defineSlot() without an element id does not give one of them',
    );

    const usedPath = '/1234567/used';
    googletag.defineSlot(usedPath, [300, 250], 'used-div');
    assert.deepEqual(
        [googletag.defineOutOfPageSlot(usedPath), googletag.defineOutOfPageSlot(usedPath)]
            .map((slot) => slot?.getSlotElementId()),
        [`gpt_unit_${usedPath}_1`, `gpt_unit_${usedPath}_2`],
        'slots defined by defineSlot() are counted',
    );
});

test('defineOutOfPageSlot() returns null for an element which already has a slot', (assert) => {
    assert.timeout(1000);
    const done = assert.async();
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    addElement('div-1');
    addElement('div-2');
    addElement('gpt_unit_/1234567/news_0');

    const first = googletag.defineOutOfPageSlot('/1234567/first', 'div-1');
    assert.strictEqual(googletag.defineOutOfPageSlot('/1234567/again', 'div-1'), null, 'second out-of-page slot');
    assert.ok(document.getElementById('div-1'), 'the element is kept');
    googletag.pubads().addEventListener('slotRenderEnded', (event) => {
        assert.strictEqual(event.slot, first, 'slotRenderEnded is fired for the first slot');
        done();
    });
    googletag.display('div-1');
    assert.strictEqual(
        document.getElementById(`google_ads_iframe_${first.getId()}`)?.parentElement,
        document.getElementById('div-1'),
        'display() of the element uses the first slot',
    );

    googletag.defineSlot('/1234567/slot', [300, 250], 'div-2');
    assert.strictEqual(googletag.defineOutOfPageSlot('/1234567/oop', 'div-2'), null, 'slot of defineSlot()');
    assert.ok(document.getElementById('div-2'), 'the element of the slot of defineSlot() is kept');

    googletag.defineSlot('/1234567/sports', [300, 250], 'gpt_unit_/1234567/news_0');
    assert.strictEqual(googletag.defineOutOfPageSlot('/1234567/news'), null, 'the generated element id is taken');
    assert.ok(document.getElementById('gpt_unit_/1234567/news_0'), 'the element of the generated id is kept');

    googletag.destroySlots();
    const again = googletag.defineOutOfPageSlot('/1234567/again', 'div-1');
    assert.notStrictEqual(again, null, 'after destroySlots() the element gets a slot');
    assert.notStrictEqual(again, first, 'it is a new slot');
    assert.strictEqual(again?.getAdUnitPath(), '/1234567/again', 'of the new path');
});

// Google's sample "Display a web interstitial ad":
// https://googleads.github.io/google-publisher-tag-samples/display-web-interstitial-ad/js/demo.html
test('Google\'s web interstitial sample skips the slot, as on a page without support of the format', (assert) => {
    const steps = [];
    window.googletag = { cmd: [] };
    window.googletag.cmd.push(() => {
        const { googletag } = window;
        const interstitialSlot = googletag.defineOutOfPageSlot(
            '/6355419/Travel/Europe/France/Paris',
            googletag.enums.OutOfPageFormat.INTERSTITIAL,
        );
        steps.push(['defined', interstitialSlot]);
        // Slot returns null if the page or device does not support interstitials.
        if (interstitialSlot) {
            interstitialSlot.addService(googletag.pubads());
            steps.push(['loading']);
        }
        googletag.enableServices();
        steps.push(['enabled']);
    });
    window.googletag.cmd.push(() => {
        steps.push(['next command']);
    });

    evalWrapper(redirects.getRedirect(name).content);

    assert.deepEqual(
        steps,
        [['defined', null], ['enabled'], ['next command']],
        'the slot is null, the statements after the block and the next command run',
    );
});

test('A command which uses the null slot of a format throws only inside the command', (assert) => {
    const steps = [];
    window.googletag = { cmd: [] };
    window.googletag.cmd.push(() => {
        const { googletag } = window;
        steps.push('defining');
        googletag
            .defineOutOfPageSlot('/1234567/interstitial', googletag.enums.OutOfPageFormat.INTERSTITIAL)
            .addService(googletag.pubads());
        steps.push('not reached');
    });
    window.googletag.cmd.push(() => {
        steps.push('next command');
    });

    evalWrapper(redirects.getRedirect(name).content);

    assert.deepEqual(steps, ['defining', 'next command'], 'the command stops at addService(), the next one runs');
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

const REWARDED_PATH = '/1234567/rewarded';

const GPT_EVENTS = [
    'rewardedSlotReady',
    'rewardedSlotGranted',
    'rewardedSlotVideoCompleted',
    'rewardedSlotClosed',
    'slotRenderEnded',
    'slotRequested',
    'slotResponseReceived',
    'slotOnload',
    'impressionViewable',
];

/**
 * Adds a listener of each event of the mock to `pubads()`, which records the events.
 *
 * @param {object} googletag The mock.
 * @returns {Array<{name: string, event: object}>} The events, in the order in which they are fired.
 */
const recordEvents = (googletag) => {
    const log = [];
    GPT_EVENTS.forEach((eventName) => {
        googletag.pubads().addEventListener(eventName, (event) => {
            log.push({ name: eventName, event });
        });
    });
    return log;
};

/**
 * Returns the names of the recorded events.
 *
 * @param {Array<{name: string, event: object}>} log Recorded events.
 * @returns {string[]} Names of the events.
 */
const namesOf = (log) => log.map((entry) => entry.name);

/**
 * Waits for the events of the mock, both the ones deferred by a timer, i.e. of rewarded slots,
 * and the ones deferred by an animation frame, i.e. of slots with an element.
 */
const waitForEvents = async () => {
    await sleep(0);
    await new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
    await sleep(0);
};

/**
 * Counts the elements of the page, without the ones of the QUnit report, which grows during a test.
 *
 * @returns {number} Number of the elements.
 */
const countPageElements = () => {
    return Array.from(document.querySelectorAll('*')).filter((element) => !element.closest('#qunit')).length;
};

/**
 * Replaces `setTimeout()` until `restore()` is called, so that the reward of a rewarded ad, which the mock grants
 * after 5 s by default, is granted without waiting: a timer of at least 1 s is run at once, or kept until `runHeld()`
 * is called if `holdLong` is set. The delays of all timers are recorded in `delays`.
 *
 * @param {boolean} [holdLong] Whether timers of at least 1 s are kept until `runHeld()`.
 * @returns {{delays: number[], runHeld: Function, restore: Function}} The stub.
 */
const stubRewardClock = (holdLong = false) => {
    const nativeSetTimeout = window.setTimeout;
    const delays = [];
    const held = [];
    window.setTimeout = (callback, delay, ...args) => {
        delays.push(delay);
        if (delay >= 1000) {
            if (holdLong) {
                held.push(callback);
                return 0;
            }
            return nativeSetTimeout(callback, 0, ...args);
        }
        return nativeSetTimeout(callback, delay, ...args);
    };
    return {
        delays,
        runHeld: () => held.splice(0).forEach((callback) => callback()),
        restore: () => {
            window.setTimeout = nativeSetTimeout;
        },
    };
};

/**
 * Defines a rewarded slot.
 *
 * @param {object} googletag The mock.
 * @param {string} [path] Ad unit path of the slot.
 * @returns {object|null} The slot.
 */
const defineRewarded = (googletag, path = REWARDED_PATH) => {
    return googletag.defineOutOfPageSlot(path, googletag.enums.OutOfPageFormat.REWARDED);
};

/**
 * Displays a rewarded slot, waits for its ready event and calls `makeRewardedVisible()` of it.
 *
 * @param {object} googletag The mock.
 * @param {Array<{name: string, event: object}>} log Recorded events.
 * @param {{delays: number[]}} clock Stub of `setTimeout()`.
 * @returns {Promise<number[]>} Delays of the timers which `makeRewardedVisible()` has set.
 */
const showRewarded = async (googletag, log, clock) => {
    const slot = defineRewarded(googletag);
    googletag.display(slot);
    await waitForEvents();
    const count = clock.delays.length;
    log.find((entry) => entry.name === 'rewardedSlotReady' && entry.event.slot === slot)?.event.makeRewardedVisible();
    return clock.delays.slice(count);
};

test('defineOutOfPageSlot() with REWARDED gives a slot with a generated element id, without an element', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const elementCount = countPageElements();

    const first = defineRewarded(googletag);
    const second = defineRewarded(googletag);
    assert.strictEqual(first?.getSlotElementId(), `gpt_unit_${REWARDED_PATH}_0`, 'element id of the first slot');
    assert.strictEqual(second?.getSlotElementId(), `gpt_unit_${REWARDED_PATH}_1`, 'element id of the second slot');
    assert.strictEqual(first?.getAdUnitPath(), REWARDED_PATH, 'ad unit path of the slot');
    assert.notStrictEqual(first, second, 'each call gives another slot');
    assert.strictEqual(document.getElementById(first.getSlotElementId()), null, 'no element of the slot is created');
    assert.strictEqual(countPageElements(), elementCount, 'no element is added');

    const { REWARDED } = googletag.enums.OutOfPageFormat;
    assert.strictEqual(googletag.defineOutOfPageSlot('', REWARDED), null, 'empty path gives null');
    assert.strictEqual(googletag.defineOutOfPageSlot(123, REWARDED), null, 'path which is not a string gives null');

    googletag.defineSlot('/1234567/sports', [300, 250], 'gpt_unit_/1234567/taken_0');
    assert.strictEqual(defineRewarded(googletag, '/1234567/taken'), null, 'the generated element id is taken');
});

/**
 * Displays a rewarded slot and checks that `rewardedSlotReady` is fired once after `display()`,
 * with the slot itself, and nothing else; then displays and refreshes it again,
 * which fires nothing more.
 *
 * @param {object} assert QUnit assert.
 * @param {boolean} bySlot Whether the slot is displayed by the slot, otherwise by its element id.
 */
const checkRewardedReady = async (assert, bySlot) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    const elementCount = countPageElements();

    // the order of zeta-ai.io: display(), then refresh()
    const slot = defineRewarded(googletag);
    slot.addService(googletag.pubads());
    googletag.enableServices();
    googletag.display(bySlot ? slot : slot.getSlotElementId());
    googletag.pubads().refresh([slot]);
    assert.deepEqual(namesOf(log), [], 'no event is fired during display()');

    await waitForEvents();
    assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'only rewardedSlotReady is fired');
    const { event } = log[0];
    // the handlers of emojipedia.org and zeta-ai.io compare the slot of the event with their slot
    assert.strictEqual(event.slot, slot, 'the event has the slot itself');
    assert.strictEqual(typeof event.makeRewardedVisible, 'function', 'the event has makeRewardedVisible()');
    assert.strictEqual(countPageElements(), elementCount, 'no element is added');

    googletag.display(slot);
    googletag.display(slot.getSlotElementId());
    googletag.pubads().refresh([slot]);
    googletag.pubads().refresh();
    await waitForEvents();
    assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'another display() or refresh() fires nothing');
};

// The rewarded code of emojipedia.org and zeta-ai.io, AdguardTeam/Scriptlets#591
test('A rewarded slot displayed by the slot fires rewardedSlotReady once', async (assert) => {
    await checkRewardedReady(assert, true);
});

test('A rewarded slot displayed by its element id fires rewardedSlotReady once', async (assert) => {
    await checkRewardedReady(assert, false);
});

test('A rewarded slot displayed after refresh() fires rewardedSlotReady once', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);

    // the order of emojipedia.org: refresh(), then display()
    const slot = defineRewarded(googletag);
    googletag.pubads().refresh([slot]);
    await waitForEvents();
    assert.deepEqual(namesOf(log), [], 'refresh() of a slot which is not displayed fires nothing');
    googletag.display(slot);
    await waitForEvents();
    assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'display() fires rewardedSlotReady');
});

// The rewarded code of zeta-ai.io, AdguardTeam/Scriptlets#591: it clears its flag right after
// makeRewardedVisible(), and its listener of rewardedSlotGranted sets it
test('makeRewardedVisible() grants the reward after it returns, once', async (assert) => {
    // the reward is granted after 5 s, which the test does not wait for
    const clock = stubRewardClock();
    try {
        evalWrapper(redirects.getRedirect(name).content);
        const { googletag } = window;
        const log = recordEvents(googletag);
        let granted = true;
        googletag.pubads().addEventListener('rewardedSlotGranted', () => {
            granted = true;
        });

        const slot = defineRewarded(googletag);
        googletag.display(slot);
        await waitForEvents();
        const { event: readyEvent } = log[0];

        assert.true(readyEvent.makeRewardedVisible(), 'the first call returns true');
        granted = false;
        assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'no listener is called during the call');
        assert.false(readyEvent.makeRewardedVisible(), 'a second call returns false');

        await waitForEvents();
        assert.deepEqual(
            namesOf(log),
            ['rewardedSlotReady', 'rewardedSlotGranted', 'rewardedSlotVideoCompleted', 'rewardedSlotClosed'],
            'the reward is granted, the video is completed, and the ad is closed, once',
        );
        assert.true(granted, 'the flag which the page has cleared after the call is set by the grant');

        const grantedEvent = log[1].event;
        assert.deepEqual(
            Object.keys(grantedEvent),
            ['slot', 'payload'],
            'rewardedSlotGranted has a slot and a payload',
        );
        assert.strictEqual(grantedEvent.slot, slot, 'rewardedSlotGranted has the slot itself');
        assert.strictEqual(grantedEvent.payload, null, 'the payload is null');
        [log[2], log[3]].forEach(({ name: eventName, event }) => {
            assert.deepEqual(Object.keys(event), ['slot'], `${eventName} has only the slot`);
            assert.strictEqual(event.slot, slot, `${eventName} has the slot itself`);
        });

        assert.false(readyEvent.makeRewardedVisible(), 'a call after the ad is closed returns false');
        await waitForEvents();
        assert.strictEqual(log.length, 4, 'and fires nothing');
    } finally {
        clock.restore();
    }
});

test('Without makeRewardedVisible() the reward is not granted', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);

    googletag.display(defineRewarded(googletag));
    await waitForEvents();
    await sleep(50);
    assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'neither the grant nor the close is fired');
});

test('Rewarded events are fired by a timer, which is not paused with animation frames', async (assert) => {
    // the reward is granted after 5 s, which the test does not wait for
    const clock = stubRewardClock();
    try {
        evalWrapper(redirects.getRedirect(name).content);
        const { googletag } = window;
        const log = recordEvents(googletag);
        addElement('plain-slot');
        const plain = googletag.defineSlot('/1234567/plain', [300, 250], 'plain-slot');

        const nativeRequestAnimationFrame = window.requestAnimationFrame;
        let frameRequests = 0;
        try {
            window.requestAnimationFrame = () => {
                frameRequests += 1;
                return 0;
            };
            googletag.display(defineRewarded(googletag));
            googletag.display(plain);
            await sleep(20);
            assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'rewardedSlotReady is fired');
            assert.true(log[0]?.event.makeRewardedVisible(), 'makeRewardedVisible() returns true');
            await sleep(20);
            assert.deepEqual(
                namesOf(log),
                ['rewardedSlotReady', 'rewardedSlotGranted', 'rewardedSlotVideoCompleted', 'rewardedSlotClosed'],
                'the grant and the close are fired',
            );
            assert.true(frameRequests > 0, 'the events of a slot with an element wait for an animation frame');
        } finally {
            window.requestAnimationFrame = nativeRequestAnimationFrame;
        }
    } finally {
        clock.restore();
    }
});

test('An error of a listener stops neither the other listeners nor the next event', async (assert) => {
    // the reward is granted after 5 s, which the test does not wait for
    const clock = stubRewardClock();
    try {
        evalWrapper(redirects.getRedirect(name).content);
        const { googletag } = window;
        const thrown = [];
        GPT_EVENTS.forEach((eventName) => {
            googletag.pubads().addEventListener(eventName, () => {
                thrown.push(eventName);
                throw new Error(`error of a listener of ${eventName}`);
            });
        });
        const log = recordEvents(googletag);
        addElement('plain-slot');
        const plain = googletag.defineSlot('/1234567/plain', [300, 250], 'plain-slot');

        const nativeOnError = window.onerror;
        const uncaught = [];
        try {
            window.onerror = (message) => {
                uncaught.push(message);
                return true;
            };
            googletag.display(plain);
            googletag.display(defineRewarded(googletag));
            await waitForEvents();
            log.find((entry) => entry.name === 'rewardedSlotReady')?.event.makeRewardedVisible();
            await waitForEvents();
        } finally {
            window.onerror = nativeOnError;
        }
        assert.deepEqual(namesOf(log).sort(), [...GPT_EVENTS].sort(), 'the next listener of each event is called');
        assert.deepEqual(thrown.sort(), [...GPT_EVENTS].sort(), 'each throwing listener is called');
        assert.deepEqual(
            namesOf(log).filter((eventName) => eventName.startsWith('rewarded')),
            ['rewardedSlotReady', 'rewardedSlotGranted', 'rewardedSlotVideoCompleted', 'rewardedSlotClosed'],
            'the rewarded events follow a throwing listener of the grant',
        );
        assert.deepEqual(uncaught, [], 'no error is uncaught on the page');
    } finally {
        clock.restore();
    }
});

test('Listeners are called directly, with the event as the only argument', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const calls = [];
    const ownMethods = [];
    // test files are modules, so the listener is strict code, and `this` is not replaced by `window`
    const listener = function listener(...args) {
        calls.push({ thisArg: this, count: args.length, name: args[0].makeRewardedVisible ? 'ready' : 'render' });
    };
    listener.apply = () => {
        ownMethods.push('apply');
    };
    listener.call = () => {
        ownMethods.push('call');
    };
    googletag.pubads().addEventListener('rewardedSlotReady', listener);
    googletag.pubads().addEventListener('slotRenderEnded', listener);
    addElement('plain-slot');

    googletag.display(googletag.defineSlot('/1234567/plain', [300, 250], 'plain-slot'));
    googletag.display(defineRewarded(googletag));
    await waitForEvents();

    assert.deepEqual(
        calls.sort((a, b) => a.name.localeCompare(b.name)),
        [{ thisArg: undefined, count: 1, name: 'ready' }, { thisArg: undefined, count: 1, name: 'render' }],
        'without a receiver and with one argument',
    );
    assert.deepEqual(ownMethods, [], 'own apply() and call() of the listener are not used');
});

test('A rewarded slot does not use an element of its generated id', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    const element = addElement(`gpt_unit_${REWARDED_PATH}_0`);
    element.textContent = 'content of the page';
    const iframeCount = document.querySelectorAll('iframe').length;

    const slot = defineRewarded(googletag);
    assert.strictEqual(slot?.getSlotElementId(), element.id, 'the slot has the id of the element');
    googletag.display(slot);
    googletag.display(element.id);
    await waitForEvents();
    googletag.display(slot);
    googletag.display(element.id);
    await waitForEvents();

    assert.strictEqual(element.innerHTML, 'content of the page', 'the content of the element is kept');
    assert.strictEqual(document.querySelectorAll('iframe').length, iframeCount, 'no iframe is added');
    assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'only rewardedSlotReady is fired, once');
});

/**
 * Checks that a rewarded slot displayed while the initial load is disabled is started only by `refresh()`, once.
 *
 * @param {object} assert QUnit assert.
 * @param {Function} disableInitialLoad Disables the initial load.
 * @param {boolean} withSlots Whether `refresh()` is called with the slot, otherwise without slots.
 */
const checkRewardedInitialLoadDisabled = async (assert, disableInitialLoad, withSlots) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    disableInitialLoad(googletag);

    const slot = defineRewarded(googletag);
    const other = defineRewarded(googletag, '/1234567/other');
    googletag.display(slot);
    googletag.display(slot);
    await waitForEvents();
    assert.deepEqual(namesOf(log), [], 'display() fires nothing');

    googletag.pubads().refresh([other]);
    await waitForEvents();
    assert.deepEqual(namesOf(log), [], 'refresh() of another slot fires nothing');

    googletag.pubads().refresh(withSlots ? [slot] : undefined);
    await waitForEvents();
    assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'refresh() fires rewardedSlotReady');
    assert.strictEqual(log[0].event.slot, slot, 'of the slot');

    googletag.pubads().refresh([slot]);
    googletag.pubads().refresh();
    googletag.display(slot);
    await waitForEvents();
    assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'the next refresh() and display() fire nothing');
};

test('disableInitialLoad by setConfig(): a rewarded slot is started by refresh() with the slot', async (assert) => {
    await checkRewardedInitialLoadDisabled(assert, (googletag) => {
        googletag.setConfig({ disableInitialLoad: true });
    }, true);
});

test('disableInitialLoad by pubads(): a rewarded slot is started by refresh() without slots', async (assert) => {
    await checkRewardedInitialLoadDisabled(assert, (googletag) => {
        googletag.pubads().disableInitialLoad();
    }, false);
});

test('destroySlots() with slots destroys only the given slots', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    addElement('div-a');
    addElement('div-b');
    const a = googletag.defineSlot('/1234567/a', [300, 250], 'div-a');
    googletag.defineSlot('/1234567/b', [300, 250], 'div-b');
    const rewarded = defineRewarded(googletag);
    const readProperties = [];
    const pageValue = new Proxy({}, {
        get(target, property) {
            readProperties.push(property);
            return () => 'div-b';
        },
    });

    googletag.destroySlots([rewarded, pageValue, 'div-b', null]);
    assert.deepEqual(readProperties, [], 'no property of a value which is not a slot is read');
    googletag.display(rewarded);
    googletag.display('div-a');
    await waitForEvents();
    assert.strictEqual(
        document.querySelector('#div-a > iframe')?.id,
        `google_ads_iframe_${a.getId()}`,
        'a slot defined before is displayed by its element id',
    );
    assert.notOk(namesOf(log).includes('rewardedSlotReady'), 'the destroyed rewarded slot is not displayed');

    assert.strictEqual(googletag.defineOutOfPageSlot('/1234567/x', 'div-a'), null, 'div-a has a slot');
    googletag.destroySlots([a]);
    const again = googletag.defineOutOfPageSlot('/1234567/x', 'div-a');
    assert.ok(again && again !== a, 'the element id of a destroyed slot is free for a new slot');
    assert.strictEqual(googletag.defineOutOfPageSlot('/1234567/x', 'div-b'), null, 'div-b still has its slot');

    googletag.destroySlots([]);
    assert.strictEqual(googletag.defineOutOfPageSlot('/1234567/x', 'div-b'), null, '[] destroys nothing');
    googletag.destroySlots();
    assert.ok(googletag.defineOutOfPageSlot('/1234567/x', 'div-b'), 'no argument destroys all slots');
});

test('destroySlots() cancels the events of a rewarded slot which are not fired yet', async (assert) => {
    // the reward is granted after 5 s, which the test does not wait for
    const clock = stubRewardClock();
    try {
        evalWrapper(redirects.getRedirect(name).content);
        const { googletag } = window;
        // a listener which destroys the slot does not stop the next listeners of that event
        let destroyedInListener = null;
        googletag.pubads().addEventListener('rewardedSlotReady', (event) => {
            if (event.slot === destroyedInListener) {
                googletag.destroySlots([event.slot]);
            }
        });
        const log = recordEvents(googletag);
        const eventsOf = (slot) => namesOf(log.filter((entry) => entry.event.slot === slot));

        const displayedAndDestroyed = defineRewarded(googletag);
        googletag.display(displayedAndDestroyed);
        googletag.destroySlots([displayedAndDestroyed]);

        const displayedAndAllDestroyed = defineRewarded(googletag);
        googletag.display(displayedAndAllDestroyed);
        googletag.destroySlots();
        await waitForEvents();
        assert.deepEqual(eventsOf(displayedAndDestroyed), [], 'destroySlots([slot]) after display() fires nothing');
        assert.deepEqual(eventsOf(displayedAndAllDestroyed), [], 'destroySlots() after display() fires nothing');

        const ready = defineRewarded(googletag);
        googletag.display(ready);
        await waitForEvents();
        const readyEvent = log.find((entry) => entry.event.slot === ready).event;
        googletag.destroySlots([ready]);
        assert.false(readyEvent.makeRewardedVisible(), 'makeRewardedVisible() of a destroyed slot returns false');

        const shown = defineRewarded(googletag);
        googletag.display(shown);
        await waitForEvents();
        assert.true(log.find((entry) => entry.event.slot === shown).event.makeRewardedVisible(), 'shown');
        googletag.destroySlots([shown]);

        destroyedInListener = defineRewarded(googletag);
        googletag.display(destroyedInListener);
        await waitForEvents();

        assert.deepEqual(eventsOf(ready), ['rewardedSlotReady'], 'nothing is granted for a destroyed slot');
        assert.deepEqual(eventsOf(shown), ['rewardedSlotReady'], 'nor for a slot destroyed before the grant');
        assert.deepEqual(
            eventsOf(destroyedInListener),
            ['rewardedSlotReady'],
            'the next listeners get the event during which the slot is destroyed',
        );
    } finally {
        clock.restore();
    }
});

test('Destroyed slots are not kept', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    addElement('plain-slot');
    googletag.defineSlot('/1234567/plain', [300, 250], 'plain-slot');

    // the maps of the mock are not reachable, so the ones which it writes during the cycles are recorded
    const nativeSet = Map.prototype.set;
    const writtenMaps = new Set();
    let ids;
    try {
        // eslint-disable-next-line no-extend-native
        Map.prototype.set = function set(...args) {
            writtenMaps.add(this);
            return nativeSet.apply(this, args);
        };
        ids = [];
        for (let i = 0; i < 100; i += 1) {
            const slot = defineRewarded(googletag);
            slot.defineSizeMapping([]);
            googletag.display(slot);
            ids.push(slot.getSlotElementId());
            googletag.destroySlots([slot]);
        }
    } finally {
        // eslint-disable-next-line no-extend-native
        Map.prototype.set = nativeSet;
    }
    await waitForEvents();

    assert.strictEqual(ids[99], `gpt_unit_${REWARDED_PATH}_99`, 'each cycle defines a new slot');
    assert.true(writtenMaps.size > 0, 'the maps of the mock are recorded');
    const sizes = Array.from(writtenMaps).map((map) => map.size);
    assert.true(Math.max(...sizes) <= 2, `no map grows with the destroyed slots: ${sizes.join(', ')}`);
    assert.strictEqual(googletag.defineOutOfPageSlot('/1234567/x', 'plain-slot'), null, 'the plain slot is kept');
});

// Google's sample "Display a rewarded ad":
// https://googleads.github.io/google-publisher-tag-samples/display-rewarded-ad/js/demo.html
test('Google\'s rewarded sample is granted without an ad', async (assert) => {
    // the reward is granted after 5 s, which the test does not wait for
    const clock = stubRewardClock();
    try {
        const steps = [];
        let watchAd = null;
        window.googletag = { cmd: [] };
        let rewardedSlot;
        let rewardPayload;
        const dismissRewardedAd = () => {
            steps.push(['closed', rewardPayload]);
            if (rewardedSlot) {
                window.googletag.destroySlots([rewardedSlot]);
            }
        };
        window.googletag.cmd.push(() => {
            const { googletag } = window;
            rewardedSlot = googletag.defineOutOfPageSlot(
                '/22639388115/rewarded_web_example',
                googletag.enums.OutOfPageFormat.REWARDED,
            );
            // Slot returns null if the page or device does not support rewarded ads.
            if (rewardedSlot) {
                rewardedSlot.addService(googletag.pubads());
                googletag.pubads().addEventListener('rewardedSlotReady', (event) => {
                    steps.push(['ready']);
                    watchAd = () => {
                        event.makeRewardedVisible();
                    };
                });
                googletag.pubads().addEventListener('rewardedSlotVideoCompleted', () => {
                    steps.push(['video completed']);
                });
                googletag.pubads().addEventListener('rewardedSlotClosed', dismissRewardedAd);
                googletag.pubads().addEventListener('rewardedSlotGranted', (event) => {
                    rewardPayload = event.payload;
                    steps.push(['granted']);
                });
                googletag.pubads().addEventListener('slotRenderEnded', (event) => {
                    if (event.slot === rewardedSlot && event.isEmpty) {
                        steps.push(['no ad']);
                    }
                });
                googletag.enableServices();
                googletag.display(rewardedSlot);
            } else {
                steps.push(['not supported']);
            }
        });

        evalWrapper(redirects.getRedirect(name).content);

        assert.notStrictEqual(rewardedSlot, null, 'the slot is not null');
        await waitForEvents();
        assert.deepEqual(steps, [['ready']], 'the ad is ready');
        // the user clicks "Yes" of "Watch an ad to receive a special reward?"
        watchAd();
        await waitForEvents();
        assert.deepEqual(
            steps,
            [['ready'], ['granted'], ['video completed'], ['closed', null]],
            'the reward is granted with the payload null, and the ad is closed',
        );
        assert.ok(
            window.googletag.defineOutOfPageSlot('/1234567/other', rewardedSlot.getSlotElementId()),
            'the close handler has destroyed the slot, so its element id is free for another slot',
        );
    } finally {
        clock.restore();
    }
});

test('Another run of the mock keeps the mock of the earlier run', async (assert) => {
    let hits = 0;
    // eslint-disable-next-line no-underscore-dangle
    window.__debug = () => {
        hits += 1;
    };
    evalWrapper(window.scriptlets.invoke({ name, verbose: true }));
    const { googletag } = window;
    const { cmd } = googletag;
    const pubads = googletag.pubads();
    const log = recordEvents(googletag);
    addElement('plain-slot');
    const plain = googletag.defineSlot('/1234567/plain', [300, 250], 'plain-slot');

    evalWrapper(window.scriptlets.invoke({ name, verbose: true }));
    assert.strictEqual(hits, 2, 'hit() is called by both runs');
    assert.strictEqual(window.googletag, googletag, 'googletag is kept');
    assert.strictEqual(window.googletag.cmd, cmd, 'the command queue is kept');
    assert.strictEqual(window.googletag.pubads(), pubads, 'pubads() is kept');
    assert.strictEqual(
        Object.keys(cmd).includes('googletagOwner'),
        false,
        'the record of the earlier run is not enumerable',
    );

    evalWrapper(redirects.getRedirect(name).content);
    assert.strictEqual(window.googletag.pubads(), pubads, 'pubads() is kept by the redirect resource');

    const rewarded = defineRewarded(googletag);
    googletag.display(rewarded);
    googletag.display('plain-slot');
    await waitForEvents();
    // the rewarded event is deferred by a timer and the one of the plain slot by an animation frame,
    // so they are looked up by name, as either may come first
    const eventOf = (eventName) => log.find((entry) => entry.name === eventName)?.event;
    assert.strictEqual(eventOf('rewardedSlotReady')?.slot, rewarded, 'listeners are kept');
    assert.strictEqual(eventOf('slotRenderEnded')?.slot, plain, 'slots are kept');
});

test('Another run of the mock sets up a googletag or a queue which the page has replaced', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const earlier = window.googletag;
    const earlierPubads = earlier.pubads();

    window.googletag = { cmd: earlier.cmd };
    evalWrapper(redirects.getRedirect(name).content);
    assert.strictEqual(typeof window.googletag.defineOutOfPageSlot, 'function', 'a new googletag is set up');
    assert.notStrictEqual(window.googletag.pubads(), earlierPubads, 'with its own pubads()');

    let ran = false;
    window.googletag = earlier;
    earlier.cmd = [() => {
        ran = true;
    }];
    evalWrapper(redirects.getRedirect(name).content);
    assert.true(ran, 'the command of a new queue is run');
    assert.strictEqual(window.googletag, earlier, 'the googletag of the page is set up');
    assert.notStrictEqual(window.googletag.pubads(), earlierPubads, 'with a new pubads()');
});

test('A getter of the page is not taken for the record of an earlier run', (assert) => {
    let ran = false;
    const page = { cmd: [] };
    Object.defineProperty(page.cmd, 'googletagOwner', { get: () => page });
    page.cmd.push(() => {
        ran = true;
    });
    window.googletag = page;

    evalWrapper(redirects.getRedirect(name).content);

    assert.true(ran, 'the queued command is run');
    assert.strictEqual(typeof window.googletag.pubads, 'function', 'googletag is set up');
});

test('display() of a destroyed slot does not display a slot which has taken its element id', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);

    const rewarded = defineRewarded(googletag);
    const id = rewarded.getSlotElementId();
    googletag.destroySlots([rewarded]);
    addElement(id);
    const replacement = googletag.defineSlot('/1234567/replacement', [300, 250], id);
    const iframeCount = document.querySelectorAll('iframe').length;
    googletag.display(rewarded);
    await waitForEvents();
    assert.deepEqual(namesOf(log), [], 'display() of the destroyed rewarded slot fires nothing');
    assert.strictEqual(document.querySelectorAll('iframe').length, iframeCount, 'and adds no iframe');

    googletag.display(id);
    await waitForEvents();
    assert.strictEqual(
        log.find((entry) => entry.name === 'slotRenderEnded')?.event.slot,
        replacement,
        'display() of the element id displays the slot which has taken it',
    );
});

test('display() of an element displays the slot of its own id, not of its getSlotElementId()', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    const element = addElement('element-slot');
    addElement('another-slot');
    let calls = 0;
    // e.g. a method which the page or a library has added to the element, here giving another id
    element.getSlotElementId = () => {
        calls += 1;
        return 'another-slot';
    };
    const slot = googletag.defineSlot('/1234567/element', [300, 250], 'element-slot');
    googletag.defineSlot('/1234567/another', [300, 250], 'another-slot');

    googletag.display(element);
    await waitForEvents();
    assert.deepEqual(
        log.filter((entry) => entry.name === 'slotRenderEnded').map((entry) => entry.event.slot),
        [slot],
        'slotRenderEnded is fired only for the slot of the id of the element',
    );
    assert.strictEqual(
        element.querySelector('iframe')?.id,
        `google_ads_iframe_${slot.getId()}`,
        'the iframe of the slot is in the element',
    );
    assert.strictEqual(document.querySelector('#another-slot iframe'), null, 'the other slot is not displayed');
    assert.strictEqual(calls, 0, 'getSlotElementId() of the element is not called');

    // a div created in a same-origin frame and moved into the page is not an instance of Element of the page
    const frame = document.createElement('iframe');
    document.body.append(frame);
    addedElements.push(frame);
    const adopted = frame.contentDocument.createElement('div');
    adopted.id = 'adopted-slot';
    adopted.getSlotElementId = () => {
        calls += 1;
        return 'another-slot';
    };
    document.body.append(adopted);
    addedElements.push(adopted);
    assert.false(adopted instanceof Element, 'the moved div is not an instance of Element of the page');
    const adoptedSlot = googletag.defineSlot('/1234567/adopted', [300, 250], 'adopted-slot');

    googletag.display(adopted);
    await waitForEvents();
    assert.deepEqual(
        log.filter((entry) => entry.name === 'slotRenderEnded').map((entry) => entry.event.slot),
        [slot, adoptedSlot],
        'slotRenderEnded is fired for the slot of the id of the moved div',
    );
    assert.strictEqual(document.querySelector('#another-slot iframe'), null, 'the other slot is still not displayed');
    assert.strictEqual(calls, 0, 'getSlotElementId() of the moved div is not called');
});

test('display() of a slot of an earlier mock does not start a rewarded slot of the next one', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const earlier = defineRewarded(window.googletag);
    window.googletag.destroySlots([earlier]);

    // the page replaces the queue, so the next run sets up a new mock, whose first slot has the same element id
    window.googletag.cmd = [];
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    const next = defineRewarded(googletag);
    assert.strictEqual(next.getSlotElementId(), earlier.getSlotElementId(), 'the slots have the same element id');

    googletag.display(earlier);
    await waitForEvents();
    assert.deepEqual(namesOf(log), [], 'display() of the slot of the earlier mock fires nothing');
    // a slot with the properties of an element is still a slot, not an element
    earlier.nodeType = 1;
    earlier.id = earlier.getSlotElementId();
    googletag.display(earlier);
    await waitForEvents();
    assert.deepEqual(namesOf(log), [], 'nor with nodeType and id properties');
    googletag.display(next);
    await waitForEvents();
    assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'the slot of the next mock is displayed by itself');
});

test('Each listener of slotRenderEnded of a slot with an element gets its own event object', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const events = [];
    googletag.pubads().addEventListener('slotRenderEnded', (event) => {
        events.push(event);
        // eslint-disable-next-line no-param-reassign
        event.isEmpty = false;
    });
    googletag.pubads().addEventListener('slotRenderEnded', (event) => {
        events.push(event);
    });
    addElement('plain-slot');
    const slot = googletag.defineSlot('/1234567/plain', [300, 250], 'plain-slot');

    googletag.display('plain-slot');
    await waitForEvents();

    assert.strictEqual(events.length, 2, 'both listeners are called');
    assert.notStrictEqual(events[0], events[1], 'with different events');
    assert.deepEqual(events[1], { isEmpty: true, size: [0, 0], slot }, 'a change of the first does not reach the next');
    assert.strictEqual(events[0].size, events[1].size, 'they have the same size array, as before');
});

test('defineSizeMapping() of a slot declares its parameter', (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const slot = window.googletag.defineSlot('/1234567/plain', [300, 250], 'plain-slot');
    assert.strictEqual(slot.defineSizeMapping.length, 1, 'length is 1');
    assert.strictEqual(slot.defineSizeMapping([]), slot, 'it returns the slot');
});

const REWARD_EVENTS = ['rewardedSlotGranted', 'rewardedSlotVideoCompleted', 'rewardedSlotClosed'];

test('The reward is granted 5 s after makeRewardedVisible()', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    const clock = stubRewardClock(true);
    try {
        assert.deepEqual(await showRewarded(googletag, log, clock), [5000], 'the reward is deferred by 5 s');
        await waitForEvents();
        assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'nothing is fired before the delay');
        clock.runHeld();
        assert.deepEqual(
            namesOf(log),
            ['rewardedSlotReady', ...REWARD_EVENTS],
            'the grant, the video completed and the close are fired after the delay',
        );
    } finally {
        clock.restore();
    }
});

test('googletag.rewardDelayMs set after the mock runs is the delay of the reward', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    googletag.display(defineRewarded(googletag));
    await waitForEvents();
    // read when makeRewardedVisible() is called, after the display; here without a stub of the clock
    googletag.rewardDelayMs = 300;
    log[0].event.makeRewardedVisible();
    await sleep(100);
    assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'nothing is fired before the delay');
    await sleep(400);
    assert.deepEqual(namesOf(log), ['rewardedSlotReady', ...REWARD_EVENTS], 'all is fired after the delay');

    const clock = stubRewardClock();
    try {
        googletag.rewardDelayMs = 0;
        assert.deepEqual(await showRewarded(googletag, log, clock), [0], 'a delay of 0 is used');
    } finally {
        clock.restore();
    }
});

// e.g. example.org#%#//scriptlet('set-constant', 'googletag.rewardDelayMs', '15000')
test('set-constant googletag.rewardDelayMs before the mock sets the delay of the reward', async (assert) => {
    evalWrapper(window.scriptlets.invoke({ name: 'set-constant', args: ['googletag.rewardDelayMs', '15000'] }));
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    const clock = stubRewardClock(true);
    try {
        assert.strictEqual(googletag.rewardDelayMs, 15000, 'the value of the rule is kept');
        assert.deepEqual(await showRewarded(googletag, log, clock), [15000], 'the reward is deferred by 15 s');
        clock.runHeld();
        assert.deepEqual(namesOf(log), ['rewardedSlotReady', ...REWARD_EVENTS], 'all is fired after the delay');
    } finally {
        clock.restore();
    }
});

test('An invalid googletag.rewardDelayMs gives the default delay of 5 s', async (assert) => {
    const invalidValues = [-1, NaN, Infinity, '15000', null, {}, true];
    // eslint-disable-next-line no-restricted-syntax
    for (const value of invalidValues) {
        evalWrapper(redirects.getRedirect(name).content);
        const { googletag } = window;
        const log = recordEvents(googletag);
        googletag.rewardDelayMs = value;
        const clock = stubRewardClock(true);
        try {
            // eslint-disable-next-line no-await-in-loop
            assert.deepEqual(await showRewarded(googletag, log, clock), [5000], `${String(value)} gives 5000`);
        } finally {
            clock.restore();
        }
        clearGlobalProps('googletag');
    }

    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    Object.defineProperty(googletag, 'rewardDelayMs', {
        get() {
            throw new Error('getter of the page');
        },
    });
    const clock = stubRewardClock(true);
    try {
        let delays;
        try {
            delays = await showRewarded(googletag, log, clock);
        } catch (e) {
            delays = e;
        }
        assert.deepEqual(delays, [5000], 'a getter which throws gives 5000, and nothing is thrown to the page');
    } finally {
        clock.restore();
    }
});

/**
 * Lets a timer turn pass, dispatches `DOMContentLoaded` as the browser does once the document is parsed,
 * i.e. after `document.readyState` is no longer `loading`, and returns the names of the events recorded
 * right after the dispatch has returned.
 *
 * @param {Function} restoreReadyState Restores `document.readyState`, returned by `stubReadyState()`.
 * @param {Array<{name: string, event: object}>} log Recorded events.
 * @returns {Promise<string[]>} Names of the events recorded right after the dispatch.
 */
const finishParsing = async (restoreReadyState, log) => {
    await waitForEvents();
    restoreReadyState();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    return namesOf(log);
};

// Google's rewarded sample with the scriptlet at document start: the page starts the slot in its head,
// and its ready listener shows the offer in elements of the body
test('rewardedSlotReady of a slot displayed while the document is loading waits for the DOM', async (assert) => {
    const restoreReadyState = stubReadyState('loading');
    try {
        evalWrapper(redirects.getRedirect(name).content);
        const { googletag } = window;
        const slot = defineRewarded(googletag);
        googletag.display(slot);
        // the listeners are added after display(), as the page may do before the document is parsed
        const log = recordEvents(googletag);

        await waitForEvents();
        assert.deepEqual(namesOf(log), [], 'nothing is fired while the document is loading');
        assert.deepEqual(await finishParsing(restoreReadyState, log), [], 'nor during DOMContentLoaded');
        await sleep(0);
        assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'rewardedSlotReady is fired on the next timer turn');
        assert.strictEqual(log[0].event.slot, slot, 'of the slot');

        document.dispatchEvent(new Event('DOMContentLoaded'));
        await waitForEvents();
        assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'another DOMContentLoaded fires nothing');
    } finally {
        restoreReadyState();
    }
});

test('rewardedSlotReady of a slot started by refresh() while the document is loading waits for it', async (assert) => {
    const restoreReadyState = stubReadyState('loading');
    try {
        evalWrapper(redirects.getRedirect(name).content);
        const { googletag } = window;
        const log = recordEvents(googletag);
        googletag.pubads().disableInitialLoad();
        const slot = defineRewarded(googletag);
        googletag.display(slot);
        googletag.pubads().refresh([slot]);

        await waitForEvents();
        assert.deepEqual(namesOf(log), [], 'nothing is fired while the document is loading');
        assert.deepEqual(await finishParsing(restoreReadyState, log), [], 'nor during DOMContentLoaded');
        await sleep(0);
        assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'rewardedSlotReady is fired on the next timer turn');
        assert.strictEqual(log[0].event.slot, slot, 'of the slot');
    } finally {
        restoreReadyState();
    }
});

test('A rewarded slot destroyed while the document is loading fires nothing after DOMContentLoaded', async (assert) => {
    const restoreReadyState = stubReadyState('loading');
    try {
        evalWrapper(redirects.getRedirect(name).content);
        const { googletag } = window;
        const log = recordEvents(googletag);
        const destroyed = defineRewarded(googletag);
        const kept = defineRewarded(googletag);
        googletag.display(destroyed);
        googletag.display(kept);
        googletag.destroySlots([destroyed]);

        await finishParsing(restoreReadyState, log);
        await waitForEvents();
        assert.deepEqual(
            log.map((entry) => entry.event.slot),
            [kept],
            'rewardedSlotReady is fired only for the slot which is not destroyed',
        );
    } finally {
        restoreReadyState();
    }
});

test('rewardedSlotReady does not wait for DOMContentLoaded once the document is interactive', async (assert) => {
    const restoreReadyState = stubReadyState('interactive');
    try {
        evalWrapper(redirects.getRedirect(name).content);
        const { googletag } = window;
        const log = recordEvents(googletag);
        googletag.display(defineRewarded(googletag));
        await waitForEvents();
        assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'rewardedSlotReady is fired without DOMContentLoaded');
    } finally {
        restoreReadyState();
    }
});

const COINS = { type: 'coins', amount: 20 };

/**
 * Displays a rewarded slot, calls `makeRewardedVisible()` of its ready event, and grants the reward
 * at once, after `beforeGrant()` if it is given.
 *
 * @param {object} googletag The mock.
 * @param {Array<{name: string, event: object}>} log Recorded events.
 * @param {Function} [beforeGrant] Called after `makeRewardedVisible()`, before the reward is granted.
 * @returns {Promise<object|undefined>} The event of `rewardedSlotGranted` of this slot, only if it is the only one
 * recorded during the call, so that a grant of an earlier call is not taken for it.
 */
const grantRewarded = async (googletag, log, beforeGrant) => {
    const count = log.length;
    const clock = stubRewardClock(true);
    try {
        await showRewarded(googletag, log, clock);
        beforeGrant?.();
        clock.runHeld();
    } finally {
        clock.restore();
    }
    const recorded = log.slice(count);
    const slot = recorded.find((entry) => entry.name === 'rewardedSlotReady')?.event.slot;
    const granted = recorded.filter((entry) => entry.name === 'rewardedSlotGranted');
    if (granted.length !== 1 || granted[0].event.slot !== slot) {
        return undefined;
    }
    return granted[0].event;
};

// e.g. example.org#%#//scriptlet('trusted-set-constant', 'googletag.rewardPayload', '{"type":"coins","amount":20}')
test('trusted-set-constant googletag.rewardPayload before the mock gives the payload of the grant', async (assert) => {
    evalWrapper(window.scriptlets.invoke({
        name: 'trusted-set-constant',
        args: ['googletag.rewardPayload', '{"type":"coins","amount":20}'],
    }));
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    assert.deepEqual(googletag.rewardPayload, COINS, 'the rule sets the object');
    const log = recordEvents(googletag);

    const event = await grantRewarded(googletag, log);
    assert.deepEqual(event?.payload, COINS, 'the payload is the type and the amount of the rule');
    assert.notStrictEqual(event.payload, googletag.rewardPayload, 'it is a copy');
    assert.strictEqual(Object.getPrototypeOf(event.payload), Object.prototype, 'a plain object');
    assert.deepEqual(
        namesOf(log),
        ['rewardedSlotReady', ...REWARD_EVENTS],
        'the grant, the video completed and the close are fired',
    );
});

test('googletag.rewardPayload is read when the reward is granted', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    googletag.rewardPayload = { type: 'gems', amount: 1 };

    const event = await grantRewarded(googletag, log, () => {
        // after makeRewardedVisible(), before the grant
        googletag.rewardPayload = { ...COINS };
    });
    assert.deepEqual(event?.payload, COINS, 'the value at the grant is the payload');
});

test('The payload of each grant is a new object of the validated values', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    const source = { type: 'coins', amount: 20, extra: 'not copied' };
    googletag.rewardPayload = source;

    const first = (await grantRewarded(googletag, log))?.payload;
    const second = (await grantRewarded(googletag, log))?.payload;
    assert.deepEqual(first, COINS, 'only the type and the amount are copied');
    assert.notStrictEqual(first, second, 'each grant gets its own object');
    assert.notStrictEqual(first, source, 'which is not the value of the page');
    source.amount = 99;
    first.type = 'changed';
    assert.deepEqual(second, COINS, 'a change of the value or of an earlier payload does not change it');

    // the properties are read once each, by their descriptors, not by a get of the object
    const descriptorReads = [];
    googletag.rewardPayload = new Proxy({ ...COINS }, {
        getOwnPropertyDescriptor(target, key) {
            descriptorReads.push(key);
            return Reflect.getOwnPropertyDescriptor(target, key);
        },
        get(target, key) {
            return key === 'amount' ? 'not a number' : Reflect.get(target, key);
        },
    });
    const third = (await grantRewarded(googletag, log))?.payload;
    assert.deepEqual(third, COINS, 'the payload has the values of the own data properties');
    assert.deepEqual(descriptorReads.sort(), ['amount', 'type'], 'each property is read once');

    let amountReads = 0;
    googletag.rewardPayload = {
        type: 'coins',
        get amount() {
            amountReads += 1;
            return 20;
        },
    };
    assert.strictEqual((await grantRewarded(googletag, log))?.payload, null, 'an amount of a getter gives null');
    assert.strictEqual(amountReads, 0, 'and the getter is not called');

    googletag.rewardPayload = Object.create({ ...COINS });
    assert.strictEqual((await grantRewarded(googletag, log))?.payload, null, 'inherited properties give null');

    // the descriptor of a getter has no own `value`, so one which it inherits, e.g. set on `Object.prototype`
    // by the page, is not taken for the value of the property
    googletag.rewardPayload = Object.defineProperty({ type: 'coins' }, 'amount', { get: () => 20 });
    let inherited;
    try {
        // eslint-disable-next-line no-extend-native
        Object.defineProperty(Object.prototype, 'value', { configurable: true, writable: true, value: 20 });
        inherited = (await grantRewarded(googletag, log))?.payload;
    } finally {
        delete Object.prototype.value;
    }
    assert.strictEqual(inherited, null, 'a getter gives null also if descriptors inherit a value');

    googletag.rewardPayload = { type: '', amount: -5 };
    assert.deepEqual(
        (await grantRewarded(googletag, log))?.payload,
        { type: '', amount: -5 },
        'any string type and any finite amount are passed on',
    );
});

/**
 * Runs the rules of `set-constant` and the mock in the given order, grants a reward and returns its payload.
 *
 * @param {Array<string[]>} rules Arguments of the rules.
 * @param {boolean} isMockFirst Whether the mock runs before the rules, otherwise after them.
 * @returns {Promise<{payload: object|null|undefined, type: unknown, amount: unknown}>} The payload, and the type
 * and the amount which the page reads from `googletag.rewardPayload`.
 */
const grantWithSetConstant = async (rules, isMockFirst) => {
    if (isMockFirst) {
        evalWrapper(redirects.getRedirect(name).content);
    }
    rules.forEach((args) => {
        evalWrapper(window.scriptlets.invoke({ name: 'set-constant', args }));
    });
    if (!isMockFirst) {
        evalWrapper(redirects.getRedirect(name).content);
    }
    const { googletag } = window;
    const log = recordEvents(googletag);
    const event = await grantRewarded(googletag, log);
    const result = {
        payload: event?.payload,
        type: googletag.rewardPayload?.type,
        amount: googletag.rewardPayload?.amount,
    };
    clearGlobalProps('googletag');
    return result;
};

// Plain set-constant rules, which any filter list may have, trap the properties by getters,
// e.g. example.org#%#//scriptlet('set-constant', 'googletag.rewardPayload', 'emptyObj')
// with example.org#%#//scriptlet('set-constant', 'googletag.rewardPayload.type', 'yes')
// and example.org#%#//scriptlet('set-constant', 'googletag.rewardPayload.amount', '20')
test('set-constant rules of googletag.rewardPayload give null, unlike trusted-set-constant', async (assert) => {
    const composed = [
        ['googletag.rewardPayload', 'emptyObj'],
        ['googletag.rewardPayload.type', 'yes'],
        ['googletag.rewardPayload.amount', '20'],
    ];
    const withProxyTrap = [
        ['googletag.rewardPayload', 'emptyObj', '', '', 'true'],
        ['googletag.rewardPayload.type', 'yes', '', '', 'true'],
        ['googletag.rewardPayload.amount', '20', '', '', 'true'],
    ];
    const cases = [
        ['the rules before the mock', composed, false],
        ['the rules after the mock', composed, true],
        ['the rules with setProxyTrap before the mock', withProxyTrap, false],
        ['the rules with setProxyTrap after the mock', withProxyTrap, true],
    ];
    // eslint-disable-next-line no-restricted-syntax
    for (const [label, rules, isMockFirst] of cases) {
        // eslint-disable-next-line no-await-in-loop
        const result = await grantWithSetConstant(rules, isMockFirst);
        assert.deepEqual(
            { type: result.type, amount: result.amount },
            { type: 'yes', amount: 20 },
            `${label} set the type and the amount`,
        );
        assert.strictEqual(result.payload, null, `${label} give the payload null`);
    }

    evalWrapper(window.scriptlets.invoke({
        name: 'trusted-set-constant',
        args: ['googletag.rewardPayload', '{"type":"coins","amount":20}'],
    }));
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const event = await grantRewarded(googletag, recordEvents(googletag));
    assert.deepEqual(event?.payload, COINS, 'the trusted-set-constant rule gives the payload');
});

test('googletag.rewardPayload is not read for a slot destroyed before its grant', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    // e.g. a getter of the page which gives the next reward of a list on each read
    const rewards = [{ ...COINS }, { type: 'gems', amount: 100 }];
    let reads = 0;
    Object.defineProperty(googletag, 'rewardPayload', {
        configurable: true,
        get() {
            reads += 1;
            return rewards.shift();
        },
    });
    const first = defineRewarded(googletag);
    const second = defineRewarded(googletag, '/1234567/second');
    // each ready event is made visible, and the first slot is destroyed right after, before its grant
    googletag.pubads().addEventListener('rewardedSlotReady', (event) => {
        event.makeRewardedVisible();
        if (event.slot === first) {
            googletag.destroySlots([first]);
        }
    });
    const log = recordEvents(googletag);
    const otherListenerEvents = [];
    googletag.pubads().addEventListener('rewardedSlotGranted', (event) => {
        otherListenerEvents.push(event);
    });
    const clock = stubRewardClock(true);
    try {
        googletag.display(first);
        googletag.display(second);
        await waitForEvents();
        clock.runHeld();
    } finally {
        clock.restore();
    }
    const grants = log.filter((entry) => entry.name === 'rewardedSlotGranted');
    assert.deepEqual(grants.map((entry) => entry.event.slot), [second], 'only the slot which is kept is granted');
    assert.deepEqual(grants[0]?.event.payload, COINS, 'with the first reward of the getter');
    assert.strictEqual(otherListenerEvents[0], grants[0]?.event, 'all listeners of the grant get the same event');
    assert.strictEqual(reads, 1, 'the getter is read once, for the grant');
});

test('A getter of googletag.rewardPayload which destroys the slot cancels the grant', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const slot = defineRewarded(googletag);
    let reads = 0;
    Object.defineProperty(googletag, 'rewardPayload', {
        configurable: true,
        get() {
            reads += 1;
            googletag.destroySlots([slot]);
            return { ...COINS };
        },
    });
    const log = recordEvents(googletag);
    const clock = stubRewardClock(true);
    try {
        googletag.display(slot);
        await waitForEvents();
        assert.true(log[0]?.event.makeRewardedVisible(), 'the ad is made visible');
        clock.runHeld();
    } finally {
        clock.restore();
    }
    assert.strictEqual(reads, 1, 'the getter is read for the grant');
    assert.deepEqual(namesOf(log), ['rewardedSlotReady'], 'nothing is fired after the getter destroys the slot');
});

test('An invalid googletag.rewardPayload gives the payload null', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    const invalidValues = [
        ['undefined', undefined],
        ['null', null],
        ['a string', 'coins'],
        ['a number', 20],
        ['an empty array', []],
        ['an array with the type and the amount', Object.assign(['coins', 20], COINS)],
        ['a function with the type and the amount', Object.assign(() => {}, COINS)],
        ['an object without an amount', { type: 'coins' }],
        ['an object without a type', { amount: 20 }],
        ['a type which is not a string', { type: 1, amount: 20 }],
        ['an amount which is a string', { type: 'coins', amount: '20' }],
        ['an amount of NaN', { type: 'coins', amount: NaN }],
        ['an amount of Infinity', { type: 'coins', amount: Infinity }],
        ['an amount of null', { type: 'coins', amount: null }],
    ];
    // eslint-disable-next-line no-restricted-syntax
    for (const [label, value] of invalidValues) {
        googletag.rewardPayload = value;
        // eslint-disable-next-line no-await-in-loop
        const event = await grantRewarded(googletag, log);
        assert.strictEqual(event?.payload, null, `${label} gives null`);
    }
});

test('A getter of googletag.rewardPayload which throws gives null, and nothing is thrown', async (assert) => {
    evalWrapper(redirects.getRedirect(name).content);
    const { googletag } = window;
    const log = recordEvents(googletag);
    const throwing = () => {
        throw new Error('getter of the page');
    };
    const cases = [
        ['rewardPayload', () => {
            Object.defineProperty(googletag, 'rewardPayload', { configurable: true, get: throwing });
        }],
        ['type', () => {
            Object.defineProperty(googletag, 'rewardPayload', {
                configurable: true,
                value: Object.defineProperty({ amount: 20 }, 'type', { get: throwing }),
            });
        }],
        ['amount', () => {
            Object.defineProperty(googletag, 'rewardPayload', {
                configurable: true,
                value: Object.defineProperty({ type: 'coins' }, 'amount', { get: throwing }),
            });
        }],
        ['the descriptor', () => {
            Object.defineProperty(googletag, 'rewardPayload', {
                configurable: true,
                value: new Proxy({ ...COINS }, { getOwnPropertyDescriptor: throwing }),
            });
        }],
    ];
    const nativeOnError = window.onerror;
    const uncaught = [];
    try {
        window.onerror = (message) => {
            uncaught.push(message);
            return true;
        };
        // eslint-disable-next-line no-restricted-syntax
        for (const [property, setUp] of cases) {
            setUp();
            const count = log.length;
            let result;
            try {
                // eslint-disable-next-line no-await-in-loop
                result = await grantRewarded(googletag, log);
            } catch (e) {
                result = e;
            }
            assert.strictEqual(result?.payload, null, `a getter of ${property} which throws gives null`);
            assert.deepEqual(
                namesOf(log.slice(count)),
                ['rewardedSlotReady', ...REWARD_EVENTS],
                'and the reward events are fired',
            );
        }
    } finally {
        window.onerror = nativeOnError;
    }
    assert.deepEqual(uncaught, [], 'no error is uncaught on the page');
});

// Google's sample "Display a rewarded ad" with the scriptlet at document start and the rule of the payload:
// https://googleads.github.io/google-publisher-tag-samples/display-rewarded-ad/js/demo.html
test('Google\'s rewarded sample started during loading shows the offer and the reward', async (assert) => {
    const restoreReadyState = stubReadyState('loading');
    const clock = stubRewardClock(true);
    try {
        evalWrapper(window.scriptlets.invoke({
            name: 'trusted-set-constant',
            args: ['googletag.rewardPayload', '{"type":"coins","amount":20}'],
        }));
        evalWrapper(window.scriptlets.invoke({ name }));

        // the script in the head of the sample, whose functions look up the elements of its body
        window.googletag = window.googletag || { cmd: [] };
        let rewardedSlot;
        let rewardPayload;
        const byId = (id) => document.getElementById(id);
        const displayModal = (type = '', message = '') => {
            byId('modal').removeAttribute('data-type');
            if (type) {
                byId('modalMessage').textContent = message;
                byId('modal').setAttribute('data-type', type);
            }
        };
        const updateStatus = (message) => {
            byId('status').textContent = message;
        };
        const dismissRewardedAd = () => {
            if (rewardPayload) {
                displayModal('grant', `You have been rewarded ${rewardPayload.amount} ${rewardPayload.type}!`);
                rewardPayload = null;
            } else {
                displayModal();
            }
            updateStatus('Rewarded ad has been closed.');
            if (rewardedSlot) {
                window.googletag.destroySlots([rewardedSlot]);
            }
        };
        window.googletag.cmd.push(() => {
            const { googletag } = window;
            rewardedSlot = googletag.defineOutOfPageSlot(
                '/22639388115/rewarded_web_example',
                googletag.enums.OutOfPageFormat.REWARDED,
            );
            rewardedSlot.addService(googletag.pubads());
            googletag.pubads().addEventListener('rewardedSlotReady', (event) => {
                updateStatus('Rewarded ad slot is ready.');
                byId('watchAdButton').onclick = () => {
                    event.makeRewardedVisible();
                    displayModal();
                    updateStatus('Rewarded ad is active.');
                };
                displayModal('reward', 'Watch an ad to receive a special reward?');
            });
            googletag.pubads().addEventListener('rewardedSlotClosed', dismissRewardedAd);
            googletag.pubads().addEventListener('rewardedSlotGranted', (event) => {
                rewardPayload = event.payload;
                updateStatus('Reward granted.');
            });
            googletag.enableServices();
            googletag.display(rewardedSlot);
        });
        await waitForEvents();

        // the body of the sample is parsed
        const body = addElement('rewarded-sample');
        body.innerHTML = '<h1 id="status"></h1><div id="modal"><p id="modalMessage"></p>'
            + '<input type="button" id="watchAdButton" value="Yes"></div>';
        await finishParsing(restoreReadyState, []);
        await sleep(0);
        assert.strictEqual(byId('status').textContent, 'Rewarded ad slot is ready.', 'the ad is ready');
        assert.strictEqual(byId('modal').getAttribute('data-type'), 'reward', 'the offer is shown');

        // the user clicks "Yes"
        byId('watchAdButton').click();
        assert.strictEqual(byId('status').textContent, 'Rewarded ad is active.', 'the ad is active');
        clock.runHeld();
        assert.strictEqual(byId('modal').getAttribute('data-type'), 'grant', 'the reward is shown');
        assert.strictEqual(byId('modalMessage').textContent, 'You have been rewarded 20 coins!', 'with the payload');
        assert.strictEqual(byId('status').textContent, 'Rewarded ad has been closed.', 'the ad is closed');
    } finally {
        clock.restore();
        restoreReadyState();
    }
});
