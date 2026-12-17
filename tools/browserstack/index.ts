/* eslint-disable no-console */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Local } from 'browserstack-local';
import dotenv from 'dotenv';

import { server, start } from '../../tests/server';
import {
    parseConcurrency,
    resolveCredentials,
    selectTargets,
    SMOKE_TEST_FILE,
    SMOKE_WATCHDOG_MINUTES,
} from './config';
import {
    cleanupResources,
    createDriverFactory,
    getTestFiles,
    requestShutdown,
    startTunnel,
    startWatchdog,
    type RunResources,
} from './resources';
import {
    assertRunPassed,
    formatRunReport,
    formatTargetReport,
    getInitialFullTimeouts,
    redactSecrets,
    writeRunReport,
} from './results';
import { runTargets } from './runner';
import { type BrowserStackCredentials, type RunOptions, type RunReport } from './types';

const DEFAULT_OUTPUT_DIR = 'artifacts/browserstack';
const WATCHDOG_HARD_EXIT_MS = 10000;

/**
 * Parses CLI arguments into run options.
 *
 * @param argv Command-line arguments without the executable and script.
 * @returns Run options.
 * @throws When an argument is unknown or incomplete.
 */
const parseCliArguments = (argv: string[]): RunOptions => {
    let smoke = false;
    let targetId: string | undefined;
    let concurrencyRaw: string | undefined;
    let outputDir = DEFAULT_OUTPUT_DIR;

    const requireValue = (index: number, flag: string): string => {
        const value = argv[index + 1];
        if (!value || value.startsWith('--')) {
            throw new Error(`${flag} requires a value`);
        }
        return value;
    };

    for (let index = 0; index < argv.length; index += 1) {
        const argument = argv[index];
        if (argument === '--smoke') {
            smoke = true;
        } else if (argument === '--target') {
            targetId = requireValue(index, '--target');
            index += 1;
        } else if (argument.startsWith('--target=')) {
            targetId = argument.slice('--target='.length);
            if (!targetId) {
                throw new Error('--target requires a value');
            }
        } else if (argument === '--concurrency') {
            concurrencyRaw = requireValue(index, '--concurrency');
            index += 1;
        } else if (argument.startsWith('--concurrency=')) {
            concurrencyRaw = argument.slice('--concurrency='.length);
        } else if (argument === '--output-dir') {
            outputDir = requireValue(index, '--output-dir');
            index += 1;
        } else if (argument.startsWith('--output-dir=')) {
            outputDir = argument.slice('--output-dir='.length);
            if (!outputDir) {
                throw new Error('--output-dir requires a value');
            }
        } else {
            throw new Error(`Unknown argument: ${argument}`);
        }
    }

    if (!smoke) {
        throw new Error('Specify --smoke to run the BrowserStack smoke check');
    }
    return {
        mode: 'smoke',
        targetId,
        concurrency: parseConcurrency(concurrencyRaw),
        outputDir,
    };
};

/**
 * Creates empty run resources.
 *
 * @returns Run resources.
 */
const createRunResources = (): RunResources => ({
    activeDrivers: new Set(),
    server: null,
    tunnel: null,
    tunnelStartPromise: null,
    pendingTunnelProcess: null,
    cleanupPromise: null,
    shuttingDown: false,
});

/**
 * Runs BrowserStack tests according to the provided options.
 *
 * In CI without credentials the run is skipped with a warning and returns
 * null. Locally missing credentials raise an error before test files or
 * connections are touched. The returned report is always saved before a failed
 * run raises an error.
 *
 * @param options Run options.
 * @returns Run report, or null for a CI skip.
 * @throws When credentials are missing locally, configuration is invalid, or
 * the run fails.
 */
export const executeRun = async (options: RunOptions): Promise<RunReport | null> => {
    dotenv.config();
    const isCi = process.env.GITHUB_ACTIONS === 'true';
    const credentials = resolveCredentials(process.env, isCi);
    if (!credentials) {
        console.log(
            '::warning::BrowserStack tests skipped — '
            + 'BROWSERSTACK_USER and BROWSERSTACK_KEY are not configured',
        );
        return null;
    }
    if (options.mode !== 'smoke') {
        throw new Error('Only smoke mode is implemented');
    }

    const targets = selectTargets(options.targetId);
    const concurrency = parseConcurrency(options.concurrency);
    const allFiles = getTestFiles();
    const files = [SMOKE_TEST_FILE];
    const pageCount = allFiles.length;
    const watchdogMinutes = SMOKE_WATCHDOG_MINUTES;
    const resources = createRunResources();
    const runId = randomUUID();
    const localIdentifier = `scriptlets-${runId}`;
    const buildName = `Scriptlets ${options.mode} ${runId}`;
    const runStartedAt = Date.now();
    let hardExitTimer: NodeJS.Timeout | null = null;
    let watchdogTriggered = false;
    let runError: unknown;
    let report: RunReport | null = null;

    const watchdogCancel = startWatchdog(watchdogMinutes * 60 * 1000, async () => {
        watchdogTriggered = true;
        process.exitCode = 1;
        console.log(`BrowserStack watchdog expired after ${watchdogMinutes} minutes`);
        requestShutdown(resources);
        hardExitTimer = setTimeout(() => {
            process.exit(1);
        }, WATCHDOG_HARD_EXIT_MS);
        try {
            await cleanupResources(resources);
        } catch (caught) {
            const message = caught instanceof Error ? caught.message : String(caught);
            console.error(`BrowserStack watchdog cleanup failed: ${redactSecrets(message, credentials)}`);
        }
    });

    try {
        resources.server = server.init();
        const actualPort = await start(resources.server, 0);
        const tunnel = new Local();
        await startTunnel(tunnel, credentials.key, localIdentifier, resources);
        const createDriver = createDriverFactory(
            credentials,
            localIdentifier,
            buildName,
            resources,
        );
        const results = await runTargets(
            targets,
            files,
            `http://127.0.0.1:${actualPort}`,
            createDriver,
            concurrency,
            (result) => {
                console.log(formatTargetReport(result, credentials));
            },
            () => !resources.shuttingDown,
        );
        report = {
            mode: options.mode,
            durationMs: Date.now() - runStartedAt,
            pageCount,
            concurrency,
            targets: results,
        };
        console.log(formatRunReport(report, credentials));
        await writeRunReport(report, options.outputDir, credentials);
        assertRunPassed(report);
        if (report.mode === 'smoke') {
            const timeouts = getInitialFullTimeouts();
            await writeRunReport(report, options.outputDir, credentials, timeouts);
        }
    } catch (caught) {
        runError = caught;
    }

    try {
        await cleanupResources(resources, runError);
    } catch (cleanupError) {
        runError = cleanupError;
    } finally {
        watchdogCancel();
        if (hardExitTimer) {
            clearTimeout(hardExitTimer);
        }
    }

    if (runError) {
        // eslint-disable-next-line @typescript-eslint/no-throw-literal
        throw runError;
    }
    if (watchdogTriggered) {
        throw new Error(`BrowserStack watchdog expired after ${watchdogMinutes} minutes`);
    }
    if (!report) {
        throw new Error('BrowserStack run did not produce a report');
    }
    return report;
};

/**
 * Entry point of the BrowserStack CLI.
 *
 * @param argv Command-line arguments without the executable and script.
 * @returns Promise resolved when the run completes.
 */
export const main = async (argv: string[] = process.argv.slice(2)): Promise<void> => {
    try {
        const options = parseCliArguments(argv);
        await executeRun(options);
    } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught);
        const credentials: BrowserStackCredentials = {
            user: process.env.BROWSERSTACK_USER ?? '',
            key: process.env.BROWSERSTACK_KEY ?? '',
        };
        console.error(`BrowserStack run failed: ${redactSecrets(message, credentials)}`);
        process.exitCode = 1;
    }
};

const isEntryPoint = (): boolean => {
    const scriptPath = process.argv[1];
    if (!scriptPath) {
        return false;
    }
    try {
        return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(scriptPath);
    } catch {
        return false;
    }
};

if (isEntryPoint()) {
    main().catch((caught) => {
        const message = caught instanceof Error ? caught.message : String(caught);
        console.error(`BrowserStack run failed: ${message}`);
        process.exitCode = 1;
    });
}
