/* eslint-disable no-underscore-dangle */
import { runScriptlet, clearGlobalProps, isSafariBrowser } from '../helpers';

const { test, module } = QUnit;
const name = 'set-local-storage-item';

const beforeEach = () => {
    window.__debug = () => {
        window.hit = 'FIRED';
    };
};

const afterEach = () => {
    clearGlobalProps('hit', '__debug');
};

module(name, { beforeEach, afterEach });

const clearStorageItem = (iName) => {
    window.localStorage.removeItem(iName);
};

if (isSafariBrowser()) {
    // TODO: fix for safari 10
    test('unsupported', (assert) => {
        assert.ok(true, 'does not work in Safari 10');
    });
} else {
    test('Checking if alias name works', (assert) => {
        const adgParams = {
            name,
            engine: 'test',
            verbose: true,
        };
        const uboParams = {
            name: 'ubo-set-local-storage-item.js',
            engine: 'test',
            verbose: true,
        };

        const codeByAdgParams = window.scriptlets.invoke(adgParams);
        const codeByUboParams = window.scriptlets.invoke(uboParams);

        assert.strictEqual(codeByAdgParams, codeByUboParams, 'ubo name - ok');
    });

    test('Set localStorage key with valid value', (assert) => {
        let iName = '__test-item_true';
        let iValue = 'true';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'true', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_false';
        iValue = 'false';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'false', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_null';
        iValue = 'null';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'null', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_undefined';
        iValue = 'undefined';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'undefined', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_emptyObj';
        iValue = 'emptyObj';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), '{}', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_emptyArr';
        iValue = 'emptyArr';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), '[]', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_emptyStr';
        iValue = '';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), '', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_int';
        iValue = '15';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), '15', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_yes';
        iValue = 'yes';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'yes', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_no';
        iValue = 'no';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'no', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_on';
        iValue = 'on';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'on', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_ON';
        iValue = 'ON';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'ON', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_off';
        iValue = 'off';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'off', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_accept';
        iValue = 'accept';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'accept', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_accepted';
        iValue = 'accepted';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'accepted', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_reject';
        iValue = 'reject';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'reject', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_rejected';
        iValue = 'rejected';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'rejected', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_allowed';
        iValue = 'allowed';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'allowed', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_denied';
        iValue = 'denied';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'denied', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_forbidden';
        iValue = 'forbidden';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'forbidden', 'localStorage item has been set');
        clearStorageItem(iName);

        iName = '__test-item_forever';
        iValue = 'forever';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), 'forever', 'localStorage item has been set');
        clearStorageItem(iName);
    });

    // Values which were allowed only for set-cookie before
    // https://github.com/AdguardTeam/Scriptlets/issues/572
    const cookieKeywordValues = [
        'necessary',
        'NeCeSsArY',
        'declined',
        'Essential',
        'deny',
        'required',
        't',
        'Y',
        'ok',
        'notaccepted',
        'allow',
        'disallow',
        'enable',
        'enabled',
        'disable',
        'disabled',
        'hide',
        'hidden',
        'nonessential',
        'checked',
        'unchecked',
        'mandatory',
        'ALL',
        // the same as in uBO
        'approved',
        'Dismissed',
        'functional',
        'granted',
        'done',
        'decline',
        'closed',
        'agree',
    ];

    test.each('Set localStorage key with value allowed in set-cookie', cookieKeywordValues, (assert, value) => {
        const itemName = `__test-item_cookie_keyword_${value}`;
        runScriptlet(name, [itemName, value]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(itemName), value, 'localStorage item has been set as given');
        clearStorageItem(itemName);
    });

    test('Set localStorage key with null and undefined in any case, and integer', (assert) => {
        const values = [
            ['NULL', 'NULL'],
            ['Undefined', 'Undefined'],
            // integers are stored as given, e.g. with leading zeros
            ['0007', '0007'],
            ['00', '00'],
            ['32767', '32767'],
            ['-1', '-1'],
            ['-32767', '-32767'],
            ['-01', '-01'],
            ['-0', '-0'],
        ];
        values.forEach(([value, expected]) => {
            const itemName = `__test-item_value_${value}`;
            runScriptlet(name, [itemName, value]);
            assert.strictEqual(window.hit, 'FIRED', `Hit was fired for '${value}'`);
            assert.strictEqual(
                window.localStorage.getItem(itemName),
                expected,
                `localStorage item has been set for '${value}'`,
            );
            clearStorageItem(itemName);
            clearGlobalProps('hit');
        });
    });

    test('Pass integer to setItem() of localStorage as given, as a string', (assert) => {
        const itemName = '__test-item_integer_type';
        const nativeSetItem = Storage.prototype.setItem;
        const setItemArgs = [];
        Storage.prototype.setItem = function setItem(key, value) {
            if (key === itemName) {
                setItemArgs.push(value);
            }
            return nativeSetItem.call(this, key, value);
        };
        try {
            runScriptlet(name, [itemName, '0007']);
        } finally {
            Storage.prototype.setItem = nativeSetItem;
        }
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.deepEqual(setItemArgs, ['0007'], 'setItem() has been called with the string as given');
        clearStorageItem(itemName);
    });

    // Literals and values in double quotes are stored as given, as in uBO
    const literalValues = [
        '[]',
        '{}',
        '""',
        '"no"',
        '"Denied"',
        '"1"',
        '"00"',
        '"null"',
        '"[]"',
    ];

    test.each('Set localStorage key with literal or value in double quotes', literalValues, (assert, value) => {
        const itemName = `__test-item_literal_${literalValues.indexOf(value)}`;
        runScriptlet(name, [itemName, value]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(itemName), value, 'localStorage item has been set as given');
        clearStorageItem(itemName);
    });

    test('Do not set localStorage key with invalid value in double quotes', (assert) => {
        ['"emptyArr"', '"32768"', '"""', '"no', '""no""'].forEach((value, index) => {
            const itemName = `__test-item_invalid_quoted_${index}`;
            runScriptlet(name, [itemName, value]);
            assert.strictEqual(window.hit, undefined, `Hit was not fired for '${value}'`);
            assert.strictEqual(
                window.localStorage.getItem(itemName),
                null,
                `localStorage item has not been set for '${value}'`,
            );
            clearStorageItem(itemName);
        });
    });

    test('Do not remove nor overwrite localStorage item with $REMOVE$ in other case or in quotes', (assert) => {
        const itemName = '__test-item_remove_other_case';
        const initialValue = 'initial';
        ['$REMOVE$', '$Remove$', '"$remove$"'].forEach((value) => {
            localStorage.setItem(itemName, initialValue);
            runScriptlet(name, [itemName, value]);
            assert.strictEqual(window.hit, undefined, `Hit was not fired for '${value}'`);
            assert.strictEqual(
                window.localStorage.getItem(itemName),
                initialValue,
                `localStorage item has been neither removed nor overwritten by '${value}'`,
            );
        });
        clearStorageItem(itemName);
    });

    test('Do not set localStorage key with invalid negative integer', (assert) => {
        ['-32768', '--1', '-1.5', '- 1'].forEach((value, index) => {
            const itemName = `__test-item_invalid_negative_${index}`;
            runScriptlet(name, [itemName, value]);
            assert.strictEqual(window.hit, undefined, `Hit was not fired for '${value}'`);
            assert.strictEqual(
                window.localStorage.getItem(itemName),
                null,
                `localStorage item has not been set for '${value}'`,
            );
            clearStorageItem(itemName);
        });
    });

    test('Set localStorage key with invalid value', (assert) => {
        let iName = '__test-item_arrayItem';
        let iValue = '["item"]';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, undefined, 'Hit was not fired');
        assert.strictEqual(window.localStorage.getItem(iName), null, 'localStorage item has not been set');
        clearStorageItem(iName);

        iName = '__test-item_object';
        iValue = '{"key":value"}';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, undefined, 'Hit was not fired');
        assert.strictEqual(window.localStorage.getItem(iName), null, 'localStorage item has not been set');
        clearStorageItem(iName);

        iName = '__test-item_str';
        iValue = 'test_string';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, undefined, 'Hit was not fired');
        assert.strictEqual(window.localStorage.getItem(iName), null, 'localStorage item has not been set');
        clearStorageItem(iName);

        iName = '__test-item_bigInt';
        iValue = '999999';
        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, undefined, 'Hit was not fired');
        assert.strictEqual(window.localStorage.getItem(iName), null, 'localStorage item has not been set');
        clearStorageItem(iName);
    });

    test('Remove item from localStorage', (assert) => {
        const iName = '__test-item_remove';
        const iValue = '$remove$';

        localStorage.setItem(iName, 'true');

        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), null, 'localStorage item has been removed');
        clearStorageItem(iName);
    });

    test('Remove item from localStorage - regexp', (assert) => {
        const iName = '/__test-.*_regexp/';
        const iValue = '$remove$';
        const firstRegexpStorageItem = '__test-first_item_remove_regexp';
        const secondRegexpStorageItem = '__test-second_item_remove_regexp';

        localStorage.setItem(firstRegexpStorageItem, '1');
        localStorage.setItem(secondRegexpStorageItem, '2');

        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(
            window.localStorage.getItem(firstRegexpStorageItem),
            null,
            'localStorage item has been removed',
        );
        assert.strictEqual(
            window.localStorage.getItem(secondRegexpStorageItem),
            null,
            'localStorage item has been removed',
        );
        clearStorageItem(firstRegexpStorageItem);
        clearStorageItem(secondRegexpStorageItem);
    });

    test('Remove item from localStorage - regexp with flag i', (assert) => {
        const iName = '/^__test-.*_regexp_case-insensitive/i';
        const iValue = '$remove$';
        const caseInsensitiveRegexpStorageItem = '__test-first_item_remove_regexp_CASE-inSensitive';

        localStorage.setItem(caseInsensitiveRegexpStorageItem, 'abc');

        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(
            window.localStorage.getItem(caseInsensitiveRegexpStorageItem),
            null,
            'localStorage item has been removed',
        );
        clearStorageItem(caseInsensitiveRegexpStorageItem);
    });

    test('Remove item from localStorage - not regexp, starts with forward slash', (assert) => {
        const iName = '/__test-';
        const iValue = '$remove$';

        localStorage.setItem(iName, '1');
        // should not be removed
        localStorage.setItem('/__test-2', '2');

        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.localStorage.getItem(iName), null, 'localStorage item has been removed');
        assert.strictEqual(
            window.localStorage.getItem('/__test-2'),
            '2',
            'not matched localStorage item should not be removed',
        );
        clearStorageItem(iName);
        clearStorageItem('/__test-2');
    });
}
