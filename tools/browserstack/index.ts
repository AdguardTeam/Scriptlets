/* eslint-disable no-console */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Local } from 'browserstack-local';
import dotenv from 'dotenv';

import { server, start } from '../../tests/server';
import {
    JOB_SETUP_MINUTES,
    MAX_WATCHDOG_MINUTES,
    parseConcurrency,
    resolveCredentials,
    selectTargets,
    SMOKE_TEST_FILE,
    SMOKE_WATCHDOG_MINUTES,
    WATCHDOG_HARD_EXIT_MS,
} from './config';
import { BROWSERSTACK_ENV, RUN_MODE } from './constants';
import { createNotRunTargetReport, getErrorMessage } from './helpers';
import {
    cleanupResources,
    createDriverFactory,
    getTestFiles,
    installShutdownSignalHandlers,
    requestShutdown,
    startTunnel,
    startWatchdog,
    type RunResources,
} from './resources';
import {
    assertRunPassed,
    buildRunSummary,
    type FullTimeouts,
    formatRunReport,
    formatTargetReport,
    getInitialFullTimeouts,
    redactSecrets,
    writeRunReport,
} from './results';
import { runTargets } from './runner';
import {
    type BrowserStackCredentials,
    type RunExecutionMode,
    type RunMode,
    type RunOptions,
    type RunReport,
} from './types';

const DEFAULT_OUTPUT_DIR = 'artifacts/browserstack';

/**
 * Validates a full-run watchdog value in integer minutes.
 *
 * @param raw Raw value.
 * @returns Validated watchdog minutes.
 * @throws When the value is outside 1..MAX_WATCHDOG_MINUTES.
 */
const parseWatchdogMinutesNumber = (raw: string): number => {
    if (!/^[1-9]\d*$/.test(raw)) {
        throw new Error(
            `Invalid watchdog minutes "${raw}": expected an integer between 1 and ${MAX_WATCHDOG_MINUTES}`,
        );
    }
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_WATCHDOG_MINUTES) {
        throw new Error(
            `Invalid watchdog minutes "${raw}": expected an integer between 1 and ${MAX_WATCHDOG_MINUTES}`,
        );
    }
    return parsed;
};

/**
 * Parses CLI arguments into run options.
 *
 * @param argv Command-line arguments without the executable and script.
 * @returns Run options.
 * @throws When an argument is unknown, incomplete, or conflicts with another.
 */
const parseCliArguments = (argv: string[]): RunOptions => {
    let smoke = false;
    let fullOnly = false;
    let allowFailures = false;
    let targetId: string | undefined;
    let concurrencyRaw: string | undefined;
    let outputDir = DEFAULT_OUTPUT_DIR;
    let watchdogRaw: string | undefined;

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
        } else if (argument === '--full-only') {
            fullOnly = true;
        } else if (argument === '--allow-failures') {
            allowFailures = true;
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
        } else if (argument === '--watchdog-minutes') {
            watchdogRaw = requireValue(index, '--watchdog-minutes');
            index += 1;
        } else if (argument.startsWith('--watchdog-minutes=')) {
            watchdogRaw = argument.slice('--watchdog-minutes='.length);
            if (!watchdogRaw) {
                throw new Error('--watchdog-minutes requires a value');
            }
        } else {
            throw new Error(`Unknown argument: ${argument}`);
        }
    }

    if (smoke && fullOnly) {
        throw new Error('--smoke and --full-only are mutually exclusive');
    }
    if (smoke && watchdogRaw !== undefined) {
        throw new Error('--watchdog-minutes is not valid with --smoke');
    }
    if (fullOnly && watchdogRaw === undefined) {
        throw new Error(
            `--full-only requires --watchdog-minutes between 1 and ${MAX_WATCHDOG_MINUTES}`,
        );
    }
    let mode: RunExecutionMode = RUN_MODE.COMBINED;
    if (smoke) {
        mode = RUN_MODE.SMOKE;
    } else if (fullOnly) {
        mode = RUN_MODE.FULL;
    }
    return {
        mode,
        targetId,
        concurrency: parseConcurrency(concurrencyRaw),
        outputDir,
        allowFailures,
        watchdogMinutes: watchdogRaw === undefined
            ? undefined
            : parseWatchdogMinutesNumber(watchdogRaw),
    };
};

/**
 * Validates a full-run watchdog value given through the API.
 *
 * @param minutes Watchdog minutes.
 * @returns Validated watchdog minutes.
 * @throws When the value is outside 1..MAX_WATCHDOG_MINUTES.
 */
const assertWatchdogMinutes = (minutes: number): number => {
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_WATCHDOG_MINUTES) {
        throw new Error(
            `Invalid watchdog minutes "${minutes}": expected an integer between 1 and ${MAX_WATCHDOG_MINUTES}`,
        );
    }
    return minutes;
};

/**
 * Resolves the full-run watchdog for a full or combined run.
 *
 * @param options Run options.
 * @param defaultWatchdogMinutes Initial full-run watchdog minutes.
 * @returns Validated full-run watchdog minutes.
 * @throws When full-only mode has no watchdog or the watchdog is invalid.
 */
const resolveFullWatchdogMinutes = (
    options: RunOptions,
    defaultWatchdogMinutes: number,
): number => {
    if (options.mode === RUN_MODE.FULL) {
        if (options.watchdogMinutes === undefined) {
            throw new Error(
                `Full-only mode requires --watchdog-minutes between 1 and ${MAX_WATCHDOG_MINUTES}`,
            );
        }
        return assertWatchdogMinutes(options.watchdogMinutes);
    }
    if (options.watchdogMinutes !== undefined) {
        return assertWatchdogMinutes(options.watchdogMinutes);
    }
    return defaultWatchdogMinutes;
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
 * connections are touched. Preflight validation (timeouts, target, concurrency,
 * test files) intentionally runs before the run try block, so its errors throw
 * without writing a report. After preflight, base run reports are saved before
 * a failed run raises an error, including server and tunnel startup failures.
 * Full-only mode requires an explicit watchdog. Combined mode runs smoke first
 * and starts the full run only after smoke passes. With `allowFailures`, a
 * failed report is written and returned without throwing so a container can
 * export it for a separate report check.
 *
 * @param options Run options.
 * @returns Final run report, or null for a CI skip.
 * @throws When credentials are missing locally, configuration is invalid, or
 * the run fails and `allowFailures` is not set.
 */
export const executeRun = async (options: RunOptions): Promise<RunReport | null> => {
    const isCi = process.env.GITHUB_ACTIONS === 'true';
    const credentials = resolveCredentials(process.env, isCi);
    if (!credentials) {
        console.log(
            '::warning::BrowserStack tests skipped — '
            + `${BROWSERSTACK_ENV.USER} and ${BROWSERSTACK_ENV.KEY} are not configured`,
        );
        return null;
    }

    // Preflight validation is intentionally outside the try block: errors of
    // getInitialFullTimeouts(), resolveFullWatchdogMinutes(), selectTargets()
    // or getTestFiles() fail fast without a report and before any connection.
    const { mode } = options;
    const initialFullTimeouts = getInitialFullTimeouts();
    const fullWatchdogMinutes = mode === RUN_MODE.SMOKE
        ? initialFullTimeouts.watchdogMinutes
        : resolveFullWatchdogMinutes(options, initialFullTimeouts.watchdogMinutes);
    // Use one resolved full-run timeout block for the armed full watchdog and
    // for the timeout metadata written to the smoke report.
    const fullTimeouts: FullTimeouts = options.watchdogMinutes !== undefined && mode !== RUN_MODE.SMOKE
        ? {
            watchdogMinutes: fullWatchdogMinutes,
            jobTimeoutMinutes: fullWatchdogMinutes + JOB_SETUP_MINUTES,
        }
        : initialFullTimeouts;
    const targets = selectTargets(options.targetId);
    const concurrency = parseConcurrency(options.concurrency);
    const allFiles = getTestFiles();
    const smokeFiles = [SMOKE_TEST_FILE];
    const resources = createRunResources();
    const runStartedAt = Date.now();
    const runId = randomUUID();
    const localIdentifier = `scriptlets-${runId}`;
    let hardExitTimer: NodeJS.Timeout | null = null;
    let removeSignalHandlers: (() => void) | null = null;
    let watchdogTriggered = false;
    let watchdogError: Error | null = null;
    let watchdogExpiredMessage = 'BrowserStack watchdog expired';
    let watchdogCancel: (() => void) | null = null;
    let runError: unknown;
    let report: RunReport | null = null;
    let lastTimeouts: FullTimeouts | undefined;
    let cleanupFailed = false;

    const stopWatchdogTimer = (): void => {
        if (watchdogCancel) {
            watchdogCancel();
            watchdogCancel = null;
        }
    };

    const armWatchdog = (minutes: number): void => {
        stopWatchdogTimer();
        watchdogCancel = startWatchdog(minutes * 60 * 1000, async () => {
            watchdogTriggered = true;
            watchdogExpiredMessage = `BrowserStack watchdog expired after ${minutes} minutes`;
            watchdogError = new Error(watchdogExpiredMessage);
            process.exitCode = 1;
            console.log(watchdogExpiredMessage);
            requestShutdown(resources);
            hardExitTimer = setTimeout(() => {
                process.exit(1);
            }, WATCHDOG_HARD_EXIT_MS);
            try {
                await cleanupResources(resources);
            } catch (caught) {
                const message = getErrorMessage(caught);
                console.error(`BrowserStack watchdog cleanup failed: ${redactSecrets(message, credentials)}`);
            }
        });
    };

    if (mode === RUN_MODE.SMOKE || mode === RUN_MODE.COMBINED) {
        armWatchdog(SMOKE_WATCHDOG_MINUTES);
    } else {
        armWatchdog(fullWatchdogMinutes);
    }

    try {
        removeSignalHandlers = installShutdownSignalHandlers(resources, (caught) => {
            const message = getErrorMessage(caught);
            console.error(`BrowserStack signal cleanup failed: ${redactSecrets(message, credentials)}`);
        });
        resources.server = server.init();
        const actualPort = await start(resources.server, 0);
        const tunnel = new Local();
        await startTunnel(tunnel, credentials.key, localIdentifier, resources);
        const baseUrl = `http://localhost:${actualPort}`;

        const runPhase = async (
            phaseMode: RunMode,
            files: string[],
            buildName: string,
        ): Promise<{ report: RunReport; passed: boolean }> => {
            const phaseStartedAt = Date.now();
            const createDriver = createDriverFactory(
                credentials,
                localIdentifier,
                buildName,
                resources,
            );
            const results = await runTargets(
                targets,
                files,
                baseUrl,
                createDriver,
                concurrency,
                (result) => {
                    console.log(formatTargetReport(result, credentials));
                },
                () => !resources.shuttingDown,
            );
            const phaseReport: RunReport = {
                mode: phaseMode,
                durationMs: Date.now() - phaseStartedAt,
                pageCount: files.length,
                concurrency,
                targets: results,
                summary: buildRunSummary(results),
            };
            report = phaseReport;
            console.log(formatRunReport(phaseReport, credentials));
            let passed = true;
            let assertionError: unknown = null;
            try {
                assertRunPassed(phaseReport);
            } catch (caught) {
                passed = false;
                if (!options.allowFailures) {
                    assertionError = caught;
                }
            }
            if (passed && phaseMode === RUN_MODE.SMOKE) {
                lastTimeouts = fullTimeouts;
                await writeRunReport(phaseReport, options.outputDir, credentials, fullTimeouts);
            } else {
                lastTimeouts = undefined;
                await writeRunReport(phaseReport, options.outputDir, credentials);
            }
            if (assertionError) {
                // eslint-disable-next-line @typescript-eslint/no-throw-literal
                throw assertionError;
            }
            return { report: phaseReport, passed };
        };

        if (mode === RUN_MODE.SMOKE) {
            report = (await runPhase(RUN_MODE.SMOKE, smokeFiles, `Scriptlets smoke ${runId}`)).report;
        } else if (mode === RUN_MODE.FULL) {
            report = (await runPhase(RUN_MODE.FULL, allFiles, `Scriptlets full ${runId}`)).report;
        } else {
            const smokeResult = await runPhase(RUN_MODE.SMOKE, smokeFiles, `Scriptlets smoke ${runId}`);
            if (!smokeResult.passed) {
                report = smokeResult.report;
            } else {
                stopWatchdogTimer();
                armWatchdog(fullWatchdogMinutes);
                report = (await runPhase(RUN_MODE.FULL, allFiles, `Scriptlets full ${runId}`)).report;
            }
        }
    } catch (caught) {
        runError = caught;
        if (!report) {
            const message = getErrorMessage(caught);
            const reportMode: RunMode = mode === RUN_MODE.FULL ? RUN_MODE.FULL : RUN_MODE.SMOKE;
            const reportFiles = reportMode === RUN_MODE.SMOKE ? smokeFiles : allFiles;
            const failedTargets = targets.map(
                (target) => createNotRunTargetReport(target, message, reportFiles),
            );
            report = {
                mode: reportMode,
                durationMs: Date.now() - runStartedAt,
                pageCount: reportFiles.length,
                concurrency,
                targets: failedTargets,
                summary: buildRunSummary(failedTargets),
                error: message,
            };
            try {
                await writeRunReport(report, options.outputDir, credentials);
            } catch (writeError) {
                runError = new AggregateError(
                    [caught, writeError],
                    'BrowserStack run failed and its failed report could not be written',
                );
            }
        }
    }

    const primaryError = runError;
    let cleanupError: unknown;
    try {
        await cleanupResources(resources, runError);
    } catch (caught) {
        cleanupError = caught;
        cleanupFailed = cleanupError !== primaryError;
    } finally {
        stopWatchdogTimer();
        if (hardExitTimer) {
            clearTimeout(hardExitTimer);
            hardExitTimer = null;
        }
        if (removeSignalHandlers) {
            removeSignalHandlers();
            removeSignalHandlers = null;
        }
    }

    const watchdogFailure = watchdogTriggered ? watchdogError : null;
    const primaryErrors: unknown[] = [];
    if (primaryError !== undefined) {
        primaryErrors.push(primaryError);
    }
    if (watchdogFailure !== null) {
        primaryErrors.push(watchdogFailure);
    }
    if (cleanupFailed) {
        const cleanupEntries = cleanupError instanceof AggregateError
            ? cleanupError.errors
            : [cleanupError];
        if (primaryErrors.length === 0) {
            runError = cleanupError;
        } else if (
            cleanupError instanceof AggregateError
            && primaryErrors.every((entry) => cleanupEntries.includes(entry))
        ) {
            const extra = primaryErrors.filter((entry) => !cleanupEntries.includes(entry));
            runError = extra.length === 0
                ? cleanupError
                : new AggregateError([...cleanupEntries, ...extra], 'BrowserStack cleanup failed');
        } else {
            const entries = [...primaryErrors];
            cleanupEntries.forEach((entry) => {
                if (!entries.includes(entry)) {
                    entries.push(entry);
                }
            });
            if (entries.length === 1) {
                const [onlyError] = entries;
                runError = onlyError;
            } else {
                runError = new AggregateError(entries, 'BrowserStack cleanup failed');
            }
        }
    } else if (primaryErrors.length === 1) {
        const [onlyError] = primaryErrors;
        runError = onlyError;
    } else if (primaryErrors.length > 1) {
        runError = new AggregateError(primaryErrors, 'BrowserStack run failed');
    } else {
        runError = undefined;
    }

    const failRunAfterReport = async (error: unknown): Promise<RunReport | null> => {
        if (!report) {
            return null;
        }
        const message = getErrorMessage(error);
        report.error = message;
        if (options.allowFailures || cleanupFailed || watchdogFailure !== null) {
            try {
                await writeRunReport(report, options.outputDir, credentials, lastTimeouts);
            } catch (writeError) {
                throw new AggregateError(
                    [error, writeError],
                    'BrowserStack run failed and its report could not be written',
                );
            }
        }
        if (!options.allowFailures) {
            return null;
        }
        // The detached report check in CI fails the job from this error; keep
        // the container step successful so BuildKit exports the scratch output.
        process.exitCode = 0;
        return report;
    };

    if (runError) {
        const swallowed = await failRunAfterReport(runError);
        if (swallowed) {
            return swallowed;
        }
        // eslint-disable-next-line @typescript-eslint/no-throw-literal
        throw runError;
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
        dotenv.config();
        const options = parseCliArguments(argv);
        await executeRun(options);
    } catch (caught) {
        const message = getErrorMessage(caught);
        const credentials: BrowserStackCredentials = {
            user: (process.env[BROWSERSTACK_ENV.USER] ?? '').trim(),
            key: (process.env[BROWSERSTACK_ENV.KEY] ?? '').trim(),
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
    main();
}
