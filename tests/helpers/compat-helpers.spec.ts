import { describe, expect, it } from 'vitest';

import { getAttributeNames } from '../helpers';

describe('compatibility helpers', () => {
    it('returns attribute names from getAttributeNames when available and from attributes otherwise', () => {
        const element = document.createElement('div');
        element.setAttribute('id', 'first');
        element.setAttribute('data-second', '2');
        element.setAttribute('aria-hidden', 'true');
        const expected = ['id', 'data-second', 'aria-hidden'];

        expect(getAttributeNames(element)).toEqual(expected);
        expect(getAttributeNames(element)).toEqual(element.getAttributeNames());

        Object.defineProperty(element, 'getAttributeNames', {
            configurable: true,
            value: undefined,
        });
        expect(getAttributeNames(element)).toEqual(expected);
    });
});
