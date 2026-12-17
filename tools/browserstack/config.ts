import { type BrowserStackCredentials, type BrowserStackTarget } from './types';

/**
 * Supported BrowserStack targets: latest browsers and declared minimum versions.
 */
export const BROWSERSTACK_TARGETS: readonly BrowserStackTarget[] = [
    {
        id: 'chrome-latest',
        browserName: 'Chrome',
        browserVersion: 'latest',
        os: 'Windows',
        osVersion: '11',
    },
    {
        id: 'firefox-latest',
        browserName: 'Firefox',
        browserVersion: 'latest',
        os: 'Windows',
        osVersion: '11',
    },
    {
        id: 'edge-latest',
        browserName: 'Edge',
        browserVersion: 'latest',
        os: 'Windows',
        osVersion: '11',
    },
    {
        id: 'safari-latest',
        browserName: 'Safari',
        browserVersion: 'latest',
        os: 'OS X',
        osVersion: 'Sequoia',
    },
    {
        id: 'chrome-55',
        browserName: 'Chrome',
        browserVersion: '55',
        os: 'Windows',
        osVersion: '10',
    },
    {
        id: 'firefox-52',
        browserName: 'Firefox',
        browserVersion: '52',
        os: 'Windows',
        osVersion: '10',
    },
    {
        id: 'edge-80',
        browserName: 'Edge',
        browserVersion: '80',
        os: 'Windows',
        osVersion: '10',
    },
    {
        id: 'opera-42',
        browserName: 'Opera',
        browserVersion: '42',
        os: 'Windows',
        osVersion: '10',
    },
    {
        id: 'safari-13',
        browserName: 'Safari',
        browserVersion: '13',
        os: 'OS X',
        osVersion: 'Catalina',
    },
];

export const DEFAULT_CONCURRENCY = 3;
export const MAX_ATTEMPTS = 3;
export const PAGE_TIMEOUT_MS = 120000;
export const TUNNEL_STOP_TIMEOUT_MS = 10000;
export const SMOKE_WATCHDOG_MINUTES = 30;
export const SMOKE_JOB_TIMEOUT_MINUTES = 60;
export const INITIAL_FULL_WATCHDOG_MINUTES = 180;
export const JOB_SETUP_MINUTES = 30;
export const MAX_WATCHDOG_MINUTES = 330;
export const MAX_JOB_TIMEOUT_MINUTES = 360;
export const SMOKE_TEST_FILE = 'helpers-noop.html';

/**
 * Selects one exact target by id, or the whole matrix when no id is given.
 *
 * @param targetId Optional exact target id.
 * @returns Selected targets in matrix order.
 * @throws When the target id is unknown.
 */
export const selectTargets = (targetId?: string): BrowserStackTarget[] => {
    if (targetId === undefined) {
        return [...BROWSERSTACK_TARGETS];
    }
    const selected = BROWSERSTACK_TARGETS.find((target) => target.id === targetId);
    if (!selected) {
        const knownIds = BROWSERSTACK_TARGETS.map((target) => target.id).join(', ');
        throw new Error(`Unknown BrowserStack target "${targetId}". Known targets: ${knownIds}`);
    }
    return [selected];
};

/**
 * Parses a positive integer concurrency limit.
 *
 * @param raw Raw CLI or API value.
 * @returns Positive integer concurrency.
 * @throws When the value is not a positive integer.
 */
export const parseConcurrency = (raw?: string | number): number => {
    if (raw === undefined) {
        return DEFAULT_CONCURRENCY;
    }
    if (typeof raw === 'number') {
        if (Number.isInteger(raw) && raw > 0) {
            return raw;
        }
        throw new Error(`Invalid concurrency "${raw}": expected a positive integer`);
    }
    if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) {
        throw new Error(`Invalid concurrency "${raw}": expected a positive integer`);
    }
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        throw new Error(`Invalid concurrency "${raw}": expected a positive integer`);
    }
    return parsed;
};

/**
 * Resolves BrowserStack credentials from the environment.
 *
 * In CI missing credentials skip the run by returning null. Locally missing
 * credentials are an explicit error. Error messages never include values.
 *
 * @param env Environment variables.
 * @param isCi Whether the process runs in CI.
 * @returns Credentials or null for a CI skip.
 * @throws When credentials are incomplete outside CI.
 */
export const resolveCredentials = (
    env: NodeJS.ProcessEnv,
    isCi: boolean,
): BrowserStackCredentials | null => {
    const user = typeof env.BROWSERSTACK_USER === 'string' ? env.BROWSERSTACK_USER.trim() : '';
    const key = typeof env.BROWSERSTACK_KEY === 'string' ? env.BROWSERSTACK_KEY.trim() : '';
    if (user && key) {
        return { user, key };
    }
    if (isCi) {
        return null;
    }
    const missing = [
        user ? null : 'BROWSERSTACK_USER',
        key ? null : 'BROWSERSTACK_KEY',
    ].filter((name): name is string => name !== null);
    throw new Error(
        `Missing BrowserStack credentials: ${missing.join(', ')}. `
        + 'Set BROWSERSTACK_USER and BROWSERSTACK_KEY in the environment or .env file',
    );
};
