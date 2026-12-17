declare module 'browserstack-local' {
    export interface LocalOptions {
        key?: string;
        forceLocal?: boolean;
        force?: boolean;
        localIdentifier?: string;
        verbose?: boolean | string;
        only?: string;
        onlyAutomate?: boolean;
        forceProxy?: boolean;
        proxyHost?: string;
        proxyPort?: number | string;
        proxyUser?: string;
        proxyPass?: string;
        logFile?: string;
        parallelRuns?: string | number;
        [key: string]: unknown;
    }

    export class Local {
        constructor();

        start(options: LocalOptions, callback: (error?: Error) => void): void;

        stop(callback: (error?: Error) => void): void;

        isRunning(): boolean;
    }
}
