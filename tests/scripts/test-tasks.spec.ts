import {
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import * as testTasks from '../../scripts/test-tasks';
import { buildClick2Load, buildRedirectsFiles } from '../../scripts/build-redirects';
import { buildRedirectsMap } from '../../scripts/build-redirects-map';

// `vi.mock()` is hoisted above the imports;
// the build modules are replaced, so that Rollup is not loaded and nothing is built
vi.mock('../../scripts/build-scriptlets', () => ({
    buildScriptlets: vi.fn(),
    buildScriptletsList: vi.fn(),
}));
vi.mock('../../scripts/build-funcs', () => ({
    buildScriptletsFunc: vi.fn(),
}));
vi.mock('../../scripts/build-redirects-map', () => ({
    buildRedirectsMap: vi.fn(),
}));
vi.mock('../../scripts/build-redirects', () => ({
    buildClick2Load: vi.fn(),
    buildRedirectsFiles: vi.fn(),
    buildRedirectsList: vi.fn(),
    prebuildRedirects: vi.fn(),
}));

describe('build tasks of the tests', () => {
    // these tasks read the files of blocking redirects by `getPreparedRedirects()`, which are stale after their
    // source is changed, e.g. in a run of the tests of one redirect, which the tests of CI do not cover,
    // as they run the full list
    // with their names, as a mock has none
    const readers = Object.entries({ buildRedirectsMap, buildRedirectsFiles });
    const listsWithReaders = Object.entries(testTasks)
        .filter((entry) => readers.some((reader) => entry[1].includes(reader[1])));

    it.each(listsWithReaders)('%s builds blocking redirects before they are read', (name, tasks) => {
        const click2LoadIndex = tasks.indexOf(buildClick2Load);
        expect(click2LoadIndex).toBeGreaterThanOrEqual(0);
        readers.forEach((reader) => {
            const readerIndex = tasks.indexOf(reader[1]);
            if (readerIndex !== -1) {
                expect(click2LoadIndex, `before ${reader[0]}`).toBeLessThan(readerIndex);
            }
        });
    });

    it('lists the readers in the tasks of all tests and of redirects', () => {
        readers.forEach((reader) => {
            expect(testTasks.allBuildTestTasks, reader[0]).toContain(reader[1]);
            expect(testTasks.redirectsBuildTasks, reader[0]).toContain(reader[1]);
        });
    });
});
