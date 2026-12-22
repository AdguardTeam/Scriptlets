import { STATUS } from './constants';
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
 * Creates an empty failed target report for a run which stopped before target
 * results exist.
 *
 * @param target BrowserStack target.
 * @param error Failure message.
 * @returns Failed target report.
 */
export const createFailedTargetReport = (
    target: BrowserStackTarget,
    error: string,
): TargetReport => ({
    target,
    status: STATUS.FAILED,
    sessionIds: [],
    actualBrowserVersion: null,
    attempts: 0,
    durationMs: 0,
    pages: [],
    error,
});
