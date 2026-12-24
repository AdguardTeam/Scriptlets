import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';

import { RUN_MODE, STATUS } from '../../tools/browserstack/constants';
import {
    type PageResult,
    type RunReport,
    type Status,
    type TargetReport,
} from '../../tools/browserstack/types';

interface CiJob {
    concurrency?: {
        group?: string;
        'cancel-in-progress'?: boolean;
        queue?: string;
    };
    steps?: Array<{ name?: string; run?: string }>;
}

interface CiWorkflow {
    jobs?: Record<string, CiJob>;
}

type SamplePage = Pick<PageResult, 'fileName' | 'status' | 'error'>;

type TargetFields = 'target' | 'status' | 'actualBrowserVersion' | 'durationMs' | 'sessionIds' | 'pages' | 'error';

type SampleTarget = Omit<Pick<TargetReport, TargetFields>, 'pages'> & {
    pages: SamplePage[];
};

type RunFields = 'mode' | 'error' | 'pageCount' | 'targets';

type SampleReport = Omit<Pick<RunReport, RunFields>, 'targets'> & {
    targets: SampleTarget[];
    'watchdog-minutes'?: unknown;
    'job-timeout-minutes'?: unknown;
};

const readWorkflow = (): CiWorkflow => yaml.safeLoad(
    fs.readFileSync(path.resolve('.github/workflows/ci.yml'), 'utf8'),
) as unknown as CiWorkflow;

const readDockerfileStages = (): Map<string, string> => {
    const content = fs.readFileSync(path.resolve('Dockerfile'), 'utf8');
    const stages = new Map<string, string>();
    let currentName: string | null = null;
    let currentLines: string[] = [];

    const flush = (): void => {
        if (currentName) {
            stages.set(currentName, currentLines.join('\n'));
        }
    };

    content.split('\n').forEach((line) => {
        const match = /^FROM\s+\S+\s+AS\s+(\S+)/i.exec(line.trim());
        if (match) {
            flush();
            const [, stageName] = match;
            currentName = stageName;
            currentLines = [line];
        } else if (currentName) {
            currentLines.push(line);
        }
    });
    flush();
    return stages;
};

const getStepRun = (jobName: string, stepName: string): string => {
    const step = readWorkflow().jobs?.[jobName]?.steps
        ?.find((entry) => entry.name === stepName);
    if (!step || typeof step.run !== 'string') {
        throw new Error(`Missing step "${stepName}" in job "${jobName}"`);
    }
    return step.run;
};

const jqFilterPath = (fileName: string): string => path.resolve('tools/browserstack', fileName);

const runJq = (
    fileName: string,
    report: SampleReport,
    args: string[] = [],
): string => execFileSync(
    'jq',
    ['-r', ...args, '-f', jqFilterPath(fileName), '-'],
    {
        input: JSON.stringify(report),
        encoding: 'utf8',
    },
);

const jqAccepts = (fileName: string, report: SampleReport): boolean => {
    try {
        execFileSync(
            'jq',
            ['-e', '-f', jqFilterPath(fileName), '-'],
            {
                input: JSON.stringify(report),
                stdio: ['pipe', 'ignore', 'pipe'],
            },
        );
        return true;
    } catch (caught) {
        if ((caught as NodeJS.ErrnoException).code === 'ENOENT') {
            throw caught;
        }
        return false;
    }
};

const makePage = (
    fileName: string,
    status: Status = STATUS.PASSED,
): SamplePage => ({
    fileName,
    status,
    error: null,
});

const makeTarget = (
    id: string,
    status: Status = STATUS.PASSED,
    pages: SamplePage[] = [makePage('helpers-noop.html', status)],
): SampleTarget => ({
    target: {
        id,
        browserName: 'Chrome',
        browserVersion: 'latest',
        os: 'Windows',
        osVersion: '11',
    },
    status,
    actualBrowserVersion: '131.0',
    durationMs: 1000,
    sessionIds: ['session-id'],
    pages,
    error: null,
});

const makeSmokeReport = (): SampleReport => ({
    mode: RUN_MODE.SMOKE,
    error: null,
    pageCount: 1,
    targets: Array.from(
        { length: 8 },
        (_, index) => makeTarget(`target-${index}`),
    ),
    'watchdog-minutes': 180,
    'job-timeout-minutes': 210,
});

const makeFullReport = (): SampleReport => ({
    mode: RUN_MODE.FULL,
    error: null,
    pageCount: 2,
    targets: Array.from({ length: 8 }, (_, index) => {
        const status = index === 7 ? STATUS.SKIPPED : STATUS.PASSED;
        return makeTarget(`target-${index}`, status, [
            makePage('helpers-noop.html', status),
            makePage('a.html', status),
        ]);
    }),
});

interface RejectCase {
    name: string;
    mutate: (report: SampleReport) => void;
}

const forbiddenStatuses: Status[] = [
    STATUS.FAILED,
    STATUS.INFRA,
    STATUS.TIMEOUT,
    STATUS.NOT_RUN,
];

const makeFullRejectCases = (): RejectCase[] => {
    const cases: RejectCase[] = [
        {
            name: 'mode is not full',
            mutate: (report) => {
                report.mode = RUN_MODE.SMOKE;
            },
        },
        {
            name: 'run error is set',
            mutate: (report) => {
                report.error = 'cleanup failed';
            },
        },
        {
            name: 'pageCount is zero',
            mutate: (report) => {
                report.pageCount = 0;
                report.targets.forEach((target) => {
                    target.pages = [];
                });
            },
        },
        {
            name: 'pageCount does not match pages',
            mutate: (report) => {
                report.pageCount = 3;
            },
        },
        {
            name: 'target count is not eight',
            mutate: (report) => {
                report.targets.pop();
            },
        },
        {
            name: 'actualBrowserVersion is missing',
            mutate: (report) => {
                report.targets[0].actualBrowserVersion = null;
            },
        },
        {
            name: 'durationMs is not positive',
            mutate: (report) => {
                report.targets[0].durationMs = 0;
            },
        },
        {
            name: 'sessionIds is empty',
            mutate: (report) => {
                report.targets[0].sessionIds = [];
            },
        },
        {
            name: 'target error is set',
            mutate: (report) => {
                report.targets[0].error = 'target failed';
            },
        },
        {
            name: 'page error is set',
            mutate: (report) => {
                report.targets[0].pages[1].error = 'page failed';
            },
        },
    ];
    forbiddenStatuses.forEach((status) => {
        cases.push({
            name: `target status is ${status}`,
            mutate: (report) => {
                report.targets[0].status = status;
            },
        });
        cases.push({
            name: `page status is ${status} after a passed page`,
            mutate: (report) => {
                report.targets[0].pages[1].status = status;
            },
        });
    });
    return cases;
};

const makeSmokeRejectCases = (): RejectCase[] => {
    const cases: RejectCase[] = [
        {
            name: 'mode is not smoke',
            mutate: (report) => {
                report.mode = RUN_MODE.FULL;
            },
        },
        {
            name: 'run error is set',
            mutate: (report) => {
                report.error = 'cleanup failed';
            },
        },
        {
            name: 'pageCount is zero',
            mutate: (report) => {
                report.pageCount = 0;
            },
        },
        {
            name: 'target count is not eight',
            mutate: (report) => {
                report.targets.pop();
            },
        },
        {
            name: 'actualBrowserVersion is missing',
            mutate: (report) => {
                report.targets[0].actualBrowserVersion = null;
            },
        },
        {
            name: 'durationMs is not positive',
            mutate: (report) => {
                report.targets[0].durationMs = 0;
            },
        },
        {
            name: 'sessionIds is empty',
            mutate: (report) => {
                report.targets[0].sessionIds = [];
            },
        },
        {
            name: 'target error is set',
            mutate: (report) => {
                report.targets[0].error = 'target failed';
            },
        },
        {
            name: 'page error is set',
            mutate: (report) => {
                report.targets[0].pages[0].error = 'page failed';
            },
        },
        {
            name: 'page file name is wrong',
            mutate: (report) => {
                report.targets[0].pages[0].fileName = 'other.html';
            },
        },
        {
            name: 'target has two pages',
            mutate: (report) => {
                report.targets[0].pages.push(makePage('a.html'));
            },
        },
        {
            name: 'watchdog-minutes is missing',
            mutate: (report) => {
                delete report['watchdog-minutes'];
            },
        },
        {
            name: 'watchdog-minutes is not a number',
            mutate: (report) => {
                report['watchdog-minutes'] = '180';
            },
        },
        {
            name: 'watchdog-minutes is below one',
            mutate: (report) => {
                report['watchdog-minutes'] = 0;
            },
        },
        {
            name: 'watchdog-minutes is above 330',
            mutate: (report) => {
                report['watchdog-minutes'] = 331;
            },
        },
        {
            name: 'job-timeout-minutes is not a number',
            mutate: (report) => {
                report['job-timeout-minutes'] = '210';
            },
        },
        {
            name: 'job-timeout-minutes is not watchdog plus 30',
            mutate: (report) => {
                report['job-timeout-minutes'] = 211;
            },
        },
        {
            name: 'job-timeout-minutes is above 360',
            mutate: (report) => {
                report['watchdog-minutes'] = 330;
                report['job-timeout-minutes'] = 361;
            },
        },
    ];
    const smokeStatuses: Status[] = [STATUS.FAILED, STATUS.SKIPPED, ...forbiddenStatuses];
    smokeStatuses.forEach((status) => {
        cases.push({
            name: `target status is ${status}`,
            mutate: (report) => {
                report.targets[0].status = status;
            },
        });
        cases.push({
            name: `page status is ${status}`,
            mutate: (report) => {
                report.targets[0].pages[0].status = status;
            },
        });
    });
    return cases;
};

const runVerifyStep = (
    jobName: string,
    stepName: string,
    artifactDir: string,
    reportFileName: string,
    report: SampleReport,
): { status: number | null; output: string; githubOutput: string } => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserstack-verify-step-'));
    try {
        const filterDir = path.join(tempDir, 'tools', 'browserstack');
        fs.mkdirSync(filterDir, { recursive: true });
        ['verify-smoke.jq', 'verify-full.jq', 'diagnose.jq'].forEach((fileName) => {
            fs.copyFileSync(
                jqFilterPath(fileName),
                path.join(filterDir, fileName),
            );
        });
        const reportDir = path.join(tempDir, 'artifacts', artifactDir);
        fs.mkdirSync(reportDir, { recursive: true });
        fs.writeFileSync(path.join(reportDir, reportFileName), JSON.stringify(report));
        const githubOutputPath = path.join(tempDir, 'github-output');
        fs.writeFileSync(githubOutputPath, '');
        const result = spawnSync('bash', ['-c', getStepRun(jobName, stepName)], {
            cwd: tempDir,
            encoding: 'utf8',
            env: {
                ...process.env,
                GITHUB_OUTPUT: githubOutputPath,
            },
        });
        return {
            status: result.status,
            output: `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
            githubOutput: fs.readFileSync(githubOutputPath, 'utf8'),
        };
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
};

describe('CI Docker infrastructure', () => {
    it('installs BrowserStack workspace dependencies in a manifest-only stage', () => {
        const stages = readDockerfileStages();
        const deps = stages.get('deps-browserstack');
        expect(deps).toBeDefined();
        if (!deps) {
            return;
        }
        expect(deps).toContain('FROM base AS deps-browserstack');
        expect(deps).toContain('COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./');
        expect(deps).toContain('COPY tests/package.json ./tests/');
        expect(deps).toContain('PUPPETEER_SKIP_DOWNLOAD=true');
        expect(deps).toContain('pnpm install');
        expect(deps).not.toContain('COPY . ');

        const base = stages.get('browserstack-base');
        expect(base).toBeDefined();
        if (!base) {
            return;
        }
        expect(base).toContain('FROM deps-browserstack AS browserstack-base');
        expect(base).not.toContain('pnpm install');
        expect(base).toContain('COPY . /scriptlets');
        expect(base.indexOf('apt-get update')).toBeLessThan(base.indexOf('COPY . /scriptlets'));
    });

    it('accepts valid smoke and full reports with jq filters', () => {
        expect(jqAccepts('verify-smoke.jq', makeSmokeReport())).toBe(true);
        expect(jqAccepts('verify-full.jq', makeFullReport())).toBe(true);

        const smokeBoundary = makeSmokeReport();
        smokeBoundary['watchdog-minutes'] = 330;
        smokeBoundary['job-timeout-minutes'] = 360;
        expect(jqAccepts('verify-smoke.jq', smokeBoundary)).toBe(true);

        const mixedFull = makeFullReport();
        mixedFull.targets[0].pages[1].status = STATUS.SKIPPED;
        expect(jqAccepts('verify-full.jq', mixedFull)).toBe(true);

        const allSkipped = makeFullReport();
        allSkipped.targets = allSkipped.targets.map((_, index) => (
            makeTarget(`target-${index}`, STATUS.SKIPPED, [
                makePage('helpers-noop.html', STATUS.SKIPPED),
                makePage('a.html', STATUS.SKIPPED),
            ])
        ));
        expect(jqAccepts('verify-full.jq', allSkipped)).toBe(true);
    });

    it('rejects every forbidden status and condition in full reports', () => {
        makeFullRejectCases().forEach(({ name, mutate }) => {
            const report = makeFullReport();
            mutate(report);
            expect(jqAccepts('verify-full.jq', report), name).toBe(false);
        });
    });

    it('rejects every forbidden status and condition in smoke reports', () => {
        makeSmokeRejectCases().forEach(({ name, mutate }) => {
            const report = makeSmokeReport();
            mutate(report);
            expect(jqAccepts('verify-smoke.jq', report), name).toBe(false);
        });
    });

    it('prints run errors and failed items in report diagnostics', () => {
        const fullReport = makeFullReport();
        fullReport.error = 'cleanup failed';
        fullReport.targets[0].status = STATUS.FAILED;
        fullReport.targets[0].error = 'target failed';
        fullReport.targets[0].pages[0].status = STATUS.FAILED;
        fullReport.targets[0].pages[0].error = 'page failed';
        const fullDiagnostics = runJq(
            'diagnose.jq',
            fullReport,
            ['--argjson', 'accepted', '["passed","skipped"]'],
        );
        expect(fullDiagnostics).toContain('run error: cleanup failed');
        expect(fullDiagnostics).toContain('targets: 1 failed of 8');
        expect(fullDiagnostics).toContain('target target-0: failed target failed');
        expect(fullDiagnostics).toContain(
            'target target-0 page helpers-noop.html: failed page failed',
        );

        const smokeReport = makeSmokeReport();
        smokeReport.error = 'smoke cleanup failed';
        smokeReport.targets[0].error = 'target failed';
        const smokeDiagnostics = runJq(
            'diagnose.jq',
            smokeReport,
            ['--argjson', 'accepted', '["passed"]'],
        );
        expect(smokeDiagnostics).toContain('run error: smoke cleanup failed');
        expect(smokeDiagnostics).toContain('targets: 1 failed of 8');
        expect(smokeDiagnostics).toContain('target target-0: passed target failed');
    });

    it('executes the workflow verification steps for valid and invalid reports', () => {
        const smokeGood = runVerifyStep(
            'browserstack-smoke',
            'Verify BrowserStack smoke report',
            'browserstack-smoke',
            'browserstack-smoke.json',
            makeSmokeReport(),
        );
        expect(smokeGood.status, smokeGood.output).toBe(0);
        expect(smokeGood.githubOutput).toContain('watchdog-minutes=180');
        expect(smokeGood.githubOutput).toContain('job-timeout-minutes=210');

        const badSmoke = makeSmokeReport();
        badSmoke.targets[0].status = STATUS.FAILED;
        const smokeBad = runVerifyStep(
            'browserstack-smoke',
            'Verify BrowserStack smoke report',
            'browserstack-smoke',
            'browserstack-smoke.json',
            badSmoke,
        );
        expect(smokeBad.status).not.toBe(0);
        expect(smokeBad.output).toContain('::error::BrowserStack smoke run failed');
        expect(smokeBad.output).toContain('target target-0: failed');

        const fullGood = runVerifyStep(
            'browserstack',
            'Verify BrowserStack full report',
            'browserstack-full',
            'browserstack-full.json',
            makeFullReport(),
        );
        expect(fullGood.status, fullGood.output).toBe(0);

        const badFull = makeFullReport();
        badFull.targets[0].pages[1].status = STATUS.FAILED;
        const fullBad = runVerifyStep(
            'browserstack',
            'Verify BrowserStack full report',
            'browserstack-full',
            'browserstack-full.json',
            badFull,
        );
        expect(fullBad.status).not.toBe(0);
        expect(fullBad.output).toContain('::error::BrowserStack full run failed');
        expect(fullBad.output).toContain('target target-0 page a.html: failed');
    });

    it('serializes all Docker-building CI jobs in one concurrency group', () => {
        const workflow = readWorkflow();
        const jobs = workflow.jobs ?? {};
        const dockerJobs = Object.entries(jobs).filter(([, job]) => (
            (job.steps ?? []).some((step) => (
                typeof step.run === 'string' && step.run.includes('docker build')
            ))
        ));
        expect(dockerJobs.map(([name]) => name).sort()).toEqual([
            'browserstack',
            'browserstack-smoke',
            'ci',
        ]);
        dockerJobs.forEach(([name, job]) => {
            expect(job.concurrency?.group, name).toBe('ext-scriptlets-buildkit');
            expect(job.concurrency?.['cancel-in-progress'], name).toBe(false);
            expect(job.concurrency?.queue, name).toBe('max');
        });
    });
});
