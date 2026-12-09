import { clearGlobalProps, getRedirectsInstance, evalWrapper } from '../helpers';

const { test, module } = QUnit;
const name = 'googletagservices-gpt';

const changingProps = ['googletag'];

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
