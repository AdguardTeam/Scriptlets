import { describe, expect, it } from 'vitest';

import {
    aggregatePageResult,
    assertRunPassed,
    calculateFullTimeouts,
    redactSecrets,
} from '../../tools/browserstack/results';
import {
    type PageResult,
    type ReporterModule,
    type ReporterResult,
    type ReporterTest,
    type RunReport,
    type TargetReport,
} from '../../tools/browserstack/types';

const createModule = (
    name: string,
    status = 'passed',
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
    status = 'passed',
    overrides: Partial<ReporterTest> = {},
): ReporterTest => ({
    name,
    status,
    runtime: 5,
    errors: [],
    ...overrides,
});

describe('BrowserStack results', () => {
    it('aggregates all modules and tests from a multi-module page', () => {
        const result = aggregatePageResult('multi.html', {
            moduleEnds: [
                createModule('first module'),
                createModule('second module'),
            ],
            testEnds: {
                '0-1': createTest('first test', 'passed', { runtime: null }),
                '1-2': createTest('second test', 'passed', {
                    runtime: 7,
                    errors: [{ message: 'informational' }],
                }),
            },
        });

        expect(result.fileName).toBe('multi.html');
        expect(result.status).toBe('passed');
        expect(result.error).toBeNull();
        expect(result.modules).toHaveLength(2);
        expect(result.modules.map((module) => module.name)).toEqual(['first module', 'second module']);
        expect(Object.keys(result.tests)).toEqual(['0-1', '1-2']);
        expect(result.tests['0-1'].runtime).toBeNull();
        expect(result.tests['1-2'].errors).toEqual([{ message: 'informational' }]);
    });

    it('fails a page for any failed or skipped module or test', () => {
        const cases: Array<{
            label: string;
            moduleEnds: ReporterModule[];
            testEnds: Record<string, ReporterTest>;
            expected: RegExp;
        }> = [
            {
                label: 'failed module',
                moduleEnds: [createModule('broken module', 'failed')],
                testEnds: { a: createTest('ok test') },
                expected: /module "broken module" \(failed\)/,
            },
            {
                label: 'skipped module',
                moduleEnds: [createModule('skipped module', 'skipped')],
                testEnds: { a: createTest('ok test') },
                expected: /module "skipped module" \(skipped\)/,
            },
            {
                label: 'failed test',
                moduleEnds: [createModule('ok module')],
                testEnds: { a: createTest('broken test', 'failed') },
                expected: /test "broken test" \(failed\)/,
            },
            {
                label: 'skipped test',
                moduleEnds: [createModule('ok module')],
                testEnds: { a: createTest('skipped test', 'skipped') },
                expected: /test "skipped test" \(skipped\)/,
            },
            {
                label: 'todo test',
                moduleEnds: [createModule('ok module')],
                testEnds: { a: createTest('todo test', 'todo') },
                expected: /test "todo test" \(todo\)/,
            },
        ];

        cases.forEach(({
            moduleEnds,
            testEnds,
            expected,
        }) => {
            const result = aggregatePageResult('page.html', { moduleEnds, testEnds });
            expect(result.status).toBe('failed');
            expect(result.error).toMatch(/Page page\.html failed:/);
            expect(result.error).toMatch(expected);
        });
    });

    it('rejects missing empty or malformed reporter data', () => {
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
        ];

        invalidValues.forEach((invalid) => {
            expect(() => aggregatePageResult(
                'bad.html',
                invalid as ReporterResult,
            )).toThrow(/Malformed reporter result/);
        });
    });

    it('calculates full-run timeouts from smoke wall time', () => {
        expect(calculateFullTimeouts(60000, 10)).toEqual({
            watchdogMinutes: 15,
            jobTimeoutMinutes: 45,
        });
        expect(calculateFullTimeouts(120000, 5)).toEqual({
            watchdogMinutes: 15,
            jobTimeoutMinutes: 45,
        });
        expect(calculateFullTimeouts(20000, 1)).toEqual({
            watchdogMinutes: 1,
            jobTimeoutMinutes: 31,
        });
        expect(calculateFullTimeouts(45000, 135)).toEqual({
            watchdogMinutes: 152,
            jobTimeoutMinutes: 182,
        });

        expect(() => calculateFullTimeouts(0, 10)).toThrow(/Invalid smoke duration/);
        expect(() => calculateFullTimeouts(-1, 10)).toThrow(/Invalid smoke duration/);
        expect(() => calculateFullTimeouts(60000, 0)).toThrow(/Invalid page count/);
        expect(() => calculateFullTimeouts(60000, 1.5)).toThrow(/Invalid page count/);
    });

    it('rejects estimates that exceed the job limit', () => {
        expect(calculateFullTimeouts(60000, 220)).toEqual({
            watchdogMinutes: 330,
            jobTimeoutMinutes: 360,
        });
        expect(() => calculateFullTimeouts(60000, 221)).toThrow(/exceeds the 330-minute limit/);
        expect(() => calculateFullTimeouts(120000, 111)).toThrow(/exceeds the 330-minute limit/);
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

    it('accepts a report passed by a complete retry attempt', () => {
        const target = {
            id: 'chrome-55',
            browserName: 'Chrome',
            browserVersion: '55',
            os: 'Windows',
            osVersion: '10',
        };
        const passedPage: PageResult = {
            fileName: 'helpers-noop.html',
            status: 'passed',
            modules: [createModule('module')],
            tests: { test: createTest('test') },
            error: null,
        };
        const targetReport: TargetReport = {
            target,
            status: 'passed',
            sessionIds: ['session-1', 'session-2'],
            actualBrowserVersion: '55.0.2883.87',
            attempts: 2,
            durationMs: 1234,
            pages: [passedPage],
            error: null,
        };
        const report: RunReport = {
            mode: 'smoke',
            durationMs: 60000,
            pageCount: 1,
            concurrency: 3,
            targets: [targetReport],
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
        const passedPage: PageResult = {
            fileName: 'helpers-noop.html',
            status: 'passed',
            modules: [createModule('module')],
            tests: { test: createTest('test') },
            error: null,
        };
        const failedPage: PageResult = {
            fileName: 'stale-failure.html',
            status: 'failed',
            modules: [createModule('module', 'failed')],
            tests: { test: createTest('test', 'failed') },
            error: 'old failure',
        };
        const targetReport: TargetReport = {
            target,
            status: 'passed',
            sessionIds: ['session-1', 'session-2'],
            actualBrowserVersion: '55.0.2883.87',
            attempts: 2,
            durationMs: 1234,
            pages: [passedPage, failedPage],
            error: null,
        };
        const report: RunReport = {
            mode: 'full',
            durationMs: 60000,
            pageCount: 2,
            concurrency: 3,
            targets: [targetReport],
        };
        expect(() => assertRunPassed(report)).toThrow(/target chrome-55 page stale-failure\.html is failed/);
    });
});
