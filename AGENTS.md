# AGENTS.md

## Project overview

AdGuard's JavaScript library of Scriptlets and Redirect resources, providing
extended capabilities for content blocking. Scriptlets are small JavaScript
functions injected into web pages via declarative filter rules. Redirect
resources substitute network requests with local no-op or stub responses.
The library also exposes APIs for rule validation, conversion between
AdGuard/uBO/ABP syntaxes, and compatibility metadata.

## Table of contents

- [Technical context](#technical-context)
- [Project structure](#project-structure)
- [Build and test commands](#build-and-test-commands)
- [Contribution instructions](#contribution-instructions)
- [Code guidelines](#code-guidelines)
    - [I. Architecture](#i-architecture)
    - [II. Code quality standards](#ii-code-quality-standards)
    - [III. Testing discipline](#iii-testing-discipline)
    - [IV. Other](#iv-other)

## Technical Context

- **Language and version**: TypeScript 5.x and JavaScript (mixed codebase),
  compiled via Babel + Rollup
- **Primary dependencies**: `@adguard/agtree` (rule parsing), `js-yaml`
  (redirect manifests)
- **Storage**: None
- **Testing**: QUnit (browser-level via Puppeteer), Vitest (jsdom), and
  BrowserStack Selenium smoke/full runner
- **Target platform**: Browser extension and Corelibs
- **Project type**: single
- **Performance goals**: N/A
- **Constraints**: Array destructuring is forbidden in `src/` — Babel's
  `_slicedToArray` helper is not available in the bundled runtime
- **Scale/scope**: Used by AdGuard products (CoreLibs, Browser Extension,
  Safari, iOS) and filter list maintainers

> All `dependencies` and `devDependencies` must be pinned to exact versions (no caret `^`, etc.).

## Project structure

```text
scriptlets/
├── .github/
│   └── workflows/            # GitHub Actions: ci, cleanup-merged-branch, mirror,
│                             # prepare/publish release
├── scripts/                  # Build and utility scripts (build, test, wiki)
├── src/
│   ├── converters/           # Rule syntax converters (ADG ↔ UBO ↔ ABP)
│   ├── helpers/              # Shared utilities used by scriptlets/redirects
│   ├── redirects/            # Redirect resource source files + YAML manifests
│   │   └── blocking-redirects/  # Blocking redirect resources (click2load)
│   ├── scriptlets/           # Individual scriptlet source files (.js/.ts)
│   ├── validators/           # Rule validation functions
│   └── index.ts              # Main public API entry point
├── tests/
│   ├── api/                  # Vitest tests for converters and validators
│   ├── helpers/              # QUnit and Vitest tests for helper utilities
│   ├── redirects/            # QUnit tests for redirect resources
│   ├── scriptlets/           # QUnit and Vitest tests for scriptlets
│   ├── scripts/              # Vitest tests for scripts/, tools/browserstack/,
│   │                         # and CI workflow/Dockerfile infrastructure checks
│   ├── smoke/                # Smoke tests for ESM exports
│   └── vitest-helpers.ts     # Vitest-only test utilities (e.g. jsdom workarounds)
├── tools/
│   └── browserstack/         # BrowserStack Selenium runner, config and reports
├── types/                    # Ambient type declarations
├── wiki/                     # Auto-generated documentation (scriptlet/redirect docs, compatibility table)
├── .dockerignore             # Docker build context exclusions
├── .eslintrc.cjs             # ESLint configuration
├── .markdownlint.json        # Markdownlint configuration
├── rollup.config.js          # Rollup bundle configuration
├── tsconfig.json             # TypeScript configuration
├── tsconfig.node.json        # TypeScript configuration for Node tools and specs
├── vitest.config.ts          # Vitest configuration
├── DEPLOYMENT.md             # Release and npm publish runbook
├── DEVELOPMENT.md            # Development guide
├── package.json              # Package manifest and scripts
└── pnpm-workspace.yaml       # pnpm workspace settings, overrides, and build allowlist
```

## Build and test commands

- `pnpm install` — install dependencies
- `pnpm build` — clean `dist/` and build all bundles
- `pnpm test` — run all tests (Vitest + smoke + QUnit)
- `pnpm test:vitest` — run Vitest tests only
- `pnpm test:qunit scriptlets` — run QUnit tests for all scriptlets
- `pnpm test:qunit redirects` — run QUnit tests for all redirects
- `pnpm test:qunit helpers` — run QUnit tests for helpers
- `pnpm test:qunit scriptlets --name <name>` — rebuild and run a single
  scriptlet test
- `pnpm test:qunit scriptlets --name <name> --build` — only rebuild a single
  scriptlet test, without running it, e.g. while it is open with `--gui`
- `pnpm test:qunit:build` — build the QUnit test bundles without running them
  (CI split-stage equivalent of `test:qunit --build`; paired with `test:qunit:run`)
- `pnpm test:qunit:run` — run the QUnit tests without rebuilding (CI
  split-stage; expects `test:qunit:build` to have run first)
- `pnpm browserstack:smoke` — build QUnit bundles and run the BrowserStack
  smoke check (`helpers-noop.html`) against the browser matrix; locally it
  requires `BROWSERSTACK_USER` and `BROWSERSTACK_KEY` in the environment or
  `.env`, while in CI (`GITHUB_ACTIONS=true`) missing secrets skip the run
  with a warning. Supports `--target`, `--output-dir`, and `--concurrency`;
  the current BrowserStack plan allows only 1 parallel session, so the runner
  uses concurrency 1 and rejects larger values. Session-limit errors are
  retried with a delay and reported clearly. CI runs smoke nightly on
  `schedule` and manually on `workflow_dispatch`.
- `pnpm browserstack` — build QUnit bundles and run smoke, then the full
  BrowserStack run only after smoke passes. Use `--full-only
  --watchdog-minutes <number>` to run only the full page set; full-only
  requires an explicit watchdog between 1 and 330 minutes. Use
  `--allow-failures` in containers to write the JSON report and exit
  successfully after failed targets or pages, so CI can upload the report
  and fail the job from its JSON content. In CI the full job runs only on
  manual `workflow_dispatch` with `run_full: true`; it is a diagnostics run
  and stays out of the nightly schedule until the browser matrix is green.
- `pnpm tgz` — pack `@adguard/scriptlets` into `scriptlets.tgz` (requires a
  version; CI stamps it via `set-dev-version`, local builds must stamp first)
- `pnpm lint` — run all linters
- `pnpm lint:code` — run ESLint
- `pnpm lint:types` — run TypeScript type checking (`tsc --noEmit` and
  `tsc --noEmit -p tsconfig.node.json`)
- `pnpm lint:md` — run markdownlint
- `pnpm wiki` — regenerate the whole wiki (compatibility table, then docs)
- `pnpm wiki:build-table` — regenerate compatibility table
- `pnpm wiki:build-docs` — regenerate scriptlet/redirect wiki docs from JSDoc

## Contribution instructions

You MUST follow the following rules for EVERY task that you perform:

- You MUST verify your changes pass all static analysis checks before completing
  a task:
    - `pnpm lint:code` to run ESLint
    - `pnpm lint:types` to check TypeScript types
    - `pnpm lint:md` to check Markdown formatting

- You MUST update or add unit tests for any changed code.

- You MUST run the test suite to verify your changes do not break existing
  functionality. For scriptlet/redirect changes use
  `pnpm test:qunit scriptlets --name <name>` (or `redirects`).
  For API/validator/converter and helper changes, and for scriptlets which have
  Vitest specs in `tests/scriptlets/`, use `pnpm test:vitest`, or e.g.
  `pnpm test:vitest tests/scriptlets/<name>.spec.js` for a single spec.

- When making changes to the project structure, ensure the Project structure
  section in `AGENTS.md` is updated and remains valid.

- When the task is finished update `CHANGELOG.md` file and explain changes in
  the `Unreleased` section. Add entries to the appropriate subsection (`Added`,
  `Changed`, or `Fixed`) if it already exists; do not create duplicate
  subsections. Changes limited to tests (e.g. `tests/`) or CI configuration
  (e.g. `.github/workflows/` or `Dockerfile`) MUST NOT add CHANGELOG entries —
  they are internal infrastructure and do not affect the published library.

- Write each `CHANGELOG.md` entry for a user: one or two sentences about what
  changes for them, about as long as the neighboring entries, one bullet per
  user-visible effect. Do not narrate the old behavior or what did not change,
  and leave out internal mechanics and follow-up tickets. When an example needs
  a domain, use `example.com` or `example.org`.

- CI/CD runs on GitHub Actions (`.github/workflows/`): `ci.yml` uses the shared
  `set-dev-version` action before Docker builds, while `mirror.yml`,
  `prepare-release.yml`, and `publish-release.yml` delegate to shared reusable
  workflows. `cleanup-merged-branch.yml` deletes a merged PR head branch via
  `ext-shared-actions/delete-merged-branch.yml`, keeping `archive/*`,
  `develop`, `dist`, `master`, and branches starting with `release`
  (including `release-bump/<tag>`) or `hotfix`. `package.json` MUST NOT
  contain a committed `version` field.
  Clean local builds derive the next patch `-dev` version from the latest
  released `CHANGELOG.md` heading. CI stamps that same development version,
  and release builds stamp the manually selected release version. The build
  MUST propagate the resolved value unchanged into `SCRIPTLETS_VERSION`,
  `dist/redirects.yml`, and `dist/scriptlets.corelibs.json`.

- All CI `docker build` invocations land on a single shared BuildKit instance,
  so Docker build steps MUST run strictly one after another
  (`lint` → `vitest` → `qunit` → `smoke-tests` → `build`). Concurrent builds
  can crash the builder (`error reading from server: EOF`) and fail the entire
  job at once. `ci.yml` defines three jobs:
    - `ci` runs only on `pull_request` and `push`. Its Docker steps are
      sequential within that job.
    - `browserstack-smoke` runs on `schedule` and `workflow_dispatch`, runs
      the eight-target smoke check, and uploads the smoke report.
    - `browserstack` has `needs: browserstack-smoke` and runs only on
      `workflow_dispatch` with `run_full: true`. It runs the manual full
      diagnostics, so `schedule` runs smoke only.
    All three jobs use the same job-level concurrency group
    `ext-scriptlets-buildkit` with `cancel-in-progress: false` and
    `queue: max`, so CI and BrowserStack builds serialize on the shared
    BuildKit instance instead of overlapping, and pending runs wait instead of
    cancelling each other. A manual dispatch runs BrowserStack jobs only and
    does not run the `ci` job. If only one self-hosted runner exists in
    `team-extensions`, GitHub also assigns jobs one at a time. The Dockerfile
    caps the Node heap (`NODE_OPTIONS=--max-old-space-size=1536`, most of the
    1800m buildx memory cap, with headroom for non-heap RSS) and skips the
    Chromium download in the smoke-test stage to keep per-build memory low.

- Docker builds MUST NOT pass cache-busting `--build-arg` values (e.g.
  `BUILD_RUN_ID`) whose only effect is to invalidate cached layers.  The
  previous `BUILD_RUN_ID` ARG wrote `/tmp/.build-run-id` (a file no script
  ever read) inside every build stage, busting the cache on every CI run and
  ballooning the shared BuildKit cache to >12 GB.  Sibling repos
  (`ext-disable-amp`, `ext-userscripts-wrapper`) do without it.  If you need to
  embed build metadata into artifacts, do it via build-args consumed by a
  dedicated final stage, or stamp it into `package.json`/dist files directly.

- CI workflows MUST NOT hardcode the remote BuildKit host address (e.g.
  `buildkit-extensions-0.buildkit-extensions-hl.github-runners.svc.cluster.local`).
  That cluster hostname can change over time, and embedding it couples CI to a
  specific Kubernetes deployment. Hacking `docker buildx prune` into a per-run
  workflow step is not recommended.

- Do NOT add an aggregate "all checks passed" job to `ci.yml`: the org-wide
  `AdGuardSoftwareLimited/actions/.github/workflows/check-master.yml`
  ("Branch up-to-date check", required by branch protection) already waits
  for every check run on the PR head SHA and blocks the merge until all
  succeed.

- If the prompt essentially asks you to refactor or improve existing code, check
  if you can phrase it as a code guideline. If it's possible, add it to
  the relevant Code guidelines section in `AGENTS.md`.

- After completing the task you MUST verify that the code you've written
  follows the Code guidelines in this file.

- When adding a new scriptlet or redirect resource, you MUST update
  `scripts/compatibility-table.json` accordingly (except for trusted
  scriptlets).

- Use `pnpm` as the package manager. Do not use `npm` or `yarn`.

- Commit messages MUST start with the ticket number (`AG-XXX`) so they
  auto-link with the task tracker, followed by a short description in the
  present tense (e.g. `AG-1234 Fix login redirect`). Automated commits made by
  CI (e.g. the wiki regeneration during the release flow) use a
  [Conventional Commits] prefix such as `docs:` instead.

[Conventional Commits]: https://www.conventionalcommits.org/en/v1.0.0/

### Spec-Driven Development (SDD)

Non-trivial changes MUST be preceded by a spec created with the SDD slash
commands, which should be available globally (preferred).

Specs are local-only and never committed — `.sdd/` contents are
gitignored (see `.gitignore`).

## Code guidelines

### I. Architecture

The library is organized into four public entry points, each exposed via
`package.json` `exports`:

1. **`@adguard/scriptlets`** (`src/index.ts`) — main API: `invoke()`,
   `getScriptletFunction()`, `SCRIPTLETS_VERSION`.
2. **`@adguard/scriptlets/redirects`** (`src/redirects/`) — `Redirects` class,
   `getRedirectFilename()`, `isBlocking()`.
3. **`@adguard/scriptlets/converters`** (`src/converters/`) — rule syntax
   converters (ADG ↔ UBO ↔ ABP).
4. **`@adguard/scriptlets/validators`** (`src/validators/`) — rule validation
   functions.

Each scriptlet is a single file in `src/scriptlets/` with a JSDoc header
containing `@scriptlet` or `@trustedScriptlet`, `@description` and `@added`
tags, see rule 3 of [Code quality standards](#ii-code-quality-standards).
These tags drive auto-generated wiki documentation.

Shared logic lives in `src/helpers/`. Helpers are bundled into each scriptlet
at build time — they MUST NOT have module-level side effects or rely on
module-level state. Calling a helper may have side effects, e.g.
`mockAdobeVisitor()` sets the globals of the page.

**Rationale**: Scriptlets are inlined into web pages individually; they cannot
share runtime modules so all dependencies must be statically bundleable.

#### Helper injection mechanism

Each scriptlet (and redirect) declares an `injections` array — a flat list of
helper functions that are stringified and concatenated to the scriptlet code at
build time (see `attachDependencies()` in `src/helpers/injector.ts`).

**Injection resolution is NOT transitive.** Although helpers may `import` other
helpers at the TypeScript/module level (e.g. `getDescriptorAddon` imports
`randomId`), those transitive imports are NOT automatically included in the
built scriptlet output. The build system stringifies each function listed in
`injections` individually via `.toString()` — it does not follow or resolve
`import` statements inside those functions.

Therefore, if a scriptlet uses helper **A** and helper **A** internally calls
helper **B**, the scriptlet MUST list **both A and B** in its `injections`
array. Omitting **B** will cause a `ReferenceError` at runtime because the
helper's code will reference a function that was never concatenated into the
output.

Example from `abort-current-inline-script.js` — both `getDescriptorAddon` and
its dependency `randomId` are listed explicitly:

```js
abortCurrentInlineScript.injections = [
    randomId,            // required by getDescriptorAddon and createOnErrorHandler
    setPropertyAccess,
    getPropertyInChain,
    toRegExp,
    createOnErrorHandler, // uses randomId internally
    hit,
    logMessage,
    isEmptyObject,
    getDescriptorAddon,   // uses randomId internally
];
```

When adding or modifying helpers in a scriptlet's `injections` list, always
verify that every helper-of-helper dependency is also present in the array.

### II. Code quality standards

General code style guidelines are available via link:
<https://github.com/AdguardTeam/CodeGuidelines/blob/master/JavaScript/Javascript.md>.

Project-specific rules:

1. You MUST NOT use array destructuring in `src/` files. Use indexed access
   instead (e.g., `const first = arr[0];` not `const [first] = arr;`).

   **Rationale**: Babel's `_slicedToArray` helper is unavailable in the bundled
   scriptlet runtime, causing `ReferenceError`.

2. TypeScript is preferred for new files. Existing `.js` files MAY remain as-is.

3. All scriptlet and redirect source files MUST include JSDoc with `@scriptlet`
   (or `@trustedScriptlet` / `@redirect`), `@description` and `@added` tags, in
   this order and without other tags. No other line of this comment may start
   with `@`, also inside a code block: e.g. an exception rule MUST be written
   inside a line, as `` `@@||example.org^` ``. The first line of the
   description of a redirect MUST be a short sentence which ends on that line,
   e.g. `Mocks the IMA SDK of Google.`

   **Rationale**: The `wiki:build-docs` script generates documentation from
   these tags, and its parser starts a new tag at each line which starts with
   `@`, which would cut the description there. The first line of the
   description of a redirect is its `comment` in `dist/redirects.yml`, see
   `getComment()` in `scripts/build-redirects.js`, so a sentence which goes on
   to the next line is cut there.

4. Imports MUST use `type` qualifier for type-only imports
   (`import { type Foo }`).

   **Rationale**: Enforced by `@typescript-eslint/consistent-type-imports`.

5. Max line length is 120 characters (code and markdown).

6. Indentation is 4 spaces (no tabs).

7. External and internal imports MUST be separated by an empty line.

8. TypeScript tuple type annotations with 3 or more elements MUST be formatted
   as multiline, with each element on its own line.

    **Good**:

    ```typescript
    args: [
        method: string,
        url: string,
        async?: boolean,
        user?: string,
        password?: string,
    ],
   ```

    **Bad**:

    ```typescript
    args: [ method: string, url: string, async?: boolean, user?: string, password?: string],
    ```

    **Rationale**: Improves readability and makes diffs cleaner when parameters
    are added or modified.

9. `package.json` MUST remain versionless in source control. Build code MUST use
   `getBuildVersion()`; workflows that package npm artifacts MUST stamp a
   version before packaging.

   **Rationale**: The Prepare release tag and `CHANGELOG.md` are the version
   sources of truth.

10. Scriptlets which re-apply themselves on DOM changes (e.g. via
    `observeDOMChanges`) MUST NOT write a value the target already has
    (compare before `setAttribute()` etc.) and MUST call `hit()` only if
    something has actually changed. Invalid arguments (e.g. selector) SHOULD
    be validated and logged once, before the observer is started; use the
    `isValidSelector()`, `isValidXpath()` and `isValidAttributeName()` helpers,
    and `getShadowSelectorError()` for selectors of `queryShadowSelector()`,
    i.e. with `>>>` combinator or `xpath(...)`, as they do not query or change
    the page DOM. Such arguments SHOULD be parsed once as well, and passed
    to helpers in the parsed form, e.g. selector parts split by `>>>` with
    `splitSelectors()` to `queryShadowSelector()`, instead of being parsed again
    on each DOM change. A failure to process an element SHOULD be logged once and not
    again until the processed value of the element changes.
    Such a failure SHOULD be detected from the processed value and remembered
    per element, not inferred from whether the write has changed the target.

    **Rationale**: `observeDOMChanges` only ignores the scriptlet's own
    mutations. A write of the same value still produces a mutation record
    which wakes up observers of other rules, so two such rules re-trigger
    each other infinitely, and a `hit()`, an argument error or an element
    failure logged on each callback floods the console on every unrelated
    DOM change. The target may already hold the result of the failed
    processing, e.g. in a copy of a processed element, so a failure logged
    only on change may be never logged for it.

11. To check whether an element is still matched by the scriptlet selector,
    e.g. after the scriptlet has changed it, use `element.matches()` with
    `:scope` replaced by `:root` (outside quoted strings), instead of querying
    the whole document again.

    **Rationale**: `:scope` refers to the root element in
    `document.querySelectorAll()`, but to the element itself in
    `element.matches()`, so e.g. `:scope a` never matches the link itself.

12. Use the URL parser for values explicitly selected from URL attributes,
    parameters or encoded destinations. Limit prose checks to visible link text.
    When coordinating DOM writes between rules, track actual writes instead of
    inferring their origin from similarities between values, and accept another
    rule's write only if it continues the write the rule has seen, i.e. compare
    write records by identity, not by the written value.
    Keep shared per-element records on the affected elements rather than in a
    `window` registry; use non-enumerable symbol properties, not HTML attributes.

    **Rationale**: Valid URLs can contain spaces, parentheses and other URLs.
    Page edits can resemble a rule's output, so guessing can reject valid values
    or prevent a rule from correcting a page edit. The written value alone cannot
    tell whether another rule continued this rule's write or changed a page edit.
    Element metadata avoids global storage and does not trigger DOM mutation
    observers.

13. Scriptlets which process matched elements on DOM changes MUST catch errors
    per element, log such an error once per element, and continue with other
    elements.

    **Rationale**: An error for one element, e.g. caused by the page, would
    otherwise stop processing of the other elements on each DOM change and be
    reported as uncaught on the page each time. `observeDOMChanges` only
    connects the observer again after its callback throws, so that the
    scriptlet does not stop working on the page.

14. Non-trivial parsing logic of a scriptlet which depends only on its arguments
    and has many edge cases, e.g. parsing of a URL parameter, SHOULD be a helper
    in `src/helpers/` covered by a Vitest spec in `tests/helpers/`, rather than
    a function inside the scriptlet. Constants of such a helper, e.g. regular
    expressions, MUST be defined inside the function, see
    [Helper injection mechanism](#helper-injection-mechanism).

    **Rationale**: Edge cases can be tested directly and quickly, without
    a browser page, and the helper can be reused by other scriptlets. Helpers are
    stringified one by one, so module-level constants are not in the built code.

15. Event listener hooks which spoof or proxy events, e.g. the `isTrusted`
    spoofing of `trusted-click-element`, MUST deliver every other event
    unchanged: only the events which the scriptlet dispatches itself, and the
    ones which the browser dispatches directly in response, e.g. the click
    which a label forwards to its control, are spoofed, unless the rule
    explicitly opts in to spoofing all events of the page, e.g. `isTrusted:all`.
    Trusted events MUST be delivered unchanged. All listeners of a spoofed
    event, including inline `on...` handlers, MUST receive the same proxy, so
    they MUST resolve the delivered event with one shared function, e.g.
    `getDeliveredEvent()` of `createSpoofedClicks()`. Listener wrappers shared
    across targets MUST remain stable when a listener is removed from one
    target; native registration handles deduplication, `once`, and
    `AbortSignal` cleanup, so wrapper lookups MUST convert `capture` the same
    way as `addEventListener` does, and a hook which reads the options MUST
    read them once and pass the values read to the native method. Hooks which
    withhold events on purpose, e.g. of `prevent-addEventListener` or
    `prevent-element-src-loading`, are not covered by this rule. How
    `trusted-click-element` recognizes the clicks which labels forward, e.g.
    through slots and closed shadow roots, is described in the JSDoc of
    `clickElement()` in `src/helpers/click-utils.ts` and of the functions
    inside it.

    **Rationale**: Popup guards compare event references, including
    `window.event`, so replacing page or browser events breaks them, see
    [#582](https://github.com/AdguardTeam/Scriptlets/issues/582), and so
    spoofing all events of the page is only an opt-in fallback. Removing
    a shared wrapper mapping breaks removal and deduplication on other
    targets. Options may be getters which return a different value on each
    read, so a wrapper looked up by one `capture` value and registered with
    another cannot be removed and is not deduplicated.

16. Scriptlets which intercept an arbitrary method and process its return
    value as JSON, e.g. `trusted-json-set`, MUST process the value which
    a returned promise is fulfilled with, not the promise itself. Detect it
    with `isNativePromise()` against the `Promise` saved when the scriptlet
    runs, return the promise chained with the saved native
    `Promise.prototype.then`, or the original promise if its value is only
    logged, and keep other results, including promises of polyfills and other
    thenables, synchronous. `stack` MUST be matched once, when the method is
    called, and the intercepted method MUST NOT be called again if it throws.
    The same applies to scriptlets which process a response after it is
    awaited, e.g. `json-prune-fetch-response` or the `Response.prototype.json`
    hook of `json-prune`: `stack` is matched in the wrapper before the
    response is awaited, calls which do not match it are passed through as
    is, and an empty `stack` is passed to the helpers which process the
    response, e.g. `jsonPruner()` or `jsonPath()`. In logging mode of
    `json-prune-fetch-response` and of the `Response.prototype.json` hook,
    i.e. without properties to remove, `stack` is not matched, as `jsonPruner()`
    logs the content regardless of it, e.g. for `JSON.parse()` of `json-prune`,
    and the stack trace read in the wrapper is passed to it to be logged.
    The `Response.prototype.json` hook chains a promise which is not an
    instance of the saved `Promise` with its own `then()`, as `json()` always
    returns a promise, but the saved `Promise` and its `then()` are not native
    ones if the page has replaced them before the scriptlet has run, e.g. by
    zone.js, and its `then()` may not support a native promise.
    `fetch()` is called once, outside of `try`, so its rejection is passed to
    the page as is, while an error of processing, logging or forging the
    response which it is fulfilled with, e.g. of serializing a too deeply
    nested value, is caught and logged, and the original response is returned.

    **Rationale**: Path setters create missing properties on the promise
    itself, see [#585](https://github.com/AdguardTeam/Scriptlets/issues/585).
    The caller is no longer in the stack when the promise is fulfilled, and
    the page may replace `Promise` or `then` of the promise. Native APIs and
    async functions return native promises even then, while calling `then` of
    any other object would turn its synchronous result into a promise for any
    page object with a `then()` method. Calling the method again repeats its
    side effects, e.g. consuming the body of a `Response`, or sending
    a failed POST request again. The request of a response which cannot be
    processed has succeeded, so the page should not get a rejection for it.

17. If a function which the page calls, e.g. a wrapper of the intercepted
    method or its Proxy trap, creates a stack trace for `matchStackTrace()`
    itself, the stack trace MUST be passed through `addStackTraceMessageLine()`
    before it is matched, and only if `stack` is set, e.g.
    `matchStackTrace(stack, addStackTraceMessageLine(String(new Error().stack || '')))`.
    If it is read for rules without `stack` as well, e.g. for logs, an error
    of creating or reading it MUST NOT stop such rules, i.e. both `new Error()`
    and reading its `stack` are in their own `try` at the call site, e.g.
    `try { stackTrace = String(new Error().stack || ''); ... } catch { ... }`,
    and rules with `stack` are not applied if it fails. Helpers which create
    the stack trace for `stack` themselves, e.g. `jsonPath()`, MUST do it the
    same way, and only if `stack` is set or it is logged.
    If it is read only for `stack` but after the intercepted method is called,
    e.g. in `trusted-replace-outbound-text`, it MUST be guarded the same way,
    and the result of the call returned as is if it fails.
    `matchStackTrace()` throws if `stack` is an invalid regular expression,
    so a scriptlet which matches it in a wrapper SHOULD check it once when it
    runs, with `isValidStackPattern()`, and not apply the rule then, which is
    logged once. Otherwise the wrapper MUST catch the error and pass the call
    through, as the helpers which match `stack` themselves do it, i.e.
    `jsonPruner()`, `jsonSetter()` and `jsonPath()`.
    A new function MUST NOT be added only to create the stack trace one call
    deeper instead, and neither a helper which only reads the stack trace of
    an error created by the caller, as creating it would not be guarded then.
    A scriptlet which suspends matching while it processes
    a call, e.g. by `isMatchingSuspended`, MUST resume it on every return path,
    e.g. by `try`/`finally`, including a stack trace which does not match and
    an error thrown by the intercepted method.

    **Rationale**: `matchStackTrace()` removes the first two lines of the stack
    trace as the scriptlet's own ones. In Firefox and Safari the stack trace
    has no error message line, so the frame of the page function which calls
    the wrapper would be removed there. Corelibs builds are minified with
    Terser, which may inline a function added only to create the stack trace,
    so its frame is not in the stack trace there. Stack traces which existing
    scriptlets create in a function called by the wrapper, e.g.
    `checkArgument()` of `trusted-replace-argument` or the getter handler of
    `set-constant`, keep the frame of the caller while that function is not
    inlined. The page may make the stack trace a non-string value, or make
    reading it throw, e.g. by `Error.prepareStackTrace` in Chrome or a getter
    of `Error.prototype.stack` in Firefox, which should not affect rules without
    `stack`. The page may also replace `Error` with a constructor which throws.
    Such an error would replace the result of a call which has already
    succeeded otherwise.
    A call from another function, or an error of the intercepted method, would
    disable the rule for the next calls otherwise, e.g. in
    `trusted-replace-outbound-text`. The helpers which match `stack` catch the
    error of an invalid one, so the content is left unmodified, and a wrapper
    should not throw it to the page instead. An invalid `stack` checked on each
    call would be matched and logged on each call, e.g. of `JSON.parse()`.

18. Scriptlets which intercept a method by its path, e.g. `localStorage.setItem`,
    MUST replace it in the object returned by `getMethodOwner()` for the base
    object and the name of the method, and process only the calls whose `this`
    is the base object if that object is not the base one, e.g.
    `if (methodOwner !== base && thisArg !== base)` in the wrapper. Such calls
    MUST be passed through before any processing, e.g. outside of a `try`
    whose `catch` calls the method again. The intercepted method itself MUST be
    called once, outside of such `try`, so its error is passed to the page as
    is and its side effects are not repeated.

    **Rationale**: Assigning a property of a storage, i.e. `localStorage` or
    `sessionStorage`, stores an item in Firefox, even if it is a method, e.g.
    `localStorage.setItem = proxy` stores the item `setItem`. So the method is
    not replaced, and the storage of the page is changed. `getMethodOwner()`
    returns `Storage.prototype` for a storage, in which the method is replaced
    for all storages, unless the storage has an own method, e.g. a wrapper
    which the page has assigned in Chrome, as it hides the method of
    `Storage.prototype`. Calls on another storage must behave as if they were
    not intercepted. Defining a getter or setter of a storage property throws
    in all browsers, so `set-constant` and `trusted-set-constant` do not support
    storage properties.

19. Scriptlets which send a forged `XMLHttpRequest` instead of the request of
    the page, to modify its response, SHOULD use `interceptXhrResponses()`, and
    otherwise MUST follow it. `trusted-replace-xhr-response`, `xml-prune` and
    `m3u-prune` do not follow it yet, and SHOULD be moved to the helper when
    they are changed. The state of a request, i.e. whether it is matched, its
    headers and its forged request, is reset when its object is opened again,
    and the forged request of the previous one is aborted, so its events are
    not dispatched, also when the page calls `abort()`, which dispatches the
    events of an aborted request instead.
    Once the events of a response are dispatched, `load` and `loadend` follow
    `readystatechange` even if its listener opens the object again or aborts it,
    as in the specification and in Firefox, although Chromium-based browsers do
    not dispatch them then, as a page which waits for them would never finish.
    Events of a synchronous request are dispatched before `send()` returns, as
    by a native one, while the ones of an asynchronous request are deferred.
    An error of modifying or defining the response is caught, and the events
    are dispatched anyway, with the original text of the response if it cannot
    be modified, so the request of the page is always completed.
    Headers are collected by one hook of `XMLHttpRequest.prototype.setRequestHeader`,
    and by a wrapper of another method of a matched object, e.g. its own one,
    or the hook of another rule, which the rules do not recognize, as the
    method of each object is wrapped only once by each rule, so the wrappers
    of multiple rules do not wrap each other again, and only the outermost
    wrapper of each rule collects a header. The headers of the forged response
    are returned by the hooks of `getResponseHeader()` and
    `getAllResponseHeaders()` of the prototype, which replace only the result
    of the object without headers, as it is not sent, but other methods of an
    object are not wrapped for them, so a value which a method of the page
    changes or hides on purpose is kept. The forged request is created by the
    native constructor saved when the scriptlet runs, opened with the arguments
    of `open()` of the page, and sent once, not in a `try` whose `catch` sends
    it again. If it fails, e.g. a synchronous request with a network error,
    its error is thrown to the page, and the object is done with the network
    error, as a native one, while it would be still opened otherwise.

    **Rationale**: The page may reuse the object for the next request, or abort
    it, e.g. on each input of a search, and `open()` and `abort()` of the object
    of the page change nothing, as it is never sent. A response of the previous
    request would be delivered as the response of the next one otherwise, and
    a wrapper created for each request of an object wraps the previous one
    again, so each header is sent once more with each next request. The page
    may wrap the method of an object, and call the native method saved before
    the scriptlet has run, so the hook of the prototype alone would miss such
    headers, e.g. of authentication. The object of the page has no response
    headers otherwise, while the page may check them, e.g. `Content-Type`, see
    [#419](https://github.com/AdguardTeam/Scriptlets/issues/419). `async` is
    `true` if it is omitted, but `false` if it is `undefined`. A failed
    synchronous request throws a network error, and sending it again repeats
    its side effects.

20. Errors thrown by functions of the page, e.g. by the intercepted method,
    a getter of its argument or `toJSON()` of a value, MUST be logged with
    `getThrownValueMessage()`, neither with `getErrorMessage()` nor by reading
    their `message` directly.

    **Rationale**: `getErrorMessage()` converts a value without a message by
    `JSON.stringify()`, which calls `toJSON()` of the page, even if the message
    is not logged, and it may be the method intercepted by the scriptlet itself,
    e.g. `JSON.stringify` of `call-nothrow`, which would then be called again,
    with the same error, until the call stack is exceeded. It also creates
    an error by `Error`, which the page may replace with a constructor which
    throws. The page may throw any value, e.g. `null` or `undefined`, so reading
    its `message` throws another error, which replaces the logged one.

21. A Proxy which replaces a function of the page, e.g. a method intercepted
    by a scriptlet, SHOULD use `getFunctionProxyProperty()` as its `get` trap,
    instead of a copy of it, so its `toString()` returns the same string as the
    function.

    **Rationale**: `toString()` of a Proxy of a function returns the string of
    a native function without its name, e.g. `function () { [native code] }`,
    instead of e.g. `function open() { [native code] }`, or the source of
    a function of the page, which the page may check. The trap returns
    a non-configurable own `toString` of the function as it is, as a Proxy
    throws when it is read otherwise, e.g. if the page has defined it as not
    writable on its own function.

22. JSON content which a scriptlet only logs, e.g. in logging mode or with
    `verbose`, SHOULD be logged with `logJsonContent()`, which logs it only as
    an object if it cannot be serialized, instead of serializing it at the call
    site, e.g. with the `label` `Original content` or `Modified content`.
    An error of serializing content for a log MUST NOT be thrown to the page,
    nor stop the intercepted call, the modification of the content, or the
    delivery of the response.

    **Rationale**: Logged content may be circular, e.g. a result of `eval()`
    of `evaldata-prune` or an argument of `trusted-prune-inbound-object`, or
    too deeply nested, which `JSON.stringify()` with indentation cannot
    serialize, even though `JSON.parse()` has parsed it. Logging should not
    change the behavior of the page.

23. Redirect resources and scriptlets which call callbacks of the page, e.g.
    ones registered with a mocked API or queued in a command queue of the mocked
    library, SHOULD call them with the `runProtected()` helper, instead of a
    local copy of it or a `try`/`catch` at each call site, and list it in
    `injections`. If the library calls a callback by its `apply()` with a
    receiver, e.g. the receiver of a `[receiver, callback]` pair or the optional
    context of a listener of `optIn.on()` of the Visitor API, the receiver is
    passed as the third argument, which is passed to the callback as it is, also
    `undefined`, e.g. a context which the page has not given. If the library
    calls a callback directly, not by its `apply()`, e.g. `handler(event)` or
    `code.finish()`, the resource SHOULD call it in the same way in an arrow
    function passed to the helper, e.g. `runProtected(() => code.finish(), [])`,
    or MAY call it so in a `try` at the call site, with a comment, e.g. the
    commands of `jad` and `prebid`. When the helper is used for a callback which
    the library calls by its `call()` with a receiver, e.g. the handlers of
    `event_emitter.on()` of `optimizely`, the call is kept in the arrow
    function, without the third argument, as the helper calls the callback by
    its `apply()`. A callback whose return value is needed, e.g. `register()` in
    `adobe-target`, MAY be called in a `try` at the call site, with a comment,
    as the helper returns nothing.

    **Rationale**: The helper calls the callback as the mocked libraries do,
    by default without a receiver, i.e. with `null`, as `apply(null, args)` of
    e.g. the Visitor API, which gives it `this === null` in strict code, so `this`
    is not an internal array or object of the resource, and catches its errors,
    so that one failing callback does not stop the resource or the other
    callbacks. An omitted receiver is told from a given `undefined` by the
    number of arguments, as a default parameter would replace `undefined` with
    `null`. It calls the callback by its own `apply()`, as e.g. the Visitor API,
    AppMeasurement and the SDK of Sensors Analytics do, so an `apply` which the
    page has set on the callback is used, and the callback is not called if it
    is not a function, while a library which calls the callback directly does
    neither, and a spread call would need a Babel helper which is not in the
    built resource. It returns nothing, also if the callback returns a value, so
    that a mocked method which returns its result, e.g.
    `getUser: (callback) => runProtected(callback, [null])`, returns nothing, as
    the library, and not the value of the callback of the page.

24. Redirect resources and scriptlets which send a request instead of the mocked library, to keep
    a function of the page, e.g. the site search and the widgets of `cxense`, MUST send it with
    `fetch()`, `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`, to a fixed host and path,
    with nothing which identifies the visitor or the page unless the page itself has put it in the
    request, and MUST use only data of the response: no code or markup of it is run or inserted,
    e.g. no JSONP script, no template, no `innerHTML`. Text is set with `textContent`, and URLs of
    the response are parsed and limited, e.g. to the site of the page, in a helper covered by a
    Vitest spec, see rule 14. A host is of the site of the page only if it is the host of the page,
    without `www.`, or its subdomain: the registrable domain MUST NOT be guessed, e.g. from the
    number or the length of labels. Resources named by the response, e.g. images, MUST be requested
    the same way, with `redirect: 'error'`, and shown from the fetched data, e.g. a blob, not by an
    element which requests the URL itself, e.g. `img`.
    A request which the page has not made itself, e.g. of a widget, MUST have a fixed URL format
    which is documented in the JSDoc with an exception rule for it, limited to its request type
    if the library sends another one, e.g. `$xmlhttprequest` instead of a script, and it MUST be
    sent once: a failed or empty response is not requested again, and nothing is changed for it.

    **Rationale**: The mocked library is blocked because it tracks the visitor, so its mock must
    not send an id, cookies or the URL of the page, and must not run code which the blocked service
    sends. Without the referrer policy, `fetch()` may send the URL of the page or its origin in the
    `Referer` header. A documented request lets filter lists allow the request of the mock while
    the requests of the real library stay blocked. Without a list of public suffixes, a guess takes
    unrelated sites of one suffix for the same site, e.g. `a.github.io` and `b.github.io`.
    An `img` element follows a redirect of an allowed URL to any host, and sends the cookies
    of that host.

25. Redirect resources and scriptlets which mock a library SHOULD compute the results of its
    utilities only if pages are seen using them, or the documentation of the library shows pages
    how to use them, e.g. the `page` of `cX.parseHashArgs()` of `cxense` to navigate, or if a result computed
    otherwise would be wrong for the page, e.g. `cX.trim()` or `cX.createDelegate()`, and return empty
    results of the right type otherwise, e.g. `{}`, `[]` or `''`, so that code of the page which uses
    a result does not throw.

    **Rationale**: Each mocked utility is code which is injected into the pages and has to be
    maintained and tested, while a page whose library is blocked rarely needs its exact results.

26. Redirect resources and scriptlets which may both run on a page, e.g. the scriptlet and the redirect
    resource of one library, SHOULD find an earlier run by a presence check, e.g. the object of the mock,
    or a non-enumerable record of it on a command queue which it has taken, as in `piano-analytics`,
    and reuse it, instead of running the queue again or keeping track of which commands have been run.

    **Rationale**: Replaying a queue once per command needs much more code, which is injected into
    the pages, while both run only if both rules apply. In `piano-analytics`, which sends nothing,
    a command which a later run misses, e.g. one which the page adds without the `push()` of the mock,
    loses only its own effects, e.g. a callback of `getVisitorId`, which is accepted there; a mock whose
    commands do more, e.g. send a request as `cxense` does, has to weigh what a missed command loses.

27. Values which the non-trusted cookie and storage scriptlets, i.e. `set-cookie`,
    `set-cookie-reload`, `set-local-storage-item` and `set-session-storage-item`,
    accept MUST be defined only in `getLimitedValue()` in
    `src/helpers/limited-value-utils.ts`. A new value is added there once, for
    both targets unless it can be written only to storage, with a case in
    `tests/helpers/limited-value-utils.spec.ts`, and documented in the JSDoc of
    `set-cookie`, or in the JSDoc of both storage scriptlets if it is
    storage-only. The other scriptlets link to `set-cookie` instead of
    repeating the list. The keyword lists in `getLimitedValue()` are kept
    sorted alphabetically.

    **Rationale**: Separate lists of cookie and storage values diverged, so
    values such as `necessary` were accepted for cookies but rejected for
    storage, see [#572](https://github.com/AdguardTeam/Scriptlets/issues/572).
    Sorted lists make it easy to find a value and not to add it twice.

### III. Testing discipline

- **QUnit tests** (`tests/scriptlets/`, `tests/redirects/`,
  `tests/helpers/`): test files are named `<name>.test.js`. QUnit tests run in
  a real browser environment via Puppeteer. Use these for scriptlet and redirect
  behavior testing.

- **Vitest tests** (`tests/api/`, `tests/helpers/`, `tests/scriptlets/`,
  `tests/scripts/`, root `*.spec.js`/`*.spec.ts`): test files are named
  `*.spec.js` or `*.spec.ts`. Use these for API-level, converter, validator and
  helper testing, for workflow helper scripts, for the BrowserStack runner
  in `tools/browserstack/`, for CI workflow and Dockerfile infrastructure
  checks (e.g. `tests/scripts/ci-infrastructure.spec.ts`), and for scriptlet
  behavior which needs no real browser, e.g. by calling the scriptlet function
  directly. Environment is jsdom.

- Tests of clicks which a label forwards to its control MUST make the label
  forward them as untrusted, e.g. with `forwardUntrustedLabelClicks()` in
  `tests/scriptlets/trusted-click-element.test.js`. Some browsers forward
  them as untrusted, e.g. Firefox, but others as trusted, e.g. the Chrome
  version which Puppeteer runs the tests in, where the spoofing of forwarded
  clicks would not be tested otherwise.

- Tests which install the click hook of `trusted-click-element` again, e.g.
  after deleting it between tests, MUST call `allowSpoofedClicksReset()` from
  `tests/helpers.js`, as the property which stores the shared spoofed clicks
  is not configurable outside of tests, so the page cannot replace it. It is
  tested without the wrapper in `tests/helpers/spoofed-clicks-property.spec.ts`.

- Tests MUST NOT leave observers, timers or listeners of `window` and
  `document` running after they end, as all tests of a suite run in one page,
  and the tests dispatch events such as `load` or `DOMContentLoaded` themselves.
  Tests of resources which keep watching the page without an API to stop it, as
  the mocked library does, e.g. the dynamic watchers of `kameleoon`,
  `observeSelector()` of `optimizely` or the startup events of `adobe-target`,
  SHOULD call `trackPageWatchers()` from `tests/helpers.js` in `beforeEach` and
  the function which it returns in `afterEach`.

- Tests which check that a redirect resource or a scriptlet which mocks
  a tracking library does not track the visitor, i.e. sends no requests and
  sets no cookies or storage items, SHOULD use `recordPageEffects()` from
  `tests/helpers.js` instead of replacing the native functions themselves, and
  assert that `getRecords()` of the recorder returns only what is expected,
  e.g. an empty array, and call its `stop()` in `finally`.

- Tests which run a resource as at document start, i.e. with
  `document.readyState` of `loading`, SHOULD set it with `stubReadyState()`
  from `tests/helpers.js` and call the function which it returns in `finally`,
  e.g. right after the resource has run, instead of defining and deleting the
  property themselves.

- Behavior which depends on the order of calls of the page, e.g. the opt-in
  service of `adobe-tags`, whose storage the page may enable before or after
  its other calls, SHOULD be defined by one rule and tested by enumerating
  the sequences of calls against a reference, e.g. the same resource called
  in the order of the library, rather than by a test for each order which
  has been reported, see "A configuration passed later…" in
  `tests/redirects/adobe-tags.test.js`.

- Every new scriptlet or redirect MUST have a corresponding `.test.js` file
  in the appropriate `tests/` subdirectory.

- Test file naming convention: `.test.js` for QUnit, `.spec.js`/`.spec.ts`
  for Vitest. This separation ensures QUnit tests are not picked up by Vitest
  and vice versa.

- `tests/` is a pnpm workspace package (`@adguard/scriptlets-tests`) that owns
  the QUnit/Puppeteer runtime dependencies (`qunit`, `sinon`, `js-reporters`,
  `node-qunit-puppeteer`, `puppeteer`); browser-asset copy paths in
  `scripts/build-tests.js` therefore point at `tests/node_modules/…`. CI's
  non-browser Docker stages install only the root package
  (`pnpm install --filter @adguard/scriptlets`). The `deps-browserstack` stage
  is the documented exception: it copies only the workspace manifests and runs
  a full-workspace `pnpm install` with `PUPPETEER_SKIP_DOWNLOAD=true`, because
  `pnpm test:qunit:build` needs the `tests/` workspace assets while the
  BrowserStack runner launches no local Chromium. `browserstack-base` starts
  from `deps-browserstack`, installs `procps`, copies the source, and builds
  the QUnit bundles; it does not start from `source` (not `test-vitest`), does
  not run Vitest and does not inherit `/out/vitest.txt`. `sinon` is pinned to
  `15.2.0` because Sinon 19 contains optional chaining, which the old
  BrowserStack targets cannot parse; QUnit is already green with this pin.

- The QUnit test runner (`tests/index.js`) MUST launch Chrome with
  `--disable-dev-shm-usage` and MUST restart the browser periodically
  (`BROWSER_RESTART_INTERVAL`). Chrome's `/dev/shm` is tiny inside the CI
  Docker container (exhausting it makes page creation extremely slow), and a
  single long-lived browser accumulates V8 heap until the QUnit timeout fires
  before the test page finishes loading. If you change the runner, keep both
  mitigations in place.

- The test server (`tests/server.js`) MUST NOT assume its fixed port (54136)
  is free. `start()` falls back to an ephemeral port on `EADDRINUSE`, because
  the shared CI BuildKit builder can hold that port via a concurrent or
  leftover process — without the fallback the entire QUnit stage crashes with
  an unhandled `'error'` event. Callers MUST use the port `start()` resolves
  with (not the module-level `port` constant) when building test page URLs.

### IV. Other

- The `wiki/` directory contains auto-generated Markdown files. Do NOT edit
  them manually — they are regenerated by `pnpm wiki`.

- `scripts/compatibility-table.json` is the source of truth for cross-blocker
  compatibility data. Update it when adding new scriptlets or redirects
  (except trusted scriptlets).
