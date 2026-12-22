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
    steps?: Array<{ run?: string }>;
}

interface CiWorkflow {
    jobs?: Record<string, CiJob>;
}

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

    it('serializes all Docker-building CI jobs in one concurrency group', () => {
        const workflow = yaml.safeLoad(
            fs.readFileSync(path.resolve('.github/workflows/ci.yml'), 'utf8'),
        ) as unknown as CiWorkflow;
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
