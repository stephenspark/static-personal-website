# TypeScript Language Server (`ts-lsp`) vs. `rg` Conventions

When the `ts-lsp` MCP server is available, pick the tool that matches the question instead of defaulting to text search for everything.

## Prefer `ts-lsp` (Semantic TypeScript/JavaScript Queries)

Use `ts-lsp` tools for `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, and `.cjs` files whenever you need compiler-accurate structure or types:

- **Jump to definition / type definition (`definition`)**: Resolve where a function, type, or re-export is defined (including `node_modules` `.d.ts` declarations) without wading through similarly named identifiers.
- **Find all call sites or usages (`references`)**: Scope impact before changing a function signature, exported symbol, or shared type — avoids false positives from comments, strings, or same-named symbols in other tools (`src/tools/*`).
- **Inspect inferred types & docs (`hover`)**: Check resolved generic types, overloads, or JSDoc comments directly instead of manually tracing across files.
- **Browse structure (`document_symbols`, `workspace_symbols`)**: Get a structured outline of a file or locate a symbol by name without reading whole files.
- **Fast per-file type feedback (`diagnostics`)**: Check edited `.ts` files mid-task before running a full `pnpm check`.
- **Safe refactor planning (`rename_preview`)**: Preview every semantic edit a symbol rename would touch before modifying files.

Tip: Pass `symbol` alongside the 1-based `line` whenever possible (e.g. `{ path, line, symbol }`) so the server resolves the exact column automatically.

## Prefer `rg` (Textual, Cross-Language, and Non-TS Searches)

Use `rg` (or file search) instead of `ts-lsp` for:

- **Non-TS/JS files**: `.astro` templates/frontmatter, `.mdx` journal posts, `.css` stylesheets, JSON/YAML/TOML configs, Markdown docs, and `proofs/*.lean`. (`tsrs --lsp` does not run `@astrojs/ts-content-mapper` in LSP mode.)
- **Strings, markup, and styling**: Error messages, UI copy, CSS/Tailwind classes, DOM IDs, `data-*` attributes, ARIA labels, URLs, and comments.
- **Regex / pattern sweeps**: Broad hygiene checks such as searching for `innerHTML`, `createObjectURL`, or `border-dashed`.

## Cross-Boundary Rule (`.ts` ↔ `.astro`)

When renaming, removing, or changing the signature of an export from `src/lib/` or `src/tools/` that Astro pages or components may import:

1. Use `ts-lsp` `references` (or `rename_preview`) to find all exact TypeScript/test/E2E usages.
2. Pair it with `rg` over `src/**/*.astro` to catch `.astro` frontmatter and `<script>` imports.
3. Finish with `pnpm check` (`astro sync && tsrs --noEmit --runExternalCode`) to type-check both `.ts` and `.astro` files together.
