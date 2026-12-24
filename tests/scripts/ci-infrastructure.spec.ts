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

const readWorkflow = (): CiWorkflow => yaml.safeLoad(
    fs.readFileSync(path.resolve('.github/workflows/ci.yml'), 'utf8'),
) as unknown as CiWorkflow;

const getStepRun = (jobName: string, stepName: string): string => {
    const workflow = readWorkflow();
    const job = workflow.jobs?.[jobName];
    const step = (job?.steps ?? []).find((item) => item.name === stepName);
    expect(step, `${jobName} step ${stepName}`).toBeDefined();
    expect(typeof step?.run).toBe('string');
    return step?.run ?? '';
};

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

    it('accepts passed and skipped targets and pages in the full report check', () => {
        const run = getStepRun('browserstack', 'Verify BrowserStack full report');
        const allowedCondition = '((.status == "passed") or (.status == "skipped"))';
        const allowedOccurrences = run.split(allowedCondition).length - 1;
        expect(allowedOccurrences).toBe(2);
        const withoutAllowed = run.split(allowedCondition).join('');
        expect(withoutAllowed).not.toContain('(.status == "passed")');

        expect(run).toContain('(.mode == "full")');
        expect(run).toContain('(.error == null)');
        expect(run).toContain('((.pages | length) == $run.pageCount)');
        expect(run).toContain('(.actualBrowserVersion != null)');
        expect(run).toContain('(.durationMs > 0)');
        expect(run).toContain('((.sessionIds | length) > 0)');

        const diagnosticStart = run.indexOf('jq -r');
        expect(diagnosticStart).toBeGreaterThan(-1);
        const diagnostic = run.slice(diagnosticStart);
        const problemCondition = '(.status != "passed" and .status != "skipped") or .error != null';
        expect(diagnostic).toContain('.error != null');
        expect(diagnostic).toContain(problemCondition);
        expect(diagnostic).not.toContain('.status != "passed" or .error != null');
    });

    it('keeps the smoke report check unchanged', () => {
        const run = getStepRun('browserstack-smoke', 'Verify BrowserStack smoke report');
        expect(run).toContain('.mode == "smoke"');
        expect(run).toContain('(.status == "passed")');
        expect(run).toContain('(.pages[0].status == "passed")');
        expect(run).not.toContain('"skipped"');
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
