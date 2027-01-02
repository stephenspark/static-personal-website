# AGENTS.md

Guidance for AI coding agents working in this repository. Keep this file concise; deep-dive reference docs live in `docs/`.

## Commands

```bash
pnpm dev                         # Start dev server at http://localhost:4321
pnpm check                       # Run `astro sync` + Rust TS 7.1 checker (`tsrs --noEmit --runExternalCode`)
pnpm run audit                   # Check for high/critical dependency advisories (`pnpm audit --audit-level=high`)
pnpm knip                        # Check for unused files, exports, and dependencies (`knip.json`)
pnpm lint                        # Run Oxlint with type-aware rules via `tsrs` (`--deny-warnings`)
pnpm lint:fix                    # Auto-fix Oxlint diagnostics
pnpm format                      # Format files with Oxfmt (`.astro`, CSS, TS, Tailwind class sorting)
pnpm format:check                # Verify formatting without modifying files
pnpm build                       # Run `astro sync`, `tsrs` TS 7.1 type-check, and `astro build` → .vercel/output/
pnpm preview                     # Preview production build locally
pnpm test                        # Run Vitest (unit tests + full `pnpm run build` & CSP check)
pnpm test:unit                   # Run fast Vitest unit tests only (skips `tests/build.test.ts`)
pnpm test:coverage               # Run Vitest with V8 coverage report (`coverage/`)
pnpm test:e2e                    # Build with deterministic Glass fixtures (`GLASS_FIXTURE=1`) + run Playwright/Axe suite
pnpm test:e2e:only               # Run Playwright E2E/visual suite against an existing `.vercel/output/static` build
pnpm lighthouse                  # Build with deterministic Glass fixtures + run Lighthouse CI (`.lighthouserc.cjs`)
pnpm lighthouse:only             # Run Lighthouse CI against an existing `.vercel/output/static` build
```

## Toolchain

- **Runtime & Package Manager**: Node `^26.15.1` and pnpm `12.31.0` (`packageManager` + `devEngines` in `package.json`). `pnpm-workspace.yaml` enables `shellEmulator: true`, security `overrides`, and minimal `patchedDependencies` for `@vercel/analytics@2.0.1` and `@vercel/speed-insights@2.1.1`.
- **Static Quality Tooling**: `tsrs` (Rust TS 7.1 checker with `@astrojs/ts-content-mapper`), `oxlint` (`.oxlintrc.json`, `typeAware: true` via `tsrs` with `TSRS_LINT_RUN_EXTERNAL_CODE=1`), `knip` (`knip.json`), and `oxfmt` (`.oxfmtrc.json`, Astro + Tailwind class sorting).
- **Agent TypeScript LSP (`.agents/plugins/ts-lsp/`)**: Workspace plugin wrapping `tsrs --lsp -stdio` as a zero-dependency MCP server (`definition`, `references`, `hover`, `document_symbols`, `workspace_symbols`, `diagnostics`, `rename_preview`).
  - **Use `ts-lsp`** for semantic TS/JS queries (`.ts`/`.js`/`.mjs`): jumping to definitions/types, finding exact references without comment/string/same-name noise, inspecting inferred types (`hover`), outlining files, per-file type diagnostics, and read-only rename previews. Pass `symbol` alongside 1-based `line` for reliable column resolution.
  - **Use `rg`** for `.astro` templates/frontmatter, `.css`, configs, `proofs/*.lean`, literal strings, Tailwind classes, DOM IDs/`data-*`/ARIA attributes, and regex sweeps (`tsrs --lsp` does not run `@astrojs/ts-content-mapper`).
  - **Cross-boundary exports (`.ts` ↔ `.astro`)**: Pair `ts-lsp` `references`/`rename_preview` with `rg` over `src/**/*.astro`, and run `pnpm check` to validate both together.

## Architecture & Reference Docs

Fully static Astro 7 + Tailwind CSS v4 (CSS-first, no `tailwind.config.mjs`) site deployed to Vercel with strict SHA-256 HTTP CSP (`staticHeaders: true`):

- **`/`**: Home page with live Seattle clock + Open-Meteo weather (`LocationStatus.astro`).
- **`/photos`**: Build-time Glass photography masonry gallery + native `<dialog>` lightbox (`src/lib/glass.ts`).
- **`/tools` & `/tools/*`**: Feature-sliced client-side utilities (`bill-splitter`, `image-compressor`, `jwt-decoder`, `diff-checker`, `url-decoder`, `openapi-viewer`) registered in `src/tools/registry.ts`; persistent drafts must use `createToolStore()` in `src/tools/storage.ts`, while security-sensitive tools (`jwt-decoder`, `diff-checker`, `url-decoder`, `openapi-viewer`) and `image-compressor` stay strictly in-memory.

Load the relevant reference doc before making non-trivial edits in its domain:

- **[docs/architecture.md](docs/architecture.md)** — Read when modifying routes, tools, `createToolStore()`, Glass/image optimization, Google Fonts API, Astro 7 CSP headers, Tailwind v4 OKLCH palettes, view transitions, or the lightbox.
- **[docs/testing-and-ci.md](docs/testing-and-ci.md)** — Read when modifying Vitest suites, Playwright/Axe/Argos specs, `.lighthouserc.cjs`, or `.github/workflows/*`.

## Guardrails & Gotchas

- **Sensible Input Limits & Large-Input Performance**: Every user-facing input MUST enforce explicit size/count guardrails before parsing, decoding, or rendering (Diff Checker `200,000` lines / `10 MB` per side + linear-space Myers & global edit step budget; OpenAPI Viewer `5 MB` JSON spec / `32` `$ref` depth / `2,000` schema nodes, `2,000` media contents, `2,000` parameters, `2,000` responses, and `4,000` `$ref` resolutions spec-wide / `1,000` operations / `1,500` grouped cards / `10,000` card-weighted tag fan-out; Image Compressor `20`-image batch / `50 MB` file / `50 MP` / `16,384 px` edge; JWT `64 KB` token / `64 KB` key or JWKS; URL Inspector `64 KB` / `500` params; URL codec `500 KB`; Base64 `1 MB`; Bill Splitter `40` people / `200` items / `32 KB` share hash). Offload heavy client-side work to same-origin module Web Workers (`new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })`), and virtualize large output tables (`> 300` rows) with `tabindex="0"` and `role="region"` on the scroll container.
- **Client-Side Security & CodeQL Hygiene**: Never pass raw user `File` objects through `URL.createObjectURL(file)` into `<img src>` or DOM attributes (triggers CodeQL `js/xss-through-dom` and SVG XSS risks); allowlist raster MIME types and decode via `createImageBitmap()` + `<canvas>` / `OffscreenCanvas`. Never assign untrusted/pasted input to `innerHTML`; build DOM trees with `document.createElement` and `textContent`.
- **UI Consistency & Accessibility**:
  - Reserve `border-dashed` strictly for drag-and-drop file upload zones; use subtle solid-bordered surfaces (`border-base-content/10 bg-base-200/30`) for non-interactive empty states.
  - Pin bottom metadata/tag rows in multi-column flex cards with `mt-auto` so rows share an identical bottom baseline.
  - Ensure any button/link with both visible text and `aria-label` contains the visible text verbatim inside `aria-label` (WCAG 2.5.3 `label-content-name-mismatch`).
  - Avoid redundant DOM rewrites on initial empty tool hydration (protects LCP) and avoid vertical header layout shifts when status text or action buttons toggle.
- **View Transitions Never Block Clicks**: Never remove `:root { view-transition-name: none; }`, `::view-transition* { pointer-events: none; }`, or the `pagereveal`/`pageswap` `skipTransition()` handlers — without them, Chromium/Safari's root snapshot layer swallows rapid clicks on the navbar and page controls.
- **Deterministic Visual Snapshots**: Keep `img.loading = "eager"`, `img.decoding = "sync"`, `await img.decode()`, and a double `requestAnimationFrame` flush in `e2e/fixtures.ts` (`waitForPageReady`).
- **Docs & Required Checks**: Keep `README.md`'s Project Structure tree directory-only (no root-level config file enumeration), update `astro.config.mjs`, `tests/build.test.ts`, and `tests/vercel-config.test.ts` together when adding external CSP origins, and avoid unnecessary edits to Lean-coupled modules (`src/tools/bill-splitter/engine.ts`) unless intentionally updating verified math and `proofs/`.

## Definition of Done

Local Git hooks are managed by `lefthook` (`lefthook.yml`, installed via `pnpm install`'s `prepare` script, skipped in `CI`): `pre-commit` runs `oxfmt --check` and `oxlint --deny-warnings` on staged files; `pre-push` runs `pnpm check`.

Before committing, pushing, or opening/updating a PR, run the verification steps below (skip E2E/Lighthouse only for pure docs-only edits like `README.md`, `AGENTS.md`, or `docs/*.md`):

1. **Static, audit & dead-code checks**: Run `pnpm format`, `pnpm check`, `pnpm run audit`, `pnpm lint`, `pnpm knip`, and `pnpm format:check` with zero errors and zero warnings.
2. **Unit, build & CSP verification**: Run `pnpm test` and confirm all unit tests plus the production `astro build` and per-route SHA-256 CSP checks pass. Add/update unit tests for new logic and `tests/build.test.ts` for any added or removed routes.
3. **E2E, accessibility & real-CSP runtime check**: Run `pnpm test:e2e` (or `pnpm run build:e2e` + `pnpm test:e2e:only`; defaults to silent Chromium headless shell locally, opt into Firefox/WebKit with `E2E_ALL_BROWSERS=1`) and confirm zero Playwright failures, zero `@axe-core/playwright` violations across dark/silk/desktop/mobile, and zero console/page/CSP errors. Add/update `e2e/visual-and-a11y.spec.ts` and `e2e/interactions.spec.ts` for new routes or interactive flows.
4. **Lighthouse CI (for route, layout, styling, media, or script changes)**: Run `pnpm lighthouse:only` against the deterministic E2E build and confirm all routes in `.lighthouserc.cjs` meet budgets (update `.lighthouserc.cjs` when adding/removing routes).
5. **Security & formal-proof checks**: Self-review diffs against CodeQL hygiene (no untrusted `innerHTML` or `URL.createObjectURL(file)` → DOM sinks, explicit input size/count limits). If any Lean-coupled file (`proofs/**` or `src/tools/bill-splitter/engine.ts`) changed, verify `lake build` + `CheckAxioms.lean` with zero `sorryAx`.
6. **Documentation sync**: On every commit or follow-up change, review `README.md`, `AGENTS.md`, and `docs/*.md` and keep every affected section up to date — including added, removed, or renamed routes, tools, scripts, workflows, or invariants.
7. **Up-to-date PR title & description**: When opening a PR — and after every follow-up push that changes scope, behavior, fixes, or verification results — update the PR title and body so they accurately reflect the full current diff (on Windows, pass `--body-file` to `gh pr create` / `gh pr edit`), verify the rendered PR metadata intact, and remind the user to apply the `run-argos` label when ready for visual snapshots.
