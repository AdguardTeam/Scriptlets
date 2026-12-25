import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import kleur from 'kleur';
import { describe, expect, it } from 'vitest';

import { BROWSERSTACK_TARGETS } from '../../tools/browserstack/config';
import { RUN_MODE, STATUS, getReportFileName } from '../../tools/browserstack/constants';
import {
    aggregatePageResult,
    assertRunPassed,
    buildRunSummary,
    buildTargetSummary,
    foldPageStatuses,
    formatRunReport,
    formatTargetReport,
    getTargetError,
    redactSecrets,
    writeRunReport,
} from '../../tools/browserstack/results';
import {
    type PageResult,
    type ReporterModule,
    type ReporterResult,
    type ReporterTest,
    type RunReport,
    type Status,
    type TargetReport,
} from '../../tools/browserstack/types';

const createModule = (
    name: string,
    status: string = STATUS.PASSED,
    overrides: Partial<ReporterModule> = {},
): ReporterModule => ({
    name,
    status,
    runtime: 10,
    errors: [],
    ...overrides,
});

const createTest = (
    name: string,
    status: string = STATUS.PASSED,
    overrides: Partial<ReporterTest> = {},
): ReporterTest => ({
    name,
    fullName: [name],
    status,
    runtime: 5,
    errors: [],
    skipReason: null,
    ...overrides,
});

const createSkippedTest = (
    name: string,
    skipReason: string | null,
    overrides: Partial<ReporterTest> = {},
): ReporterTest => createTest(name, STATUS.SKIPPED, { skipReason, ...overrides });

const createPage = (
    fileName: string,
    status: Status = STATUS.PASSED,
    overrides: Partial<PageResult> = {},
): PageResult => ({
    fileName,
    status,
    modules: [createModule('module', STATUS.PASSED)],
    tests: { test: createTest('test') },
    summary: { passed: 1, failed: 0, skipped: 0 },
    skipReason: null,
    error: null,
    ...overrides,
});

const zeroSummary = { passed: 0, failed: 0, skipped: 0 };

describe('BrowserStack results', () => {
    it('aggregates all modules and tests from a multi-module page', () => {
        const result = aggregatePageResult('multi.html', {
            moduleEnds: [
                createModule('first module'),
                createModule('second module'),
            ],
            testEnds: {
                '0-1': createTest('first test', 'passed', {
                    fullName: ['first module', 'first test'],
                    runtime: null,
                }),
                '1-2': createTest('second test', 'passed', {
                    fullName: ['second module', 'second test'],
                    runtime: 7,
                    errors: [{ message: 'informational' }],
                    skipReason: null,
                }),
            },
        });

        expect(result.fileName).toBe('multi.html');
        expect(result.status).toBe(STATUS.PASSED);
        expect(result.error).toBeNull();
        expect(result.summary).toEqual({ passed: 2, failed: 0, skipped: 0 });
        expect(result.skipReason).toBeNull();
        expect(result.modules).toHaveLength(2);
        expect(result.modules.map((module) => module.name)).toEqual(['first module', 'second module']);
        expect(Object.keys(result.tests)).toEqual(['0-1', '1-2']);
        expect(result.tests['0-1'].runtime).toBeNull();
        expect(result.tests['0-1'].fullName).toEqual(['first module', 'first test']);
        expect(result.tests['0-1'].skipReason).toBeNull();
        expect(result.tests['1-2'].errors).toEqual([{ message: 'informational' }]);
        expect(result.tests['1-2'].fullName).toEqual(['second module', 'second test']);
        expect(result.tests['1-2'].skipReason).toBeNull();
    });

    it('marks a page skipped when nothing failed and at least one test or module is skipped', () => {
        const withSkippedTests = aggregatePageResult('skipped.html', {
            moduleEnds: [createModule('module')],
            testEnds: {
                a: createTest('passed test'),
                b: createSkippedTest('first skipped', 'API missing', {
                    fullName: ['module', 'first skipped'],
                }),
                c: createSkippedTest('second skipped', 'API missing'),
                d: createSkippedTest('third skipped', 'feature off'),
            },
        });
        expect(withSkippedTests.status).toBe(STATUS.SKIPPED);
        expect(withSkippedTests.error).toBeNull();
        expect(withSkippedTests.summary).toEqual({ passed: 1, failed: 0, skipped: 3 });
        expect(withSkippedTests.skipReason).toBe('API missing; feature off');
        expect(withSkippedTests.tests.b.skipReason).toBe('API missing');
        expect(withSkippedTests.tests.b.fullName).toEqual(['module', 'first skipped']);

        const withSkippedModule = aggregatePageResult('module-skipped.html', {
            moduleEnds: [createModule('skipped module', STATUS.SKIPPED)],
            testEnds: {
                a: createTest('passed test'),
            },
        });
        expect(withSkippedModule.status).toBe(STATUS.SKIPPED);
        expect(withSkippedModule.error).toBeNull();
        expect(withSkippedModule.summary).toEqual({ passed: 1, failed: 0, skipped: 0 });
        expect(withSkippedModule.skipReason).toBeNull();
    });

    it('fails a page for failed, todo and unknown statuses and keeps skipped summaries', () => {
        const failedWithSkipped = aggregatePageResult('failed.html', {
            moduleEnds: [createModule('module')],
            testEnds: {
                a: createTest('broken test', STATUS.FAILED, {
                    fullName: ['module', 'broken test'],
                }),
                b: createSkippedTest('skipped test', 'not supported', {
                    fullName: ['module', 'skipped test'],
                }),
            },
        });
        expect(failedWithSkipped.status).toBe(STATUS.FAILED);
        expect(failedWithSkipped.error).toMatch(/Page failed\.html failed:/);
        expect(failedWithSkipped.error).toMatch(/test "broken test" \(failed\)/);
        expect(failedWithSkipped.error).not.toMatch(/skipped test/);
        expect(failedWithSkipped.summary).toEqual({ passed: 0, failed: 1, skipped: 1 });
        expect(failedWithSkipped.skipReason).toBe('not supported');
        expect(failedWithSkipped.tests.b.skipReason).toBe('not supported');
        expect(failedWithSkipped.tests.a.fullName).toEqual(['module', 'broken test']);

        const todoPage = aggregatePageResult('todo.html', {
            moduleEnds: [createModule('module')],
            testEnds: {
                a: createTest('todo test', 'todo'),
            },
        });
        expect(todoPage.status).toBe(STATUS.FAILED);
        expect(todoPage.error).toMatch(/test "todo test" \(todo\)/);

        const unknownModulePage = aggregatePageResult('unknown.html', {
            moduleEnds: [createModule('strange module', 'unknown')],
            testEnds: {
                a: createTest('passed test'),
            },
        });
        expect(unknownModulePage.status).toBe(STATUS.FAILED);
        expect(unknownModulePage.error).toMatch(/module "strange module" \(unknown\)/);
    });

    it('returns a failed page for malformed reporter data', () => {
        const invalidValues: unknown[] = [
            null,
            undefined,
            {},
            { moduleEnds: [], testEnds: {} },
            { moduleEnds: [createModule('m')], testEnds: {} },
            { moduleEnds: [], testEnds: { a: createTest('t') } },
            { moduleEnds: [{}], testEnds: { a: createTest('t') } },
            { moduleEnds: [createModule('m')], testEnds: [] },
            { moduleEnds: 'not-array', testEnds: { a: createTest('t') } },
            {
                moduleEnds: [createModule('m')],
                testEnds: { a: { name: 't', status: 'passed', runtime: 'fast' } },
            },
            {
                moduleEnds: [{
                    name: 'm',
                    status: 'passed',
                    runtime: 'slow',
                    errors: [],
                }],
                testEnds: { a: createTest('t') },
            },
            {
                moduleEnds: [{
                    name: 'm',
                    status: 'passed',
                    runtime: 1,
                    errors: 'not-array',
                }],
                testEnds: { a: createTest('t') },
            },
            {
                moduleEnds: [createModule('m')],
                testEnds: {
                    a: {
                        name: 't',
                        status: 'passed',
                        runtime: 1,
                        errors: 'not-array',
                    },
                },
            },
            {
                moduleEnds: [createModule('m')],
                testEnds: {
                    a: createTest('t', 'passed', { fullName: [] }),
                },
            },
            {
                moduleEnds: [createModule('m')],
                testEnds: {
                    a: createTest('t', 'passed', { fullName: 'module > t' as unknown as string[] }),
                },
            },
            {
                moduleEnds: [createModule('m')],
                testEnds: {
                    a: createTest('t', 'passed', { fullName: ['module', 1 as unknown as string] }),
                },
            },
            {
                moduleEnds: [createModule('m')],
                testEnds: {
                    a: createTest('t', 'passed', { skipReason: 42 as unknown as string }),
                },
            },
        ];

        invalidValues.forEach((invalid) => {
            const result = aggregatePageResult(
                'bad.html',
                invalid as ReporterResult,
            );
            expect(result).toEqual({
                fileName: 'bad.html',
                status: STATUS.FAILED,
                modules: [],
                tests: {},
                summary: { passed: 0, failed: 0, skipped: 0 },
                skipReason: null,
                error: expect.stringMatching(/Malformed reporter result/),
            });
            expect(result.error).toMatch(/Malformed reporter result for bad\.html:/);
        });
    });

    it('folds page statuses by severity order', () => {
        expect(foldPageStatuses([])).toBe(STATUS.PASSED);
        expect(foldPageStatuses([
            createPage('a.html', STATUS.PASSED),
            createPage('b.html', STATUS.SKIPPED),
        ])).toBe(STATUS.SKIPPED);
        expect(foldPageStatuses([
            createPage('a.html', STATUS.SKIPPED),
            createPage('b.html', STATUS.FAILED),
        ])).toBe(STATUS.FAILED);
        expect(foldPageStatuses([
            createPage('a.html', STATUS.FAILED),
            createPage('b.html', STATUS.TIMEOUT),
        ])).toBe(STATUS.TIMEOUT);
        expect(foldPageStatuses([
            createPage('a.html', STATUS.TIMEOUT),
            createPage('b.html', STATUS.INFRA),
        ])).toBe(STATUS.INFRA);
        expect(foldPageStatuses([
            createPage('a.html', STATUS.INFRA),
            createPage('b.html', STATUS.NOT_RUN),
        ])).toBe(STATUS.NOT_RUN);
        expect(foldPageStatuses([
            createPage('a.html', STATUS.SKIPPED),
            createPage('b.html', STATUS.PASSED),
            createPage('c.html', STATUS.NOT_RUN),
            createPage('d.html', STATUS.TIMEOUT),
            createPage('e.html', STATUS.FAILED),
            createPage('f.html', STATUS.INFRA),
        ])).toBe(STATUS.NOT_RUN);
    });

    it('builds target and run summaries from page statuses and tests', () => {
        const pages: PageResult[] = [
            createPage('passed.html', STATUS.PASSED, {
                summary: { passed: 2, failed: 0, skipped: 0 },
            }),
            createPage('failed.html', STATUS.FAILED, {
                summary: { passed: 1, failed: 2, skipped: 0 },
            }),
            createPage('skipped.html', STATUS.SKIPPED, {
                summary: { passed: 0, failed: 0, skipped: 1 },
            }),
            createPage('infra.html', STATUS.INFRA, {
                summary: zeroSummary,
            }),
            createPage('timeout.html', STATUS.TIMEOUT, {
                summary: zeroSummary,
            }),
            createPage('not-run.html', STATUS.NOT_RUN, {
                summary: zeroSummary,
            }),
        ];
        const target = BROWSERSTACK_TARGETS[0];
        const targetSummary = buildTargetSummary(pages);
        expect(targetSummary).toEqual({
            pages: {
                passed: 1,
                failed: 1,
                skipped: 1,
                infra: 1,
                timeout: 1,
                notRun: 1,
            },
            tests: {
                passed: 3,
                failed: 2,
                skipped: 1,
            },
        });

        const passedTarget: TargetReport = {
            target,
            status: STATUS.PASSED,
            sessionIds: ['session-1'],
            actualBrowserVersion: '131.0',
            attempts: 1,
            durationMs: 100,
            pages: [pages[0], pages[2]],
            summary: buildTargetSummary([pages[0], pages[2]]),
            error: null,
        };
        const failedTarget: TargetReport = {
            target: BROWSERSTACK_TARGETS[1],
            status: STATUS.FAILED,
            sessionIds: ['session-2'],
            actualBrowserVersion: '131.0',
            attempts: 2,
            durationMs: 200,
            pages: [pages[1], pages[3], pages[4], pages[5]],
            summary: buildTargetSummary([pages[1], pages[3], pages[4], pages[5]]),
            error: 'failed',
        };
        const skippedTarget: TargetReport = {
            target: BROWSERSTACK_TARGETS[2],
            status: STATUS.SKIPPED,
            sessionIds: ['session-3'],
            actualBrowserVersion: '131.0',
            attempts: 1,
            durationMs: 300,
            pages: [],
            summary: buildTargetSummary([]),
            error: null,
        };

        expect(buildRunSummary([passedTarget, failedTarget, skippedTarget])).toEqual({
            targets: {
                passed: 1,
                failed: 1,
                skipped: 1,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            pages: {
                passed: 1,
                failed: 1,
                skipped: 1,
                infra: 1,
                timeout: 1,
                notRun: 1,
            },
            tests: {
                passed: 3,
                failed: 2,
                skipped: 1,
            },
        });
    });

    it('sets target error only for failed, infra, timeout and not-run', () => {
        const target = BROWSERSTACK_TARGETS[0];
        const passedPage = createPage('ok.html', STATUS.PASSED);
        const skippedPage = createPage('skip.html', STATUS.SKIPPED);
        const failedPage = createPage('broken.html', STATUS.FAILED, {
            error: 'Page broken.html failed: test "x" (failed)',
        });
        const infraPage = createPage('infra.html', STATUS.INFRA, {
            error: 'session lost',
        });

        expect(getTargetError(target, STATUS.PASSED, [failedPage], 'cause')).toBeNull();
        expect(getTargetError(target, STATUS.SKIPPED, [failedPage], 'cause')).toBeNull();

        [STATUS.FAILED, STATUS.INFRA, STATUS.TIMEOUT, STATUS.NOT_RUN].forEach((status) => {
            expect(getTargetError(target, status, [passedPage], 'cause message')).toBe('cause message');
        });

        const summary = getTargetError(
            target,
            STATUS.FAILED,
            [passedPage, skippedPage, failedPage, infraPage],
        );
        expect(summary).toContain(`Target ${target.id} failed`);
        expect(summary).toContain('broken.html (failed)');
        expect(summary).toContain('infra.html (infra)');
        expect(summary).not.toContain('Page broken.html failed');
        expect(summary).not.toContain('ok.html');
        expect(summary).not.toContain('skip.html');

        const noPages = getTargetError(target, STATUS.FAILED, [passedPage]);
        expect(noPages).toContain(`Target ${target.id} failed`);
    });

    it('redacts credentials in page and test skip reasons while keeping summary counters', async () => {
        const credentials = {
            user: 'user-secret',
            key: 'key-secret',
        };
        const target = BROWSERSTACK_TARGETS[0];
        const summary = {
            pages: {
                passed: 0,
                failed: 0,
                skipped: 1,
                infra: 0,
                timeout: 0,
                notRun: 0,
            },
            tests: {
                passed: 0,
                failed: 0,
                skipped: 1,
            },
        };
        const page: PageResult = {
            fileName: 'skipped.html',
            status: STATUS.SKIPPED,
            modules: [createModule('module')],
            tests: {
                test: createSkippedTest('test', 'skip user-secret key-secret'),
            },
            summary: { passed: 0, failed: 0, skipped: 1 },
            skipReason: 'page user-secret key-secret',
            error: null,
        };
        const report: RunReport = {
            mode: RUN_MODE.SMOKE,
            durationMs: 1000,
            pageCount: 1,
            concurrency: 1,
            targets: [{
                target,
                status: STATUS.SKIPPED,
                sessionIds: ['session-1'],
                actualBrowserVersion: '131.0',
                attempts: 1,
                durationMs: 100,
                pages: [page],
                summary,
                error: null,
            }],
            summary: {
                targets: {
                    passed: 0,
                    failed: 0,
                    skipped: 1,
                    infra: 0,
                    timeout: 0,
                    notRun: 0,
                },
                pages: summary.pages,
                tests: summary.tests,
            },
        };
        const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserstack-results-'));
        try {
            await writeRunReport(report, outputDir, credentials);
            const reportPath = path.join(outputDir, getReportFileName(RUN_MODE.SMOKE));
            const raw = fs.readFileSync(reportPath, 'utf8');
            expect(raw).not.toContain(credentials.user);
            expect(raw).not.toContain(credentials.key);
            expect(raw).toContain('[REDACTED]');
            const parsed = JSON.parse(raw);
            expect(parsed.targets[0].pages[0].skipReason).toBe(
                'page [REDACTED] [REDACTED]',
            );
            expect(parsed.targets[0].pages[0].tests.test.skipReason).toBe(
                'skip [REDACTED] [REDACTED]',
            );
            expect(parsed.targets[0].summary).toEqual(summary);
            expect(parsed.summary).toEqual(report.summary);
        } finally {
            fs.rmSync(outputDir, { recursive: true, force: true });
        }
    });

    it('redacts credentials from text', () => {
        const credentials = {
            user: 'user-secret',
            key: 'key-secret',
        };
        expect(redactSecrets(
            'user-secret key-secret user-secret',
            credentials,
        )).toBe('[REDACTED] [REDACTED] [REDACTED]');
        expect(redactSecrets('nothing to redact', credentials)).toBe('nothing to redact');
    });

    it('formats skipped targets and pages without counting them as failed', () => {
        const credentials = {
            user: 'user-secret',
            key: 'key-secret',
        };
        const makeTarget = (
            targetIndex: number,
            status: TargetReport['status'],
            pages: PageResult[],
        ): TargetReport => ({
            target: BROWSERSTACK_TARGETS[targetIndex],
            status,
            sessionIds: [`session-${targetIndex + 1}`],
            actualBrowserVersion: '131.0',
            attempts: 1,
            durationMs: 100,
            pages,
            summary: buildTargetSummary(pages),
            error: status === STATUS.PASSED || status === STATUS.SKIPPED
                ? null
                : `Target ${BROWSERSTACK_TARGETS[targetIndex].id} ${status}`,
        });
        const makeErrorPage = (fileName: string, status: Status): PageResult => {
            if (status === STATUS.FAILED) {
                return createPage(fileName, status, {
                    modules: [createModule('module', STATUS.FAILED)],
                    tests: { test: createTest('test', STATUS.FAILED) },
                    summary: { passed: 0, failed: 1, skipped: 0 },
                    error: `Page ${fileName} failed: test "test" (failed)`,
                });
            }
            return createPage(fileName, status, {
                modules: [],
                tests: {},
                summary: { passed: 0, failed: 0, skipped: 0 },
                error: status === STATUS.NOT_RUN ? null : `${status} failure`,
            });
        };
        const passedTarget = makeTarget(0, STATUS.PASSED, [
            createPage('passed.html', STATUS.PASSED),
        ]);
        const skippedTarget = makeTarget(1, STATUS.SKIPPED, [
            createPage('skipped.html', STATUS.SKIPPED, {
                modules: [createModule('module', STATUS.SKIPPED)],
                tests: { test: createSkippedTest('test', 'QUnit test skipped') },
                summary: { passed: 0, failed: 0, skipped: 1 },
                skipReason: 'QUnit test skipped',
            }),
        ]);
        const errorStatuses = [
            STATUS.FAILED,
            STATUS.INFRA,
            STATUS.TIMEOUT,
            STATUS.NOT_RUN,
        ];
        const errorTargets = errorStatuses.map((status, index) => makeTarget(
            index + 2,
            status,
            [makeErrorPage(`${status}.html`, status)],
        ));
        const targets = [passedTarget, skippedTarget, ...errorTargets];
        const report: RunReport = {
            mode: RUN_MODE.FULL,
            durationMs: 1000,
            pageCount: 1,
            concurrency: 1,
            targets,
            summary: buildRunSummary(targets),
        };

        const previousKleurEnabled = kleur.enabled;
        kleur.enabled = false;
        try {
            const runText = formatRunReport(report);
            const summary = runText.split('\n')[0];
            expect(summary).toContain('1 passed, 1 skipped, 4 failed,');
            expect(summary).not.toContain('5 failed');
            expect(runText).not.toContain('passed.html');
            expect(runText).not.toContain('failed.html');

            const skipped = formatTargetReport(skippedTarget, credentials);
            expect(skipped).toContain('firefox-latest skipped');
            expect(skipped).toContain('○ skipped.html (skipped)');
            expect(skipped).toContain('skip reason: QUnit test skipped');
            expect(skipped).not.toContain('✕');
            expect(skipped).not.toContain('firefox-latest failed');

            const failed = formatTargetReport(errorTargets[0], credentials);
            expect(failed).toContain('edge-latest failed');
            expect(failed).toContain('✕ failed.html (failed)');

            const failedWithSkippedTest = makeTarget(2, STATUS.FAILED, [
                createPage('failed-with-skip.html', STATUS.FAILED, {
                    modules: [createModule('module', STATUS.FAILED)],
                    tests: {
                        test: createTest('test', STATUS.FAILED),
                        skipped: createSkippedTest('skipped test', 'not supported'),
                    },
                    summary: { passed: 0, failed: 1, skipped: 1 },
                    skipReason: 'not supported',
                    error: 'failed',
                }),
            ]);
            expect(formatTargetReport(failedWithSkippedTest, credentials))
                .toContain('skip reason: not supported');
        } finally {
            kleur.enabled = previousKleurEnabled;
        }
    });

    it('accepts passed and skipped targets and pages', () => {
        const target = BROWSERSTACK_TARGETS[0];
        const passedPage = createPage('passed.html', STATUS.PASSED);
        const skippedPage = createPage('skipped.html', STATUS.SKIPPED);
        const targets: TargetReport[] = [
            {
                target,
                status: STATUS.PASSED,
                sessionIds: ['session-1'],
                actualBrowserVersion: '55.0.2883.87',
                attempts: 1,
                durationMs: 100,
                pages: [passedPage],
                summary: buildTargetSummary([passedPage]),
                error: null,
            },
            {
                target: BROWSERSTACK_TARGETS[1],
                status: STATUS.SKIPPED,
                sessionIds: ['session-2'],
                actualBrowserVersion: '131.0',
                attempts: 1,
                durationMs: 100,
                pages: [skippedPage],
                summary: buildTargetSummary([skippedPage]),
                error: null,
            },
        ];
        const report: RunReport = {
            mode: RUN_MODE.FULL,
            durationMs: 60000,
            pageCount: 1,
            concurrency: 1,
            targets,
            summary: buildRunSummary(targets),
        };
        expect(() => assertRunPassed(report)).not.toThrow();
    });

    it('rejects failed, infra, timeout and not-run statuses or errors', () => {
        const target = BROWSERSTACK_TARGETS[0];
        const passedPage = createPage('passed.html', STATUS.PASSED);
        const baseTarget: TargetReport = {
            target,
            status: STATUS.PASSED,
            sessionIds: ['session-1'],
            actualBrowserVersion: '131.0',
            attempts: 1,
            durationMs: 100,
            pages: [passedPage],
            summary: buildTargetSummary([passedPage]),
            error: null,
        };
        const makeReport = (targetReport: TargetReport): RunReport => ({
            mode: RUN_MODE.FULL,
            durationMs: 1000,
            pageCount: targetReport.pages.length,
            concurrency: 1,
            targets: [targetReport],
            summary: buildRunSummary([targetReport]),
        });

        [STATUS.FAILED, STATUS.INFRA, STATUS.TIMEOUT, STATUS.NOT_RUN].forEach((status) => {
            expect(() => assertRunPassed(makeReport({
                ...baseTarget,
                status,
            }))).toThrow(new RegExp(`target ${target.id} is ${status}`));

            const badPage = createPage('bad.html', status);
            expect(() => assertRunPassed(makeReport({
                ...baseTarget,
                pages: [badPage],
                summary: buildTargetSummary([badPage]),
            }))).toThrow(new RegExp(`target ${target.id} page bad\\.html is ${status}`));
        });

        expect(() => assertRunPassed(makeReport({
            ...baseTarget,
            error: 'target failure',
        }))).toThrow(new RegExp(`target ${target.id} has an error`));

        const failedPage = createPage('failed.html', STATUS.FAILED, { error: 'page failure' });
        expect(() => assertRunPassed(makeReport({
            ...baseTarget,
            pages: [failedPage],
            summary: buildTargetSummary([failedPage]),
        }))).toThrow(/target .* page failed\.html is failed/);

        const skippedWithError = createPage('skipped.html', STATUS.SKIPPED, { error: 'page failure' });
        const skippedTargetWithError: TargetReport = {
            ...baseTarget,
            status: STATUS.SKIPPED,
            pages: [skippedWithError],
            summary: buildTargetSummary([skippedWithError]),
            error: 'target failure',
        };
        expect(() => assertRunPassed(makeReport(skippedTargetWithError))).toThrow(
            new RegExp(`target ${target.id} has an error`),
        );

        expect(() => assertRunPassed(makeReport({
            ...baseTarget,
            status: STATUS.SKIPPED,
            pages: [skippedWithError],
            summary: buildTargetSummary([skippedWithError]),
            error: null,
        }))).toThrow(/page skipped\.html has an error/);
    });

    it('accepts a report passed by a complete retry attempt', () => {
        const target = {
            id: 'chrome-55',
            browserName: 'Chrome',
            browserVersion: '55',
            os: 'Windows',
            osVersion: '10',
        };
        const passedPage = createPage('helpers-noop.html');
        const targetReport: TargetReport = {
            target,
            status: STATUS.PASSED,
            sessionIds: ['session-1', 'session-2'],
            actualBrowserVersion: '55.0.2883.87',
            attempts: 2,
            durationMs: 1234,
            pages: [passedPage],
            summary: buildTargetSummary([passedPage]),
            error: null,
        };
        const report: RunReport = {
            mode: RUN_MODE.SMOKE,
            durationMs: 60000,
            pageCount: 1,
            concurrency: 1,
            targets: [targetReport],
            summary: buildRunSummary([targetReport]),
        };
        expect(() => assertRunPassed(report)).not.toThrow();
    });

    it('rejects a passed target that retains a failed page', () => {
        const target = {
            id: 'chrome-55',
            browserName: 'Chrome',
            browserVersion: '55',
            os: 'Windows',
            osVersion: '10',
        };
        const passedPage = createPage('helpers-noop.html');
        const failedPage: PageResult = {
            fileName: 'stale-failure.html',
            status: STATUS.FAILED,
            modules: [createModule('module', STATUS.FAILED)],
            tests: { test: createTest('test', STATUS.FAILED) },
            summary: { passed: 0, failed: 1, skipped: 0 },
            skipReason: null,
            error: 'old failure',
        };
        const targetReport: TargetReport = {
            target,
            status: STATUS.PASSED,
            sessionIds: ['session-1', 'session-2'],
            actualBrowserVersion: '55.0.2883.87',
            attempts: 2,
            durationMs: 1234,
            pages: [passedPage, failedPage],
            summary: buildTargetSummary([passedPage, failedPage]),
            error: null,
        };
        const report: RunReport = {
            mode: RUN_MODE.FULL,
            durationMs: 60000,
            pageCount: 2,
            concurrency: 1,
            targets: [targetReport],
            summary: buildRunSummary([targetReport]),
        };
        expect(() => assertRunPassed(report)).toThrow(/target chrome-55 page stale-failure\.html is failed/);
    });

    it('rejects a report with a run-level error', () => {
        const report: RunReport = {
            mode: RUN_MODE.SMOKE,
            durationMs: 1000,
            pageCount: 1,
            concurrency: 1,
            targets: [],
            summary: buildRunSummary([]),
            error: 'cleanup failed',
        };
        expect(() => assertRunPassed(report)).toThrow(/no targets were executed/);

        const passedPage = createPage('helpers-noop.html');
        const targetReport: TargetReport = {
            target: BROWSERSTACK_TARGETS[0],
            status: STATUS.PASSED,
            sessionIds: ['session-1'],
            actualBrowserVersion: '131.0',
            attempts: 1,
            durationMs: 100,
            pages: [passedPage],
            summary: buildTargetSummary([passedPage]),
            error: null,
        };
        const failedReport: RunReport = {
            mode: RUN_MODE.SMOKE,
            durationMs: 1000,
            pageCount: 1,
            concurrency: 1,
            targets: [targetReport],
            summary: buildRunSummary([targetReport]),
            error: 'cleanup failed',
        };
        expect(() => assertRunPassed(failedReport)).toThrow(/run error: cleanup failed/);
    });
});
