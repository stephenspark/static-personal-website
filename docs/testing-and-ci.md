# Testing, Audits & CI Reference

Detailed reference for Vitest, Playwright/Axe/Argos, Lighthouse CI, and GitHub Actions workflows. Read this document when modifying test suites, performance budgets, or `.github/workflows/*`.

## Unit, Coverage & Build/CSP Tests (Vitest)

- Configured in `vitest.config.ts` (`tests/**/*.test.ts`) with `@vitest/coverage-v8` reporting over pure `src/lib/` and `src/tools/` logic modules (excluding DOM-only controllers/workers and `theme-init.ts`/`glass-fixture.ts`).
- **Site module tests**: `tests/glass.test.ts`, `tests/json.test.ts`, `tests/vercel-config.test.ts`, `tests/weather.test.ts`.
- **Agent tooling tests**: `tests/ts-lsp-server.test.ts` (unit tests for workspace containment and symbol/position resolution, plus stdio MCP integration tests against `tsrs --lsp -stdio`).
- **Tool unit tests (`tests/tools/*.test.ts`)**: `base64`, `storage`, `workspace`, `bill-splitter`, `image-compressor` (including PKZIP/CRC-32), `jwt-decoder` (including signing & JWKS), `diff-checker` (including 40,009-line adversarial gap & 100k-line benchmarks), `url-decoder`, and `openapi-viewer` (including RFC 6901 `$ref` cycles, prototype-key safety, validation, and `curl` shell escaping).
- **End-to-end build & CSP check (`tests/build.test.ts`)**: Spawns `pnpm run build` with `NODE_ENV=production` (120s build timeout / 125s test timeout), verifies exit code `0`, cryptographically checks that every inline `<script>` and `<style>` across all generated static routes matches a SHA-256 hash in `.vercel/output/config.json`, and verifies `@layer base` precedes `@layer utilities`.

## E2E, Accessibility & Visual Regression (Playwright + Axe + Argos)

- Configured in `playwright.config.ts` and `e2e/`:
  - `e2e/server.mjs` serves `.vercel/output/static` with the real per-route CSP headers from `.vercel/output/config.json` (plus Argos's CSP script/style hashes) and baseline headers from `vercel.json`.
  - `/photos` builds deterministically via `GLASS_FIXTURE=1` (`src/lib/glass-fixture.ts` + 9 local WebP fixtures in `src/fixtures/glass-photos/`).
  - `e2e/fixtures.ts` mocks Open-Meteo weather, freezes time, stubs `/_vercel/*` scripts, asserts zero console/page/CSP errors and zero `@axe-core/playwright` violations, and provides deterministic `waitForPageReady` + Chromium-only `captureVisual`.
- **Browser matrix**:
  - `e2e/visual-and-a11y.spec.ts` covers dark/silk/high-contrast routes across Chromium `desktop` (`1440×900`) and `mobile` (`390×844`) viewports, including mobile overflow and single-line back-link assertions.
  - `e2e/interactions.spec.ts` runs across Chromium, Firefox, and WebKit in CI (`CI=true`) or locally with `E2E_ALL_BROWSERS=1`. Local runs default to Chromium headless shell only (`desktop` + `mobile`) to avoid Windows Firefox/WebKit taskbar spam. Argos screenshots are skipped on non-Chromium browsers so cross-browser runs consume zero Argos quota.
  - Argos visual snapshots upload in CI via `secrets.ARGOS_CI_TOKEN` → `ARGOS_TOKEN`.

## Lighthouse CI

- `.lighthouserc.cjs` runs `@lhci/cli` (3 passes per route locally and on `main`, 2 passes on PRs in CI across `/`, `/photos`, `/tools`, and all `/tools/*` routes).
- Serves `.vercel/output/static` via `e2e/server.mjs --port 4323` (real CSP/cache headers, gzip compression, stubbed `/_vercel/*` scripts) using Playwright's Chromium when available, enforcing category and Core Web Vitals budgets.

## GitHub Actions Workflows

- **`.github/workflows/ci.yml`** (pushes & PRs to `main`):
  - `test-and-build` (read-only): `pnpm audit --audit-level=high`, `pnpm lint`, `pnpm format:check`, `pnpm knip`, `pnpm run test:coverage` (uploading coverage artifacts on PRs).
  - `report-coverage` (`pull-requests: write`): posts coverage summary via `davelosert/vitest-coverage-report-action@v2`.
  - `build-e2e`: caches `node_modules/.astro`, runs `pnpm run build:e2e`, uploads `.vercel/output/` as `e2e-build`.
  - Fans out in parallel to `playwright-e2e` (Playwright-version-keyed Chromium/Firefox/WebKit cache, `workers: 4`, `pnpm run test:e2e:only` without Argos uploads) and `lighthouse-ci` (Playwright-version-keyed Chromium-only cache, `pnpm run lighthouse:only`).
  - Gated by required aggregator job `e2e` (`E2E, Accessibility, Visual & Lighthouse`).
- **`.github/workflows/argos.yml`**: Chromium-only Argos visual uploads (`--project=desktop --project=mobile`, `secrets.ARGOS_CI_TOKEN` → `ARGOS_TOKEN`) on pushes to `main`, manual `workflow_dispatch`, and on-demand in PRs when the one-shot `run-argos` label is applied; dependent `remove-argos-label` job (`pull-requests: write`, no checkout) auto-removes the label after completion so high-commit PRs do not burn quota.
- **`.github/workflows/bundle-size.yml`**: Read-only `bundle-size` job on PRs to `main` builds head and base via `build:e2e`, measures gzipped sizes for `.vercel/output/static/_astro/**/*.{js,css}`, and feeds a dependent `comment-bundle-size` job (`pull-requests: write`) to update the PR comment.
- **`.github/workflows/lean.yml`**: Required-check-safe `Verify Lean 4 Proofs` job on every push/PR to `main`; fast-passes in seconds when no Lean-coupled files (`proofs/**`, `.github/workflows/lean.yml`, `src/tools/bill-splitter/engine.ts`) changed, otherwise runs `leanprover/lean-action` + the zero-`sorryAx` `CheckAxioms.lean` audit.
- **`.github/workflows/codeql.yml`**: Runs GitHub CodeQL (`javascript-typescript`, `build-mode: none`) on pushes/PRs to `main` and weekly on schedule.
- **`.github/workflows/audit.yml`**: Runs `pnpm audit --audit-level=high` weekly (Mondays `09:00 UTC`) and on manual `workflow_dispatch`.
- **`.github/dependabot.yml`**: Weekly grouped update PRs for `npm` (excluding pinned `patchedDependencies`) and `github-actions` (all workflow actions are pinned to commit SHAs).
- **`.github/workflows/rebuild-photos.yml`**: Daily at `12:00 UTC` (and manual `workflow_dispatch`) POSTs `VERCEL_DEPLOY_HOOK_URL` so newly pinned/posted Glass photos sync automatically.
- **`.github/pull_request_template.md`**: Standardizes PR descriptions with Release Notes, Summary, Scope/Out of Scope, Verification, and Follow-ups & Manual Steps sections.
