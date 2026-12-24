# Multi-stage Dockerfile for scriptlets CI optimization
# Dependencies are cached until package.json / pnpm-lock.yaml /
# pnpm-workspace.yaml / tests/package.json change
# Each stage can be built independently via --target

FROM adguard/node-ssh:22.23--1 AS base
SHELL ["/bin/bash", "-lc"]

WORKDIR /scriptlets

ENV PNPM_STORE=/pnpm-store

# Cap the V8 old-space heap. Builds run on a shared remote BuildKit instance
# (the CI workflow runs lint/vitest/qunit/smoke/build as strictly sequential
# steps within a single job to avoid crashing the shared builder), and Node's
# default multi-GB heap lets eslint/Rollup grow far beyond what they need.
# 1536 MB is most of the 1800m buildx memory cap, leaving headroom for non-heap
# RSS while still forcing earlier GC than the unlimited default.
ENV NODE_OPTIONS="--max-old-space-size=1536"

# Configure pnpm store globally so it doesn't need to be set in each stage
RUN pnpm config set store-dir /pnpm-store

# ============================================================================
# Stage: base-puppeteer
# Heavy base with bundled Chromium — used only for QUnit tests
# ============================================================================
FROM adguard/puppeteer-runner:22.23.5--24.35.0--1 AS base-puppeteer
SHELL ["/bin/bash", "-lc"]

WORKDIR /scriptlets

ENV PNPM_STORE=/pnpm-store
# Smaller than above so Chromium has more physical RAM available (its RSS
# can be significant when running many parallel browser tests)
# with 1800m buildx memory cap.
ENV NODE_OPTIONS="--max-old-space-size=1024"
# Point puppeteer to the cache directory where Chrome is pre-installed in the Docker image
ENV PUPPETEER_CACHE_DIR=/home/pptruser/.cache/puppeteer

# Configure pnpm store globally so it doesn't need to be set in each stage
RUN pnpm config set store-dir /pnpm-store

# ============================================================================
# Stage: deps
# Cached until package.json / pnpm-lock.yaml / pnpm-workspace.yaml /
# tests/package.json change
# ============================================================================
FROM base AS deps

# jq is used by the Vitest tests of the CI report filter files.
RUN apt-get update && \
    apt-get install -y --no-install-recommends jq && \
    rm -rf /var/lib/apt/lists/*

# pnpm needs every workspace manifest present to validate the frozen lockfile
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY tests/package.json ./tests/

# QUnit/Puppeteer runtime deps live in the tests workspace package and are
# not needed by the lint/vitest/smoke/build/wiki stages, so install only the
# root package. No PUPPETEER_SKIP_DOWNLOAD is needed anymore — puppeteer is
# not installed in this stage at all.
RUN --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm \
    pnpm install \
        --frozen-lockfile \
        --prefer-offline \
        --filter @adguard/scriptlets

# ============================================================================
# Stage: deps-puppeteer
# Dependencies installed on the puppeteer base (Chromium download not skipped).
# Full workspace install: the QUnit stage needs the root build chain AND the
# tests workspace package (puppeteer, qunit, sinon, js-reporters).
# ============================================================================
FROM base-puppeteer AS deps-puppeteer

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY tests/package.json ./tests/

RUN --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm-puppeteer \
    pnpm install \
        --frozen-lockfile \
        --prefer-offline

# ============================================================================
# Stage: deps-browserstack
# Full workspace dependencies for BrowserStack builds on the base image.
# Copies only the workspace manifests so source changes reuse the install
# layer, as the deps and deps-puppeteer stages do.
# ============================================================================
FROM base AS deps-browserstack

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY tests/package.json ./tests/

# Puppeteer 24 reads PUPPETEER_SKIP_DOWNLOAD (the legacy
# PUPPETEER_SKIP_CHROMIUM_DOWNLOAD is ignored), so Chrome is not downloaded.
RUN --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm-puppeteer \
    PUPPETEER_SKIP_DOWNLOAD=true \
    pnpm install \
        --frozen-lockfile \
        --prefer-offline

# ============================================================================
# Stage: source
# Cached until source code changes
# Has source + node_modules
# ============================================================================
FROM deps AS source

COPY . /scriptlets

# ============================================================================
# Stage: source-puppeteer
# Source + deps on the puppeteer base — parent of browser-based test stages
# ============================================================================
FROM deps-puppeteer AS source-puppeteer

COPY . /scriptlets

# ============================================================================
# Stage: dist
# Builds the library dist/ once; shared by the build and test-smoke stages
# so the library is not built multiple times per CI run (QUnit keeps its own
# build on the puppeteer base).
# ============================================================================
FROM source AS dist

RUN --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm \
    pnpm build

# ============================================================================
# Stage: build
# Packs the pre-built dist/ into a tarball.
# ============================================================================
FROM dist AS build

RUN --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm \
    pnpm tgz && \
    mkdir -p /out && \
    mv scriptlets.tgz /out/

# build-output exports scriptlets.tgz at the root, so
# `docker build --target build-output --output ./artifacts` yields
# `artifacts/scriptlets.tgz` (no artifacts/artifacts/ double-nesting).
FROM scratch AS build-output
COPY --from=build /out/ /

# ============================================================================
# Stage: wiki
# Builds documentation (wiki)
# ============================================================================
FROM source AS wiki

RUN --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm \
    pnpm wiki && \
    mkdir -p /out && \
    cp -r wiki /out/wiki

FROM scratch AS wiki-output
COPY --from=wiki /out/ /

# ============================================================================
# Stage: lint
# Runs all linting
# ============================================================================
FROM source AS lint

RUN --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm \
    pnpm lint && \
    mkdir -p /out && \
    touch /out/lint.txt

FROM scratch AS lint-output
COPY --from=lint /out/ /

# ============================================================================
# Stage: test-qunit
# Runs QUnit tests
# ============================================================================
FROM source-puppeteer AS test-qunit

# Build dist + test bundles in a separate RUN (separate Node process) so the
# build's memory is released before Chrome is launched, reducing peak RSS
# under the CI builder's memory cap.
RUN --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm-puppeteer \
    pnpm test:qunit:build

# Run only the browser tests in a fresh process. The runner closes each test
# page itself (see tests/index.js), so Chrome RSS stays bounded.
RUN --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm-puppeteer \
    mkdir -p /out && \
    touch /out/qunit.txt && \
    pnpm test:qunit:run

FROM scratch AS test-qunit-output
COPY --from=test-qunit /out/ /

# ============================================================================
# Stage: test-vitest
# Runs Vitest tests
# ============================================================================
FROM source AS test-vitest

RUN --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm \
    mkdir -p /out && \
    touch /out/vitest.txt && \
    pnpm test:vitest

FROM scratch AS test-vitest-output
COPY --from=test-vitest /out/ /

# ============================================================================
# Stage: browserstack-base
# Prepares the minimal BrowserStack smoke runner without a local Chromium.
# Starts from `deps-browserstack` (not `test-vitest`) so Vitest does not run,
# no `/out/vitest.txt` is inherited, and source changes reuse the
# full-workspace install layer. `pnpm test:qunit:build` needs the tests
# workspace assets, so the deps stage installs the full workspace with
# Chromium download skipped.
# ============================================================================
FROM deps-browserstack AS browserstack-base

RUN apt-get update && \
    apt-get install -y --no-install-recommends procps && \
    rm -rf /var/lib/apt/lists/*

COPY . /scriptlets

RUN --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm-puppeteer \
    pnpm test:qunit:build

# ============================================================================
# Stage: browserstack-smoke
# Runs the BrowserStack smoke check against the browser matrix.
# `--allow-failures` keeps RUN successful after writing a failed report so the
# scratch stage exports it; the workflow verifies the JSON and fails the job.
# ============================================================================
FROM browserstack-base AS browserstack-smoke

RUN --mount=type=secret,id=BROWSERSTACK_USER \
    --mount=type=secret,id=BROWSERSTACK_KEY \
    --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm-puppeteer \
    mkdir -p /out && \
    BROWSERSTACK_USER="$(cat /run/secrets/BROWSERSTACK_USER)" \
    BROWSERSTACK_KEY="$(cat /run/secrets/BROWSERSTACK_KEY)" \
    pnpm exec tsx tools/browserstack/index.ts \
        --smoke \
        --allow-failures \
        --concurrency 1 \
        --output-dir /out

FROM scratch AS browserstack-smoke-output
COPY --from=browserstack-smoke /out/ /

# ============================================================================
# Stage: browserstack
# Runs the full BrowserStack page set (manual diagnostics until nightly full
# is enabled). `--allow-failures` lets the scratch stage export the failed
# report; the workflow verifies the JSON and fails the job.
# ============================================================================
FROM browserstack-base AS browserstack

ARG BROWSERSTACK_WATCHDOG_MINUTES

RUN --mount=type=secret,id=BROWSERSTACK_USER \
    --mount=type=secret,id=BROWSERSTACK_KEY \
    --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm-puppeteer \
    test -n "$BROWSERSTACK_WATCHDOG_MINUTES" && \
    mkdir -p /out && \
    BROWSERSTACK_USER="$(cat /run/secrets/BROWSERSTACK_USER)" \
    BROWSERSTACK_KEY="$(cat /run/secrets/BROWSERSTACK_KEY)" \
    pnpm exec tsx tools/browserstack/index.ts \
        --full-only \
        --allow-failures \
        --concurrency 1 \
        --watchdog-minutes "$BROWSERSTACK_WATCHDOG_MINUTES" \
        --output-dir /out

FROM scratch AS browserstack-output
COPY --from=browserstack /out/ /

# ============================================================================
# Stage: test-smoke
# Runs smoke tests against the pre-built tarball from the build stage, avoiding
# a redundant `pnpm build` inside test.sh.
# ============================================================================
FROM source AS test-smoke

COPY --from=build /out/scriptlets.tgz /tmp/scriptlets.tgz

# Smoke tests run in Node (jsdom-level); Chromium is never launched.
# SMOKE_TGZ_PATH tells test.sh to use the pre-built tarball instead of
# stamping + building + packing locally, so no dependency install runs here.
RUN --mount=type=cache,target=/pnpm-store,id=scriptlets-pnpm \
    mkdir -p /out && \
    touch /out/smoke.txt && \
    SMOKE_TGZ_PATH=/tmp/scriptlets.tgz pnpm test:smoke

FROM scratch AS test-smoke-output
COPY --from=test-smoke /out/ /

# ============================================================================
# Stage: test-output
# Aggregate of all granular verification stages. Consumed by the shared
# publish-release.yml (`--target test-output`). Composing from the granular
# outputs (the same stages ci.yml builds individually) gives the check set a
# single definition and avoids re-executing lint + tests from scratch.
# Must be defined AFTER all stages it copies from (lint, test-vitest,
# test-qunit, test-smoke): the remote BuildKit instance does not support
# forward stage references.
# ============================================================================
FROM scratch AS test-output
COPY --from=lint /out/ /
COPY --from=test-vitest /out/ /
COPY --from=test-qunit /out/ /
COPY --from=test-smoke /out/ /
