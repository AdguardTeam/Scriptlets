import { STATUS } from './constants';
import { buildTargetSummary, createNotRunPage } from './results';
import { type BrowserStackTarget, type TargetReport } from './types';

/**
 * Formats a thrown value as a message, including nested AggregateError errors.
 *
 * @param caught Thrown value.
 * @returns Error message.
 */
export const getErrorMessage = (caught: unknown): string => {
    if (caught instanceof AggregateError) {
        const ownMessage = caught.message || caught.name;
        const details = caught.errors
            .map((entry) => getErrorMessage(entry))
            .filter((message) => message.length > 0)
            .join('; ');
        return details ? `${ownMessage}: ${details}` : ownMessage;
    }
    if (caught instanceof Error) {
        return caught.message || caught.name;
    }
    if (typeof caught === 'string') {
        return caught;
    }
    try {
        return String(caught);
    } catch {
        return 'Unknown error';
    }
};

/**
 * Creates a not-run target report for a run which stopped before target
 * results exist.
 *
 * @param target BrowserStack target.
 * @param error Failure message.
 * @param files Test page file names.
 * @returns Target report with not-run pages for every test file.
 */
export const createFailedTargetReport = (
    target: BrowserStackTarget,
    error: string,
    files: readonly string[],
): TargetReport => {
    const pages = files.map((fileName) => createNotRunPage(fileName));
    return {
        target,
        status: STATUS.NOT_RUN,
        sessionIds: [],
        actualBrowserVersion: null,
        attempts: 0,
        durationMs: 0,
        pages,
        summary: buildTargetSummary(pages),
        error,
    };
};
