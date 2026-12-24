import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

const setDescriptor = (
    owner: object,
    property: string,
    descriptor: PropertyDescriptor,
): void => {
    Object.defineProperty(owner, property, {
        configurable: true,
        ...descriptor,
    });
};

describe('recordPageEffects resource timing fallback', () => {
    let savedPerformanceObserver: PropertyDescriptor | undefined;
    let savedGetEntriesByType: PropertyDescriptor | undefined;
    let savedClearResourceTimings: PropertyDescriptor | undefined;
    let savedLocalStorage: PropertyDescriptor | undefined;
    let savedSessionStorage: PropertyDescriptor | undefined;

    beforeEach(() => {
        vi.resetModules();
        savedPerformanceObserver = Object.getOwnPropertyDescriptor(window, 'PerformanceObserver');
        savedGetEntriesByType = Object.getOwnPropertyDescriptor(performance, 'getEntriesByType');
        savedClearResourceTimings = Object.getOwnPropertyDescriptor(
            performance,
            'clearResourceTimings',
        );
        savedLocalStorage = Object.getOwnPropertyDescriptor(window, 'localStorage');
        savedSessionStorage = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
        if (typeof window.localStorage === 'undefined') {
            setDescriptor(window, 'localStorage', { writable: true, value: { length: 0 } });
        }
        if (typeof window.sessionStorage === 'undefined') {
            setDescriptor(window, 'sessionStorage', { writable: true, value: { length: 0 } });
        }
    });

    afterEach(() => {
        if (savedLocalStorage) {
            Object.defineProperty(window, 'localStorage', savedLocalStorage);
        }
        if (savedSessionStorage) {
            Object.defineProperty(window, 'sessionStorage', savedSessionStorage);
        }
        if (savedPerformanceObserver) {
            Object.defineProperty(window, 'PerformanceObserver', savedPerformanceObserver);
        } else {
            delete (window as unknown as Record<string, unknown>).PerformanceObserver;
        }
        if (savedGetEntriesByType) {
            Object.defineProperty(performance, 'getEntriesByType', savedGetEntriesByType);
        } else {
            delete (performance as unknown as Record<string, unknown>).getEntriesByType;
        }
        if (savedClearResourceTimings) {
            Object.defineProperty(
                performance,
                'clearResourceTimings',
                savedClearResourceTimings,
            );
        } else {
            delete (performance as unknown as Record<string, unknown>).clearResourceTimings;
        }
    });

    it('records new resource timing names without duplicates and survives a cleared buffer '
        + 'when PerformanceObserver is unavailable', async () => {
        setDescriptor(window, 'PerformanceObserver', { writable: true, value: undefined });
        const entries: Array<{ name: string }> = [];
        const getEntriesByType = vi.fn((type: string) => (
            type === 'resource' ? [...entries] : []
        ));
        setDescriptor(performance, 'getEntriesByType', {
            writable: true,
            value: getEntriesByType,
        });
        const clearResourceTimings = vi.fn();
        setDescriptor(performance, 'clearResourceTimings', {
            writable: true,
            value: clearResourceTimings,
        });

        const helpers = await import('../helpers');
        expect(helpers.HAS_RESOURCE_OBSERVER).toBe(false);
        expect(helpers.HAS_RESOURCE_TIMING).toBe(true);

        const urlBefore = 'https://example.com/before.js';
        const urlOne = 'https://example.com/one.js';
        const urlTwo = 'https://example.com/two.js';
        entries.push({ name: urlBefore }, { name: urlBefore });
        const recorder = helpers.recordPageEffects();
        expect(recorder.getRecords()).toEqual([]);

        entries.push({ name: urlOne }, { name: urlOne });
        expect(recorder.getRecords()).toEqual([`resource:${urlOne}`]);
        expect(recorder.getRecords()).toEqual([`resource:${urlOne}`]);

        entries.length = 0;
        expect(recorder.getRecords()).toEqual([`resource:${urlOne}`]);

        entries.push({ name: urlTwo });
        expect(recorder.getRecords()).toEqual([
            `resource:${urlOne}`,
            `resource:${urlTwo}`,
        ]);
        recorder.stop();
        expect(clearResourceTimings).not.toHaveBeenCalled();
    });

    it('does not create a resource observer or touch resource timing when neither API is available', async () => {
        setDescriptor(window, 'PerformanceObserver', { writable: true, value: undefined });
        setDescriptor(performance, 'getEntriesByType', { writable: true, value: undefined });
        const clearResourceTimings = vi.fn();
        setDescriptor(performance, 'clearResourceTimings', {
            writable: true,
            value: clearResourceTimings,
        });

        const helpers = await import('../helpers');
        expect(helpers.HAS_RESOURCE_OBSERVER).toBe(false);
        expect(helpers.HAS_RESOURCE_TIMING).toBe(false);

        const recorder = helpers.recordPageEffects();
        expect(recorder.getRecords()).toEqual([]);
        expect(recorder.getRecords().some((entry) => entry.startsWith('resource:'))).toBe(false);
        recorder.stop();
        expect(clearResourceTimings).not.toHaveBeenCalled();
    });
});
