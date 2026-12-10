/* eslint-disable no-underscore-dangle */
import { runScriptlet, clearGlobalProps, isSafariBrowser } from '../helpers';

const { test, module } = QUnit;
const name = 'set-session-storage-item';

const beforeEach = () => {
    window.__debug = () => {
        window.hit = 'FIRED';
    };
};

const afterEach = () => {
    clearGlobalProps('hit', '__debug');
};

module(name, { beforeEach, afterEach });

const clearStorageItem = (cName) => {
    window.sessionStorage.removeItem(cName);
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
            name: 'ubo-set-session-storage-item.js',
            engine: 'test',
            verbose: true,
        };

        const codeByAdgParams = window.scriptlets.invoke(adgParams);
        const codeByUboParams = window.scriptlets.invoke(uboParams);

        assert.strictEqual(codeByAdgParams, codeByUboParams, 'ubo name - ok');
    });

    test('Set sessionStorage key with valid value', (assert) => {
        let cName = '__test-item_true';
        let cValue = 'true';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'true', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_false';
        cValue = 'false';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'false', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_null';
        cValue = 'null';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'null', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_undefined';
        cValue = 'undefined';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'undefined', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_emptyObj';
        cValue = 'emptyObj';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), '{}', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_emptyArr';
        cValue = 'emptyArr';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), '[]', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_emptyStr';
        cValue = '';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), '', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_int';
        cValue = '15';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), '15', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_yes';
        cValue = 'yes';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'yes', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_no';
        cValue = 'no';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'no', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_on';
        cValue = 'on';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'on', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_ON';
        cValue = 'ON';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'ON', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_off';
        cValue = 'off';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'off', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_accept';
        cValue = 'accept';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'accept', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_accepted';
        cValue = 'accepted';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'accepted', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_reject';
        cValue = 'reject';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'reject', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_rejected';
        cValue = 'rejected';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'rejected', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_allowed';
        cValue = 'allowed';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'allowed', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_denied';
        cValue = 'denied';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'denied', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_forbidden';
        cValue = 'forbidden';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'forbidden', 'sessionStorage item has been set');
        clearStorageItem(cName);

        cName = '__test-item_forever';
        cValue = 'forever';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), 'forever', 'sessionStorage item has been set');
        clearStorageItem(cName);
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

    test.each('Set sessionStorage key with value allowed in set-cookie', cookieKeywordValues, (assert, value) => {
        const itemName = `__test-item_cookie_keyword_${value}`;
        runScriptlet(name, [itemName, value]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(itemName), value, 'sessionStorage item has been set as given');
        clearStorageItem(itemName);
    });

    test('Set sessionStorage key with null and undefined in any case, and integer', (assert) => {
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
                window.sessionStorage.getItem(itemName),
                expected,
                `sessionStorage item has been set for '${value}'`,
            );
            clearStorageItem(itemName);
            clearGlobalProps('hit');
        });
    });

    test('Pass integer to setItem() of sessionStorage as given, as a string', (assert) => {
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

    test.each('Set sessionStorage key with literal or value in double quotes', literalValues, (assert, value) => {
        const itemName = `__test-item_literal_${literalValues.indexOf(value)}`;
        runScriptlet(name, [itemName, value]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(itemName), value, 'sessionStorage item has been set as given');
        clearStorageItem(itemName);
    });

    test('Do not set sessionStorage key with invalid value in double quotes', (assert) => {
        ['"emptyArr"', '"32768"', '"""', '"no', '""no""'].forEach((value, index) => {
            const itemName = `__test-item_invalid_quoted_${index}`;
            runScriptlet(name, [itemName, value]);
            assert.strictEqual(window.hit, undefined, `Hit was not fired for '${value}'`);
            assert.strictEqual(
                window.sessionStorage.getItem(itemName),
                null,
                `sessionStorage item has not been set for '${value}'`,
            );
            clearStorageItem(itemName);
        });
    });

    test('Do not remove nor overwrite sessionStorage item with $REMOVE$ in other case or in quotes', (assert) => {
        const itemName = '__test-item_remove_other_case';
        const initialValue = 'initial';
        ['$REMOVE$', '$Remove$', '"$remove$"'].forEach((value) => {
            sessionStorage.setItem(itemName, initialValue);
            runScriptlet(name, [itemName, value]);
            assert.strictEqual(window.hit, undefined, `Hit was not fired for '${value}'`);
            assert.strictEqual(
                window.sessionStorage.getItem(itemName),
                initialValue,
                `sessionStorage item has been neither removed nor overwritten by '${value}'`,
            );
        });
        clearStorageItem(itemName);
    });

    test('Do not set sessionStorage key with invalid negative integer', (assert) => {
        ['-32768', '--1', '-1.5', '- 1'].forEach((value, index) => {
            const itemName = `__test-item_invalid_negative_${index}`;
            runScriptlet(name, [itemName, value]);
            assert.strictEqual(window.hit, undefined, `Hit was not fired for '${value}'`);
            assert.strictEqual(
                window.sessionStorage.getItem(itemName),
                null,
                `sessionStorage item has not been set for '${value}'`,
            );
            clearStorageItem(itemName);
        });
    });

    test('Set sessionStorage key with invalid value', (assert) => {
        let cName = '__test-item_arrayItem';
        let cValue = '["item"]';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, undefined, 'Hit was not fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), null, 'sessionStorage item has not been set');
        clearStorageItem(cName);

        cName = '__test-item_object';
        cValue = '{"key":value"}';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, undefined, 'Hit was not fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), null, 'sessionStorage item has not been set');
        clearStorageItem(cName);

        cName = '__test-item_str';
        cValue = 'test_string';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, undefined, 'Hit was not fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), null, 'sessionStorage item has not been set');
        clearStorageItem(cName);

        cName = '__test-item_bigInt';
        cValue = '999999';
        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, undefined, 'Hit was not fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), null, 'sessionStorage item has not been set');
        clearStorageItem(cName);
    });

    test('Remove item from sessionStorage', (assert) => {
        const cName = '__test-item_remove';
        const cValue = '$remove$';

        sessionStorage.setItem(cName, 'true');

        runScriptlet(name, [cName, cValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(cName), null, 'sessionStorage item has been removed');
        clearStorageItem(cName);
    });

    test('Remove item from sessionStorage - regexp', (assert) => {
        const iName = '/__test-.*_regexp/';
        const iValue = '$remove$';
        const firstRegexpStorageItem = '__test-first_item_remove_regexp';
        const secondRegexpStorageItem = '__test-second_item_remove_regexp';

        sessionStorage.setItem(firstRegexpStorageItem, '1');
        sessionStorage.setItem(secondRegexpStorageItem, '2');

        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(
            window.sessionStorage.getItem(firstRegexpStorageItem),
            null,
            'sessionStorage item has been removed',
        );
        assert.strictEqual(
            window.sessionStorage.getItem(secondRegexpStorageItem),
            null,
            'sessionStorage item has been removed',
        );
        clearStorageItem(firstRegexpStorageItem);
        clearStorageItem(secondRegexpStorageItem);
    });

    test('Remove item from sessionStorage - regexp with flag i', (assert) => {
        const iName = '/^__test-.*_regexp_case-insensitive/i';
        const iValue = '$remove$';
        const caseInsensitiveRegexpStorageItem = '__test-first_item_remove_regexp_CASE-inSensitive';

        sessionStorage.setItem(caseInsensitiveRegexpStorageItem, 'abc');

        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(
            window.sessionStorage.getItem(caseInsensitiveRegexpStorageItem),
            null,
            'sessionStorage item has been removed',
        );
        clearStorageItem(caseInsensitiveRegexpStorageItem);
    });

    test('Remove item from sessionStorage - not regexp, starts with forward slash', (assert) => {
        const iName = '/__test-';
        const iValue = '$remove$';

        sessionStorage.setItem(iName, '1');
        // should not be removed
        sessionStorage.setItem('/__test-2', '2');

        runScriptlet(name, [iName, iValue]);
        assert.strictEqual(window.hit, 'FIRED', 'Hit was fired');
        assert.strictEqual(window.sessionStorage.getItem(iName), null, 'sessionStorage item has been removed');
        assert.strictEqual(
            window.sessionStorage.getItem('/__test-2'),
            '2',
            'not matched sessionStorage item should not be removed',
        );
        clearStorageItem(iName);
        clearStorageItem('/__test-2');
    });
}
