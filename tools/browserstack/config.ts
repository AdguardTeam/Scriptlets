import { BROWSERSTACK_ENV } from './constants';
import { type BrowserStackCredentials, type BrowserStackTarget } from './types';

/**
 * Supported BrowserStack targets: latest browsers and declared minimum versions.
 *
 * Opera 42 is excluded because BrowserStack only offers Opera 12.15 and 12.16.
 * The coverage gap is tracked separately by the lead.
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
        id: 'safari-13',
        browserName: 'Safari',
        browserVersion: '13',
        os: 'OS X',
        osVersion: 'Catalina',
    },
];

export const DEFAULT_CONCURRENCY = 1;
// The BrowserStack plan has parallel_sessions_max_allowed = 1, so do not
// create queued sessions in parallel: they overload the account queue.
export const MAX_CONCURRENCY = 1;
export const MAX_ATTEMPTS = 3;
export const SESSION_BUSY_RETRY_DELAY_MS = 10000;
export const PAGE_TIMEOUT_MS = 120000;
/**
 * Number of consecutive page timeouts after which a target stops; the
 * remaining pages stay `not-run`.
 */
export const MAX_CONSECUTIVE_TIMEOUTS = 3;
// BrowserStack Local can start slowly; the start callback timeout must cover
// that without waiting for the whole run watchdog.
export const TUNNEL_START_TIMEOUT_MS = 120000;
export const TUNNEL_STOP_TIMEOUT_MS = 10000;
// The hard-exit timer covers waiting for a late tunnel callback and the
// forced tunnel cleanup, plus a margin for reporting and cleanup finally.
export const WATCHDOG_HARD_EXIT_MS = (2 * TUNNEL_STOP_TIMEOUT_MS) + 10000;
export const SMOKE_WATCHDOG_MINUTES = 30;
// Initial full-run watchdog and job timeout recalculated for concurrency = 1
// from the measured smoke run and the all-pages audit. 180/210 stays within
// the 330/360-minute caps and covers the observed full page set with margin;
// the first green full run calibrates the values before nightly full runs.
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
 * Parses a positive integer concurrency limit within the BrowserStack plan limit.
 *
 * @param raw Raw CLI or API value.
 * @returns Concurrency, always 1 for the current BrowserStack plan.
 * @throws When the value is not a positive integer or exceeds the plan limit.
 */
export const parseConcurrency = (raw?: string | number): number => {
    if (raw === undefined) {
        return DEFAULT_CONCURRENCY;
    }
    let parsed: number;
    if (typeof raw === 'number') {
        parsed = raw;
    } else if (typeof raw === 'string' && /^[1-9]\d*$/.test(raw)) {
        parsed = Number(raw);
    } else {
        throw new Error(`Invalid concurrency "${raw}": expected a positive integer`);
    }
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
        throw new Error(`Invalid concurrency "${raw}": expected a positive integer`);
    }
    if (parsed > MAX_CONCURRENCY) {
        throw new Error(
            `Invalid concurrency "${raw}": BrowserStack plan allows only ${MAX_CONCURRENCY} parallel session`,
        );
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
    const rawUser = env[BROWSERSTACK_ENV.USER];
    const rawKey = env[BROWSERSTACK_ENV.KEY];
    const user = typeof rawUser === 'string' ? rawUser.trim() : '';
    const key = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (user && key) {
        return { user, key };
    }
    if (isCi) {
        return null;
    }
    const missing = [
        user ? null : BROWSERSTACK_ENV.USER,
        key ? null : BROWSERSTACK_ENV.KEY,
    ].filter((name) => name !== null);
    throw new Error(
        `Missing BrowserStack credentials: ${missing.join(', ')}. `
        + `Set ${BROWSERSTACK_ENV.USER} and ${BROWSERSTACK_ENV.KEY} in the environment or .env file`,
    );
};
