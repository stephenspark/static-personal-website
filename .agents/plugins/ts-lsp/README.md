# TypeScript LSP Plugin (`ts-lsp`)

Workspace-local Antigravity plugin that exposes this repository's `tsrs` (Rust TypeScript 7.1) language server as an MCP stdio server with zero external dependencies.

## Tools

- `definition` — Go to symbol definition (or type definition with `type_definition: true`).
- `references` — Find all semantic references across TypeScript/JavaScript modules.
- `hover` — Inspect resolved types and JSDoc comments at a symbol or position.
- `document_symbols` — List all symbols and line ranges in a file.
- `workspace_symbols` — Search symbols by name across the TypeScript project.
- `diagnostics` — Pull fresh TypeScript compiler diagnostics for one or more files.
- `rename_preview` — Preview the exact files and line/column edits a semantic rename would touch (read-only).

## Notes

- Runs `node_modules/tsrs/bin/tsrs --lsp -stdio` lazily on the first tool call.
- Syncs file contents from disk before queries so edits made outside the LSP are immediately reflected.
- Covers `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, and `.cjs` files. For `.astro` templates/frontmatter, pair with `rg` and run `pnpm check`.
