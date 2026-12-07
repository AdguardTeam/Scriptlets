import { buildScriptlets, buildScriptletsList } from './build-scriptlets';
import { buildScriptletsFunc } from './build-funcs';
import { buildRedirectsMap } from './build-redirects-map';
import {
    buildClick2Load,
    buildRedirectsFiles,
    buildRedirectsList,
    prebuildRedirects,
} from './build-redirects';

/**
 * Build tasks which `scripts/test.js` runs before the tests are built,
 * in a module without side effects, so that their order can be tested.
 */

const buildScriptletsAndRedirectsLists = async () => {
    await Promise.all([buildRedirectsList(), buildScriptletsList()]);
};

export const allBuildTestTasks = [
    buildScriptletsAndRedirectsLists,
    buildScriptletsFunc,
    buildClick2Load,
    buildRedirectsMap,
    prebuildRedirects,
    buildRedirectsFiles,
    buildScriptlets,
];

export const scriptletsBuildTasks = [
    buildScriptletsList,
    buildScriptletsFunc,
    buildScriptlets,
];

export const redirectsBuildTasks = [
    buildRedirectsList,
    // builds the files of blocking redirects which `buildRedirectsMap` and `buildRedirectsFiles` read,
    // as they are stale after their source is changed, or missing if they have been removed
    buildClick2Load,
    buildRedirectsMap,
    prebuildRedirects,
    buildRedirectsFiles,
];
