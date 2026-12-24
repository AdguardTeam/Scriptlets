import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

type ResourceTimingEntry = {
    name: string;
    startTime?: number | null;
};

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

    const setupFallback = async (entries: ResourceTimingEntry[]) => {
        setDescriptor(window, 'PerformanceObserver', { writable: true, value: undefined });
        const getEntriesByType = vi.fn((type: string) => (
            type === 'resource' ? [...entries] : []
        ));
        setDescriptor(performance, 'getEntriesByType', {
            writable: true,
            value: getEntriesByType,
        });
        const clearResourceTimings = vi.fn(() => {
            entries.length = 0;
        });
        setDescriptor(performance, 'clearResourceTimings', {
            writable: true,
            value: clearResourceTimings,
        });
        const helpers = await import('../helpers');
        return { clearResourceTimings, helpers };
    };

    it('records new resource timing entries without duplicates and survives a cleared buffer '
        + 'when PerformanceObserver is unavailable', async () => {
        const urlBefore = 'https://example.com/before.js';
        const urlOne = 'https://example.com/one.js';
        const urlTwo = 'https://example.com/two.js';
        const entries: ResourceTimingEntry[] = [{ name: urlBefore }, { name: urlBefore }];
        const { clearResourceTimings, helpers } = await setupFallback(entries);
        expect(helpers.HAS_RESOURCE_OBSERVER).toBe(false);
        expect(helpers.HAS_RESOURCE_TIMING).toBe(true);

        const recorder = helpers.recordPageEffects();
        expect(recorder.getRecords()).toEqual([]);

        entries.push({ name: urlOne }, { name: urlOne });
        expect(recorder.getRecords()).toEqual([`resource:${urlOne}`, `resource:${urlOne}`]);
        expect(recorder.getRecords()).toEqual([`resource:${urlOne}`, `resource:${urlOne}`]);

        entries.length = 0;
        expect(recorder.getRecords()).toEqual([`resource:${urlOne}`, `resource:${urlOne}`]);

        entries.push({ name: urlTwo });
        expect(recorder.getRecords()).toEqual([
            `resource:${urlOne}`,
            `resource:${urlOne}`,
            `resource:${urlTwo}`,
        ]);
        recorder.stop();
        expect(clearResourceTimings).not.toHaveBeenCalled();
    });

    it('records an entry loaded before clearResourceTimings is called before the first read', async () => {
        const url = 'https://example.com/cleared-before-read.js';
        const entries: ResourceTimingEntry[] = [];
        const { helpers } = await setupFallback(entries);
        const recorder = helpers.recordPageEffects();

        entries.push({ name: url });
        performance.clearResourceTimings();
        expect(entries).toEqual([]);
        expect(recorder.getRecords()).toEqual([`resource:${url}`]);
        expect(recorder.getRecords()).toEqual([`resource:${url}`]);
        recorder.stop();
    });

    it('records a reloaded URL after clearResourceTimings without a numeric startTime', async () => {
        const url = 'https://example.com/reloaded.js';
        const entries: ResourceTimingEntry[] = [];
        const { helpers } = await setupFallback(entries);
        const recorder = helpers.recordPageEffects();

        entries.push({ name: url });
        expect(recorder.getRecords()).toEqual([`resource:${url}`]);
        entries.push({ name: url });
        expect(recorder.getRecords()).toEqual([`resource:${url}`, `resource:${url}`]);

        // the buffer is cleared and the same URL is loaded before the next read
        entries.splice(0, entries.length, { name: url });
        expect(recorder.getRecords()).toEqual([
            `resource:${url}`,
            `resource:${url}`,
            `resource:${url}`,
        ]);

        entries.length = 0;
        expect(recorder.getRecords()).toEqual([
            `resource:${url}`,
            `resource:${url}`,
            `resource:${url}`,
        ]);
        entries.push({ name: url });
        expect(recorder.getRecords()).toEqual([
            `resource:${url}`,
            `resource:${url}`,
            `resource:${url}`,
            `resource:${url}`,
        ]);
        recorder.stop();
    });

    it('records two entries with the same name and non-numeric startTime', async () => {
        const url = 'https://example.com/same-start.js';
        const entries: ResourceTimingEntry[] = [];
        const { helpers } = await setupFallback(entries);
        const recorder = helpers.recordPageEffects();

        entries.push({ name: url, startTime: null }, { name: url, startTime: null });
        expect(recorder.getRecords()).toEqual([`resource:${url}`, `resource:${url}`]);
        expect(recorder.getRecords()).toEqual([`resource:${url}`, `resource:${url}`]);
        recorder.stop();
    });

    it('records a reloaded URL after clearResourceTimings with equal or increased buffer counts', async () => {
        const url = 'https://example.com/cleared.js';
        const entries: ResourceTimingEntry[] = [];
        const { clearResourceTimings, helpers } = await setupFallback(entries);
        const recorder = helpers.recordPageEffects();

        entries.push({ name: url });
        expect(recorder.getRecords()).toEqual([`resource:${url}`]);

        performance.clearResourceTimings();
        entries.push({ name: url });
        expect(recorder.getRecords()).toEqual([`resource:${url}`, `resource:${url}`]);

        performance.clearResourceTimings();
        entries.push({ name: url }, { name: url });
        expect(recorder.getRecords()).toEqual([
            `resource:${url}`,
            `resource:${url}`,
            `resource:${url}`,
            `resource:${url}`,
        ]);
        expect(recorder.getRecords()).toEqual([
            `resource:${url}`,
            `resource:${url}`,
            `resource:${url}`,
            `resource:${url}`,
        ]);
        expect(clearResourceTimings).toHaveBeenCalledTimes(2);
        recorder.stop();
    });

    it('records two entries with the same name and startTime', async () => {
        const url = 'https://example.com/same-start-time.js';
        const entries: ResourceTimingEntry[] = [];
        const { helpers } = await setupFallback(entries);
        const recorder = helpers.recordPageEffects();

        entries.push({ name: url, startTime: 5 }, { name: url, startTime: 5 });
        expect(recorder.getRecords()).toEqual([`resource:${url}`, `resource:${url}`]);
        expect(recorder.getRecords()).toEqual([`resource:${url}`, `resource:${url}`]);
        recorder.stop();
    });

    it('records a URL from the buffer before recording when it is loaded again', async () => {
        const url = 'https://example.com/repeated.js';
        const entries: ResourceTimingEntry[] = [{ name: url, startTime: 1 }];
        const { helpers } = await setupFallback(entries);
        const recorder = helpers.recordPageEffects();
        expect(recorder.getRecords()).toEqual([]);

        entries.push({ name: url, startTime: 2 });
        expect(recorder.getRecords()).toEqual([`resource:${url}`]);
        expect(recorder.getRecords()).toEqual([`resource:${url}`]);
        recorder.stop();
    });

    it('records each load of the same URL after recording starts', async () => {
        const url = 'https://example.com/multiple.js';
        const entries: ResourceTimingEntry[] = [];
        const { helpers } = await setupFallback(entries);
        const recorder = helpers.recordPageEffects();

        entries.push({ name: url, startTime: 10 }, { name: url, startTime: 20 });
        expect(recorder.getRecords()).toEqual([`resource:${url}`, `resource:${url}`]);
        expect(recorder.getRecords()).toEqual([`resource:${url}`, `resource:${url}`]);
        recorder.stop();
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
