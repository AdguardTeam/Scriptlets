/* eslint-disable no-underscore-dangle */
import { runScriptlet, clearGlobalProps, clearCookie } from '../helpers';

const { test, module } = QUnit;
const name = 'set-cookie';

const beforeEach = () => {
    window.__debug = () => {
        window.hit = 'FIRED';
    };
};

const afterEach = () => {
    clearGlobalProps('hit', '__debug');
};

module(name, { beforeEach, afterEach });

test('Checking if alias name works', (assert) => {
    const adgParams = {
        name,
        engine: 'test',
        verbose: true,
    };
    const uboParams = {
        name: 'ubo-set-cookie.js',
        engine: 'test',
        verbose: true,
    };

    const codeByAdgParams = window.scriptlets.invoke(adgParams);
    const codeByUboParams = window.scriptlets.invoke(uboParams);

    assert.strictEqual(codeByAdgParams, codeByUboParams, 'ubo name - ok');
});

const cookies = [
    ['__test-cookie_OK', 'OK'],
    ['__test-cookie_true', 'true'],
    ['__test-cookie_true', 't'],
    ['__test-cookie_false', 'false'],
    ['__test-cookie_false', 'f'],
    ['__test-cookie_no', 'no'],
    ['__test-cookie_n', 'n'],
    ['__test-cookie_Accept', 'Accept'],
    ['__test-cookie_Reject', 'Reject'],
    ['__test-cookie_allow', 'allow'],
    ['__test-cookie_deny', 'deny'],
    ['__test-cookie_dENy', 'dENy'],
    ['__test-cookie_denied', 'denied'],
    ['__test-cookie_0', '0'],
    ['__test-cookie_1', '1'],
    ['__test-cookie_on', 'on'],
    ['__test-cookie_off', 'off'],
    ['__test-cookie_accepted', 'accepted'],
    ['__test-cookie_notaccepted', 'notaccepted'],
    ['__test-cookie_rejected', 'rejected'],
    ['__test-cookie_allowed', 'allowed'],
    ['__test-cookie_disallow', 'disallow'],
    ['__test-cookie_enable', 'enable'],
    ['__test-cookie_enabled', 'enabled'],
    ['__test-cookie_disable', 'disable'],
    ['__test-cookie_disabled', 'disabled'],
    ['__test-cookie_necessary', 'necessary'],
    ['__test-cookie_required', 'required'],
    ['__test-cookie_hide', 'hide'],
    ['__test-cookie_hidden', 'hidden'],
    ['__test-cookie_essential', 'essential'],
    ['__test-cookie_nonessential', 'nonessential'],
    ['__test-cookie_checked', 'checked'],
    ['__test-cookie_unchecked', 'unchecked'],
    ['__test-cookie_forbidden', 'forbidden'],
    ['__test-cookie_forever', 'forever'],
    ['__test-cookie_emptyArray', 'emptyArr'],
    ['__test-cookie_emptyObject', 'emptyObj'],
    ['__test-cookie_all', 'all'],
    ['__test-cookie_mandatory', 'mandatory'],
    ['__test-cookie_declined', 'declined'],
    // the same as in uBO
    ['__test-cookie_approved', 'approved'],
    ['__test-cookie_disapproved', 'disapproved'],
    ['__test-cookie_dismiss', 'dismiss'],
    ['__test-cookie_dismissed', 'dismissed'],
    ['__test-cookie_none', 'none'],
    ['__test-cookie_functional', 'Functional'],
    ['__test-cookie_granted', 'granted'],
    ['__test-cookie_done', 'done'],
    ['__test-cookie_decline', 'decline'],
    ['__test-cookie_closed', 'closed'],
    ['__test-cookie_next', 'next'],
    ['__test-cookie_disagree', 'disagree'],
    ['__test-cookie_agree', 'AGREE'],
    ['__test-cookie_set', 'set'],
    ['__test-cookie_unset', 'unset'],
    ['__test-cookie_given', 'given'],
];

test.each('Set cookie with valid value', cookies, (assert, [cName, cValue]) => {
    const emptyArrValue = '[]';
    const emptyObjValue = '{}';

    runScriptlet(name, [cName, cValue]);
    assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
    switch (cValue) {
        case 'emptyArr':
            assert.strictEqual(
                document.cookie.includes(cName)
                && document.cookie.includes(emptyArrValue),
                true,
                'Cookie is set',
            );
            break;
        case 'emptyObj':
            assert.strictEqual(
                document.cookie.includes(cName)
                && document.cookie.includes(emptyObjValue),
                true,
                'Cookie is set');
            break;
        default:
            assert.strictEqual(
                document.cookie.includes(cName)
                && document.cookie.includes(cValue),
                true,
                'Cookie is set',
            );
    }
    clearCookie(cName);
});

// integers are set as given, e.g. with leading zeros
const integerCookies = [
    ['__test-cookie_integer_1', '-1'],
    ['__test-cookie_integer_2', '-32767'],
    ['__test-cookie_integer_3', '-01'],
    ['__test-cookie_integer_4', '-0'],
    ['__test-cookie_integer_5', '32767'],
    ['__test-cookie_integer_6', '00'],
    ['__test-cookie_integer_7', '0010000'],
];

test.each('Set cookie with integer value', integerCookies, (assert, [cName, cValue]) => {
    runScriptlet(name, [cName, cValue]);
    assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
    assert.ok(
        document.cookie.split('; ').includes(`${cName}=${cValue}`),
        `Cookie is set to '${cValue}'`,
    );
    clearCookie(cName);
});

// values in double quotes are set with the quotes, as in uBO
const quotedCookies = [
    ['__test-cookie_quoted_1', '"no"'],
    ['__test-cookie_quoted_2', '"Dismissed"'],
    ['__test-cookie_quoted_3', '"1"'],
    ['__test-cookie_quoted_4', '"-01"'],
];

test.each('Set cookie with value in double quotes', quotedCookies, (assert, [cName, cValue]) => {
    runScriptlet(name, [cName, cValue]);
    assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
    assert.ok(
        document.cookie.split('; ').includes(`${cName}=${cValue}`),
        `Cookie is set to '${cValue}'`,
    );
    clearCookie(cName);
});

const invalidCookieValues = [
    'approve',
    'dismis',
    '_pcbc',
    '32768',
    '-32768',
    '--1',
    '-1.5',
    '+1',
    'EMPTYARR',
    // quotes are not removed from aliases, and the range is checked without the quotes
    '"emptyArr"',
    '"32768"',
    '"no',
    '""no""',
    // values which are allowed only for storage scriptlets
    'undefined',
    'null',
    '$remove$',
    '',
    '[]',
    '{}',
    '""',
];

test.each('Set cookie with invalid value', invalidCookieValues, (assert, cValue) => {
    // cookie name is unique, as a value, e.g. empty string, may be a part of any other cookie
    const cName = `__test2-cookie_invalid_${invalidCookieValues.indexOf(cValue)}`;
    runScriptlet(name, [cName, cValue]);
    assert.strictEqual(window.hit, undefined, 'Hit was not fired');
    assert.strictEqual(document.cookie.includes(cName), false, 'Cookie has not been set');
    clearCookie(cName);
});
