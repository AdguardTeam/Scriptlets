import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';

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

interface SamplePage {
    fileName: string;
    status: string;
    error: string | null;
}

interface SampleTarget {
    target: { id: string };
    status: string;
    actualBrowserVersion: string | null;
    durationMs: number;
    sessionIds: string[];
    pages: SamplePage[];
    error: string | null;
}

interface SampleReport {
    mode: string;
    error: string | null;
    pageCount: number;
    targets: SampleTarget[];
    'watchdog-minutes'?: number;
    'job-timeout-minutes'?: number;
}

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

const jqFilterPath = (fileName: string): string => path.resolve('tools/browserstack', fileName);

const runJq = (fileName: string, report: SampleReport): string => execFileSync(
    'jq',
    ['-r', '-f', jqFilterPath(fileName), '-'],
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

const makeTarget = (
    id: string,
    status = 'passed',
    pageStatus = status,
): SampleTarget => ({
    target: { id },
    status,
    actualBrowserVersion: '131.0',
    durationMs: 1000,
    sessionIds: ['session-id'],
    pages: [{
        fileName: 'helpers-noop.html',
        status: pageStatus,
        error: null,
    }],
    error: null,
});

const makeSmokeReport = (): SampleReport => ({
    mode: 'smoke',
    error: null,
    pageCount: 1,
    targets: Array.from({ length: 8 }, (_, index) => makeTarget(`target-${index}`)),
    'watchdog-minutes': 180,
    'job-timeout-minutes': 210,
});

const makeFullReport = (): SampleReport => ({
    mode: 'full',
    error: null,
    pageCount: 1,
    targets: Array.from({ length: 8 }, (_, index) => (
        index === 7
            ? makeTarget(`target-${index}`, 'skipped', 'skipped')
            : makeTarget(`target-${index}`)
    )),
});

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

    it('installs jq before copying sources in the Vitest stage lineage', () => {
        const stages = readDockerfileStages();
        const deps = stages.get('deps');
        const source = stages.get('source');
        const vitest = stages.get('test-vitest');
        expect(deps).toBeDefined();
        expect(source).toBeDefined();
        expect(vitest).toBeDefined();
        if (!deps || !source || !vitest) {
            return;
        }
        expect(source).toContain('FROM deps AS source');
        expect(vitest).toContain('FROM source AS test-vitest');
        const lineage = `${deps}\n${source}\n${vitest}`;
        const jqInstall = lineage.indexOf('apt-get install -y --no-install-recommends jq');
        const copySources = lineage.indexOf('COPY . /scriptlets');
        expect(jqInstall).toBeGreaterThanOrEqual(0);
        expect(copySources).toBeGreaterThanOrEqual(0);
        expect(jqInstall).toBeLessThan(copySources);
        expect(vitest).not.toContain('apt-get install');
    });

    it('accepts valid smoke and full reports with jq filters', () => {
        expect(jqAccepts('verify-smoke.jq', makeSmokeReport())).toBe(true);
        expect(jqAccepts('verify-full.jq', makeFullReport())).toBe(true);

        const allSkipped = makeFullReport();
        allSkipped.targets = allSkipped.targets.map((_, index) => (
            makeTarget(`target-${index}`, 'skipped', 'skipped')
        ));
        expect(jqAccepts('verify-full.jq', allSkipped)).toBe(true);
    });

    it('rejects every forbidden status and error in full reports', () => {
        ['failed', 'infra', 'timeout', 'not-run'].forEach((status) => {
            const failedTarget = makeFullReport();
            failedTarget.targets[0].status = status;
            expect(jqAccepts('verify-full.jq', failedTarget), `target ${status}`).toBe(false);

            const failedPage = makeFullReport();
            failedPage.targets[0].pages[0].status = status;
            expect(jqAccepts('verify-full.jq', failedPage), `page ${status}`).toBe(false);
        });

        const runError = makeFullReport();
        runError.error = 'cleanup failed';
        expect(jqAccepts('verify-full.jq', runError)).toBe(false);

        const targetError = makeFullReport();
        targetError.targets[0].error = 'target failed';
        expect(jqAccepts('verify-full.jq', targetError)).toBe(false);

        const pageError = makeFullReport();
        pageError.targets[0].pages[0].error = 'page failed';
        expect(jqAccepts('verify-full.jq', pageError)).toBe(false);

        const pageCountMismatch = makeFullReport();
        pageCountMismatch.pageCount = 2;
        expect(jqAccepts('verify-full.jq', pageCountMismatch)).toBe(false);
    });

    it('rejects every non-passed status and error in smoke reports', () => {
        ['failed', 'skipped', 'infra', 'timeout', 'not-run'].forEach((status) => {
            const failedTarget = makeSmokeReport();
            failedTarget.targets[0].status = status;
            expect(jqAccepts('verify-smoke.jq', failedTarget), `target ${status}`).toBe(false);

            const failedPage = makeSmokeReport();
            failedPage.targets[0].pages[0].status = status;
            expect(jqAccepts('verify-smoke.jq', failedPage), `page ${status}`).toBe(false);
        });

        const runError = makeSmokeReport();
        runError.error = 'cleanup failed';
        expect(jqAccepts('verify-smoke.jq', runError)).toBe(false);

        const targetError = makeSmokeReport();
        targetError.targets[0].error = 'target failed';
        expect(jqAccepts('verify-smoke.jq', targetError)).toBe(false);

        const pageError = makeSmokeReport();
        pageError.targets[0].pages[0].error = 'page failed';
        expect(jqAccepts('verify-smoke.jq', pageError)).toBe(false);
    });

    it('prints run errors and failed items in report diagnostics', () => {
        const fullReport = makeFullReport();
        fullReport.error = 'cleanup failed';
        fullReport.targets[0].status = 'failed';
        fullReport.targets[0].error = 'target failed';
        fullReport.targets[0].pages[0].status = 'failed';
        fullReport.targets[0].pages[0].error = 'page failed';
        const fullDiagnostics = runJq('diagnose-full.jq', fullReport);
        expect(fullDiagnostics).toContain('run error: cleanup failed');
        expect(fullDiagnostics).toContain('targets: 1 failed of 8');
        expect(fullDiagnostics).toContain('target target-0: failed target failed');
        expect(fullDiagnostics).toContain(
            'target target-0 page helpers-noop.html: failed page failed',
        );

        const smokeReport = makeSmokeReport();
        smokeReport.error = 'smoke cleanup failed';
        const smokeDiagnostics = runJq('diagnose-smoke.jq', smokeReport);
        expect(smokeDiagnostics).toContain('run error: smoke cleanup failed');
        expect(smokeDiagnostics).toContain('targets: 0 failed of 8');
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
