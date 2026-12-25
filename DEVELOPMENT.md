# Development Guide

This guide covers setting up your development environment, building the
library, running tests, and contributing code to the AdGuard Scriptlets and
Redirect Resources library.

## Prerequisites

### Required Tools

| Tool      | Version       | Notes                              |
| --------- | ------------- | ---------------------------------- |
| [Node.js] | 22.23.5       | Use [nvm] to manage versions       |
| [pnpm]    | >=12.26.0 <13 | Package manager                    |
| [Git]     | Latest        | Version control                    |
| [jq]      | Latest        | JSON processor for CI report tests |

> **Note**: Development is tested on macOS and Linux. Windows users should use
> WSL or a virtual machine.

[Node.js]: https://nodejs.org/
[nvm]: https://github.com/nvm-sh/nvm
[pnpm]: https://pnpm.io/
[Git]: https://git-scm.com/
[jq]: https://jqlang.github.io/jq/
[Conventional Commits]: https://www.conventionalcommits.org/en/v1.0.0/

## Getting Started

### 1. Clone the Repository

```bash
git clone git@github.com:AdGuardSoftwareLimited/ext-scriptlets.git
cd ext-scriptlets
```

> The canonical source lives in the private repo
> `AdGuardSoftwareLimited/ext-scriptlets`; it is mirrored to the public
> `AdguardTeam/Scriptlets` on every push to `master`.

### 2. Install Dependencies

```bash
pnpm install
```

> **Note on the `basic-ftp` override**: `pnpm-workspace.yaml` pins the transitive
> `basic-ftp` dependency to the security-fixed `5.2.1` via `overrides`.
> It is not declared in any manifest directly — it comes in through Puppeteer's
> proxy chain (`get-uri` → `pac-proxy-agent`), which QUnit tests use. When this
> override can be dropped: once the upstream chain resolves `basic-ftp@>=5.2.1`
> on its own (check `pnpm why basic-ftp`), remove the entry from `overrides`.

### 3. Build the Library

```bash
pnpm build
```

Build output goes to `dist/`.

### 4. Run Tests

```bash
# All tests (Vitest + smoke + QUnit)
pnpm test

# Vitest only
pnpm test:vitest

# QUnit only (scriptlets)
pnpm test:qunit scriptlets

# QUnit only (redirects)
pnpm test:qunit redirects

# Single scriptlet with rebuild
pnpm test:qunit scriptlets --name <scriptlet-name>

# Only rebuild a single scriptlet test, e.g. while it is open with --gui
pnpm test:qunit scriptlets --name <scriptlet-name> --build

# BrowserStack smoke (8 targets), requires BROWSERSTACK_USER and BROWSERSTACK_KEY
pnpm browserstack:smoke

# BrowserStack smoke, then full run after smoke passes
pnpm browserstack
```

### 5. Run Linters

```bash
# All linters
pnpm lint

# Individual linters
pnpm lint:code   # ESLint
pnpm lint:types  # TypeScript type checking
pnpm lint:md     # markdownlint
```

### 6. BrowserStack tests

BrowserStack runs require `BROWSERSTACK_USER` and `BROWSERSTACK_KEY` in the
environment or in a local `.env` file. Locally, missing credentials fail before
test files or connections are touched. In CI (`GITHUB_ACTIONS=true`) missing
secrets skip the run with a warning.

- `pnpm browserstack:smoke` builds the QUnit bundles and runs the
  `helpers-noop.html` smoke check against the eight-target matrix.
- `pnpm browserstack` builds the QUnit bundles, runs smoke, and starts the
  full run only after smoke passes.
- The supported target matrix is:
    - `chrome-latest`: Chrome latest on Windows 11
    - `firefox-latest`: Firefox latest on Windows 11
    - `edge-latest`: Edge latest on Windows 11
    - `safari-latest`: Safari latest on OS X Sequoia
    - `chrome-55`: Chrome 55 on Windows 10
    - `firefox-52`: Firefox 52 on Windows 10
    - `edge-80`: Edge 80 on Windows 10
    - `safari-13`: Safari 13 on OS X Catalina
- The current BrowserStack plan allows one parallel session, so the runner
  uses concurrency 1. Use `--target <id>` and `--output-dir <dir>` with any
  mode, or `--full-only --watchdog-minutes <minutes>` to run only the full page
  set. In CI, smoke runs nightly and manually, while full runs only on manual
  `workflow_dispatch` with `run_full: true`.
- A test page gets one status: `passed`, `failed` (a failed QUnit test or
  malformed reporter result), `skipped` (no failed test or module and at least
  one skipped test or module), `timeout` (page load or readiness timeout),
  `infra` (driver or session error), or `not-run`. Skip reasons are stored in
  `page.skipReason` and `test.skipReason`.
- A target usually gets the worst status of its pages in this order:
  `not-run > infra > timeout > failed > skipped > passed`. A target with at
  least one `not-run` page is `not-run`, even when most pages finished.
  Teardown errors after the pages finish or an empty test file list force the
  target status to `failed`. When an attempt error and a teardown error occur
  together, the target keeps the worst status of its pages and `target.error`
  contains both errors. After a shutdown, `target.error` contains only the
  shutdown error, also when `close()` failed. If an attempt is retried, the
  teardown error of the failed attempt is not in the report or the log; only
  the error of the last attempt is included when the target fails.
  `target.error` is set only for non-accepted targets; passed and skipped
  targets have `error: null`.
- Failed, timed-out and skipped pages do not stop the target and are not
  retried. An infra error stops the remaining pages as `not-run`. The target
  retries from the first unfinished (`not-run` or `infra`) page only for a
  retryable infra error: session creation or loss, a connection error whose
  `code` or first message word is `ECONNRESET`, `ECONNREFUSED`, `ETIMEDOUT`,
  `EAI_AGAIN` or `ENOTFOUND`, a message with `socket hang up`, tunnel errors,
  or session-busy errors. Other driver errors leave the `infra` and `not-run`
  pages without a retry. Retries keep finished pages and append session IDs.
- After 3 consecutive page timeouts, the runner stops the target, leaves the
  remaining pages `not-run`, and sets the target error. This prevents a broken
  tunnel from waiting the full page timeout for every remaining page.
- The smoke report check requires every target and page to be `passed`. The
  manual full report check accepts `passed` and `skipped` targets and pages
  with null errors. Diagnostics print the run-level `error` as well as failed
  targets and pages.
- `error` is set only for failures of the run itself, e.g. the tunnel, the
  cleanup or the watchdog. Page and target errors are stored in
  `pages[].error` and `target.error`; when only pages or targets fail, the
  run-level error is not set, and without `--allow-failures` the report does
  not duplicate them. If cleanup or the watchdog also fails, `error` contains
  the combined error together with the primary error. With `--allow-failures`,
  a failed run writes the report and returns it. Without this flag, a run-level
  error is still saved in the report before the run throws.

## Available Commands

| Command                                            | Description                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------------ |
| `pnpm install`                                     | Install dependencies                                                     |
| `pnpm build`                                       | Clean `dist/` and build all bundles                                      |
| `pnpm test`                                        | Run all tests (Vitest + smoke + QUnit)                                   |
| `pnpm test:vitest`                                 | Run Vitest tests only                                                    |
| `pnpm test:qunit scriptlets`                       | Run QUnit tests for all scriptlets                                       |
| `pnpm test:qunit redirects`                        | Run QUnit tests for all redirects                                        |
| `pnpm test:qunit helpers`                          | Run QUnit tests for helpers                                              |
| `pnpm test:qunit scriptlets --name <name>`         | Run a single scriptlet test with rebuild                                 |
| `pnpm test:qunit scriptlets --name <name> --build` | Only rebuild a single scriptlet test, without running it                 |
| `pnpm test:qunit:build`                            | Build QUnit test bundles (CI split-stage)                                |
| `pnpm test:qunit:run`                              | Run QUnit tests without rebuilding (CI split-stage)                      |
| `pnpm browserstack:smoke`                          | Build QUnit bundles and run BrowserStack smoke (8 targets)               |
| `pnpm browserstack`                                | Build bundles, run BrowserStack smoke, then full after smoke passes      |
| `pnpm tgz`                                         | Pack `scriptlets.tgz` (needs a version)                                  |
| `pnpm lint`                                        | Run all linters                                                          |
| `pnpm lint:code`                                   | Run ESLint                                                               |
| `pnpm lint:types`                                  | Run TypeScript type checking (`tsc --noEmit` and Node config)            |
| `pnpm lint:md`                                     | Run markdownlint                                                         |
| `pnpm wiki`                                        | Regenerate the whole wiki (compatibility table, then docs)               |
| `pnpm wiki:build-table`                            | Regenerate compatibility table                                           |
| `pnpm wiki:build-docs`                             | Regenerate scriptlet/redirect wiki docs from JSDoc                       |

> **Note**: `pnpm tgz` (and `pnpm pack`) need a version in `package.json`,
> which ships versionless. CI stamps the dev version via the shared
> `set-dev-version` action before packaging; locally you must stamp it first
> (mirroring `tests/smoke/exports/test.sh`), otherwise `pnpm tgz` fails with
> `ERR_PNPM_PACKAGE_VERSION_NOT_FOUND`.

## Development Workflow

### Branching Strategy

1. Create a feature branch from `master`
2. Make your changes
3. Ensure all checks pass (see Before Committing below)
4. Submit a pull request to `master`

### Before Committing

Run these checks before every commit:

```bash
# Lint all (ESLint + TypeScript + markdownlint)
pnpm lint

# Run the relevant test suite
pnpm test:qunit scriptlets --name <name>          # for scriptlet changes
pnpm test:vitest                                  # for API/converter/validator/helper changes and scriptlet specs
```

Both must pass with no errors.

### Commit Message Convention

Every commit message MUST start with the ticket number (`AG-XXX`) so it
auto-links with the task tracker, followed by a short description in the
present tense:

```text
AG-XXX <short description in present tense>
```

Examples:

- `AG-55716 Add reusable publish-release workflow`
- `AG-4321 Fix redirect after login`
- `AG-99 Update dependencies`

Automated commits that CI creates on its own (for example, the wiki
regeneration during the release flow, which has no ticket number) use a
[Conventional Commits] prefix such as `docs:` — e.g.
`docs: regenerate wiki docs for release`.

## Common Tasks

### Adding a New Scriptlet

1. Run `/sdd-spec <scriptlet description>` then `/sdd-plan` to create the spec
   and plan.
2. Create `src/scriptlets/<name>.ts` with a JSDoc header which has the
   `@scriptlet` (or `@trustedScriptlet`), `@description` and `@added unknown.`
   tags only, in this order, see rule 3 of the code guidelines in
   [AGENTS.md](AGENTS.md#ii-code-quality-standards).
3. Export the scriptlet function and the list of its names, the primary name
   first, then the aliases, and set the `primaryName` property of the
   function, and its `injections` property to the helpers which it uses, also
   the ones which they use, see Helper injection mechanism in
   [AGENTS.md](AGENTS.md#helper-injection-mechanism):

    ```typescript
    export const exampleNames = [
        'example',
        'ubo-example.js',
    ];

    // eslint-disable-next-line prefer-destructuring
    example.primaryName = exampleNames[0];

    example.injections = [
        hit,
    ];
    ```

   Then re-export the function in `src/scriptlets/scriptlets-list.ts`, e.g.
   `export { example } from './example';`, and the names in
   `src/scriptlets/scriptlets-names-list.ts`, e.g.
   `export { exampleNames } from './example';`.
4. Add a QUnit test file at `tests/scriptlets/<name>.test.js` and import it in
   `tests/scriptlets/index.test.js`, which `pnpm lint:test-lists` checks.
5. Update `scripts/compatibility-table.json` with the new entry, except for
   a trusted scriptlet.
6. If the scriptlet has a counterpart in uBO or ABP, file a task to add it to
   the compatibility table of scriptlets of AGTree
   (`packages/agtree/src/compatibility-tables/scriptlets/` in tsurlfilter),
   which the converters of this library use, e.g. `convertAdgToUbo()`.
7. Run `pnpm test:qunit scriptlets --name <name>` to verify.
8. Run `pnpm wiki` to regenerate the wiki documentation.

### Adding a New Redirect Resource

1. Run `/sdd-spec <redirect description>` then `/sdd-plan`.
2. For a redirect with code, create `src/redirects/<name>.ts` with a JSDoc
   header which has the `@redirect`, `@description` and `@added unknown.` tags
   only, in this order, see rule 3 of the code guidelines in
   [AGENTS.md](AGENTS.md#ii-code-quality-standards). Export the redirect
   function and the list of its names, and set its `primaryName` and
   `injections` properties, as for a scriptlet, see
   [Adding a New Scriptlet](#adding-a-new-scriptlet), e.g.
   `Example.primaryName = ExampleNames[0];` and
   `Example.injections = [hit];`. Then re-export the function in
   `src/redirects/redirects-list.js` and the names in
   `src/redirects/redirects-names-list.js`. Such a redirect has no YAML
   manifest. If it is also a scriptlet, add `src/scriptlets/<name>.ts` which
   re-exports the function and the names with a `@scriptlet` header, re-export
   them in `src/scriptlets/scriptlets-list.ts` and
   `src/scriptlets/scriptlets-names-list.ts`, add its test to
   `tests/scriptlets/` and import it in `tests/scriptlets/index.test.js`, and
   add its entry to the scriptlets section of
   `scripts/compatibility-table.json` as well.
3. For a static redirect, e.g. an image or an empty file, add its entry to
   `src/redirects/static-redirects.yml`. For a blocking redirect, e.g.
   `click2load.html`, add its entry to `src/redirects/blocking-redirects.yml`
   and its HTML template and script to `src/redirects/blocking-redirects/`,
   and build them as `click2load` is built, i.e. add a config as
   `click2LoadConfig` of `rollup.config.js`, which builds the script into
   `tmp/` and the HTML with the inlined script into `dist/redirect-files/`,
   and run it in `buildClick2Load()` of `scripts/build-redirects.js`, as
   `getBlockingRedirects()` reads both files.
4. Add a QUnit test file at `tests/redirects/<name>.test.js` and import it in
   `tests/redirects/index.test.js`, which `pnpm lint:test-lists` checks.
5. Update `scripts/compatibility-table.json` with the new entry.
6. File a task to add the redirect to the compatibility table of redirects of
   AGTree (`packages/agtree/src/compatibility-tables/redirects/` in
   tsurlfilter), with its uBO name if uBO has one, before the release. The
   validators and converters of this library read that table, not
   `scripts/compatibility-table.json`, so until a version of AGTree with it is
   used here, `isValidAdgRedirectRule()` rejects rules with the redirect, and
   `convertAdgRedirectToUbo()` does not convert it to its uBO name.
7. Run `pnpm test:qunit redirects --name <name>` to verify.
8. Run `pnpm wiki` to regenerate the wiki documentation.

### Updating Wiki Documentation

```bash
# Regenerate the whole wiki: compatibility table, then the docs
pnpm wiki

# Regenerate only one part
pnpm wiki:build-table
pnpm wiki:build-docs
```

If `pnpm wiki` reports that the sources have changed, review
`scripts/compatibility-table.json`, run `pnpm wiki` again, and only then commit
the result.

> **Note**: Files in `wiki/` are auto-generated. Do **not** edit them manually.

### Releasing

Releases are driven by `CHANGELOG.md` and GitHub Actions; `package.json` has no
`version` field (it is injected at build time).

Clean local builds do not modify `package.json`. They derive a development
version by incrementing the patch component of the latest released
`CHANGELOG.md` heading and appending `-dev`. CI stamps that same development
version via the shared `set-dev-version` action before Docker packaging.

Developer preconditions before requesting a release:

1. Ensure the changes are listed under `## [Unreleased]` in `CHANGELOG.md`.
2. If a release adds new scriptlets/redirects, resolve the `@added unknown`
   wiki-version TODO at the top of `CHANGELOG.md` for the target version (the
   wiki is regenerated from JSDoc during the release flow).

For the full release flow (Prepare release PR → merge → Publish release), see
[DEPLOYMENT.md](DEPLOYMENT.md).

## Additional Resources

- [AGENTS.md](AGENTS.md) — AI agent instructions and code guidelines
- [README.md](README.md) — Project overview and usage documentation
- [CHANGELOG.md](CHANGELOG.md) — Version history
- [AdGuard JavaScript Code Guidelines](https://github.com/AdguardTeam/CodeGuidelines/blob/master/JavaScript/Javascript.md)
