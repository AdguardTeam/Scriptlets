/**
 * @file Tests of `stubReadyState()` of the test helpers, which are run by QUnit in a browser,
 * as in the tests which use it.
 */

import { stubReadyState } from '../helpers';

const { test, module } = QUnit;
const name = 'stubReadyState test helper';

module(name);

test('Sets the state of the document, and restores the getter of the prototype once', (assert) => {
    const nativeState = document.readyState;
    const restore = stubReadyState('loading');
    try {
        assert.strictEqual(document.readyState, 'loading', 'stubbed');
    } finally {
        restore();
    }
    assert.strictEqual(document.readyState, nativeState, 'restored');
    assert.false(Object.prototype.hasOwnProperty.call(document, 'readyState'), 'own property removed');

    // a stub of the test, which is restored as it is, also if a restore function is called again
    Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'interactive' });
    try {
        const restoreInner = stubReadyState('loading');
        assert.strictEqual(document.readyState, 'loading', 'stubbed over the stub of the test');
        restoreInner();
        assert.strictEqual(document.readyState, 'interactive', 'the stub of the test is restored');
        restore();
        assert.strictEqual(document.readyState, 'interactive', 'an earlier restore function does nothing again');
    } finally {
        delete document.readyState;
    }
});
