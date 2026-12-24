/* eslint-disable no-underscore-dangle */
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import { skipTest, testIf } from '../helpers';

interface SkipTestWindow {
    QUnit?: {
        skip: ReturnType<typeof vi.fn>;
        test: ReturnType<typeof vi.fn>;
    };
    __skipReasons?: Record<string, string | null>;
}

const getWindow = () => window as unknown as SkipTestWindow;

describe('skip test helpers', () => {
    let originalQUnit: unknown;
    let fakeQUnit: { skip: ReturnType<typeof vi.fn>; test: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        const testWindow = getWindow();
        originalQUnit = testWindow.QUnit;
        delete testWindow.__skipReasons;
        fakeQUnit = {
            skip: vi.fn(),
            test: vi.fn(),
        };
        testWindow.QUnit = fakeQUnit;
    });

    afterEach(() => {
        const testWindow = getWindow();
        delete testWindow.__skipReasons;
        if (originalQUnit === undefined) {
            delete testWindow.QUnit;
        } else {
            testWindow.QUnit = originalQUnit as SkipTestWindow['QUnit'];
        }
    });

    it('registers a skipped test and stores reason by full module path and test name', () => {
        skipTest('module > nested', 'test name', 'reason');

        expect(fakeQUnit.skip).toHaveBeenCalledTimes(1);
        expect(fakeQUnit.skip).toHaveBeenCalledWith('test name');
        expect(getWindow().__skipReasons).toEqual({
            'module > nested > test name': 'reason',
        });
    });

    it('stores null when skip reason is omitted', () => {
        skipTest('module', 'test name');

        expect(fakeQUnit.skip).toHaveBeenCalledWith('test name');
        expect(getWindow().__skipReasons).toEqual({
            'module > test name': null,
        });
    });

    it('throws on duplicate skipped test keys without registering another skip', () => {
        skipTest('module', 'test name', 'first reason');

        expect(() => skipTest('module', 'test name', 'second reason')).toThrow(
            /module > test name/,
        );
        expect(fakeQUnit.skip).toHaveBeenCalledTimes(1);
        expect(getWindow().__skipReasons).toEqual({
            'module > test name': 'first reason',
        });
    });

    it('registers a regular test when the condition is true and skips it with reason otherwise', () => {
        const callback = vi.fn();
        testIf(true, 'module', 'regular test', 'not supported', callback);

        expect(fakeQUnit.test).toHaveBeenCalledTimes(1);
        expect(fakeQUnit.test).toHaveBeenCalledWith('regular test', callback);
        expect(fakeQUnit.skip).not.toHaveBeenCalled();
        expect(getWindow().__skipReasons).toBeUndefined();

        testIf(false, 'module', 'skipped test', 'API missing', callback);

        expect(fakeQUnit.test).toHaveBeenCalledTimes(1);
        expect(fakeQUnit.skip).toHaveBeenCalledTimes(1);
        expect(fakeQUnit.skip).toHaveBeenCalledWith('skipped test');
        expect(getWindow().__skipReasons).toEqual({
            'module > skipped test': 'API missing',
        });
    });
});
