#!/usr/bin/env node
/**
 * Zero-dependency MCP stdio server bridging Antigravity / coding agents to
 * this repository's local TypeScript 7.1 (`tsrs`) language server.
 *
 * Protocol:
 * - Upstream (agent <-> server): MCP JSON-RPC 2.0 over newline-delimited stdio.
 * - Downstream (server <-> tsrs): LSP JSON-RPC 2.0 with Content-Length framing.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const SERVER_NAME = "ts-lsp";
const SERVER_VERSION = "1.0.0";
const SUPPORTED_MCP_VERSIONS = ["2025-03-26", "2024-11-05"];
const LSP_REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESULTS_DEFAULT = 100;
const MAX_RESULTS_CAP = 500;
const MAX_FILES_PER_DIAGNOSTICS_CALL = 25;

const DEFAULT_WORKSPACE_ROOT = path.resolve(import.meta.dirname, "../../..");

const LANGUAGE_IDS = new Map([
  [".ts", "typescript"],
  [".mts", "typescript"],
  [".cts", "typescript"],
  [".tsx", "typescriptreact"],
  [".js", "javascript"],
  [".mjs", "javascript"],
  [".cjs", "javascript"],
  [".jsx", "javascriptreact"],
]);

const SYMBOL_KIND_NAMES = new Map([
  [1, "File"],
  [2, "Module"],
  [3, "Namespace"],
  [4, "Package"],
  [5, "Class"],
  [6, "Method"],
  [7, "Property"],
  [8, "Field"],
  [9, "Constructor"],
  [10, "Enum"],
  [11, "Interface"],
  [12, "Function"],
  [13, "Variable"],
  [14, "Constant"],
  [15, "String"],
  [16, "Number"],
  [17, "Boolean"],
  [18, "Array"],
  [19, "Object"],
  [20, "Key"],
  [21, "Null"],
  [22, "EnumMember"],
  [23, "Struct"],
  [24, "Event"],
  [25, "Operator"],
  [26, "TypeParameter"],
]);

const DIAGNOSTIC_SEVERITY_NAMES = new Map([
  [1, "error"],
  [2, "warning"],
  [3, "info"],
  [4, "hint"],
]);

/**
 * Resolve a user-supplied path against workspaceRoot and enforce containment.
 * @param {string} workspaceRoot
 * @param {string} inputPath
 * @returns {string}
 */
export function resolveWorkspaceFile(workspaceRoot, inputPath) {
  if (typeof inputPath !== "string" || inputPath.trim().length === 0) {
    throw new Error("Parameter 'path' must be a non-empty string.");
  }
  const rootResolved = path.resolve(workspaceRoot);
  const candidate = path.isAbsolute(inputPath)
    ? path.resolve(inputPath)
    : path.resolve(rootResolved, inputPath);
  const rel = path.relative(rootResolved, candidate);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Path escapes workspace root: ${inputPath}`);
  }
  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
    throw new Error(`File not found: ${inputPath}`);
  }
  return candidate;
}

/**
 * Determine the LSP languageId for a file path, rejecting unsupported types.
 * @param {string} filePath
 * @returns {string}
 */
export function getLanguageId(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const lang = LANGUAGE_IDS.get(ext);
  if (!lang) {
    throw new Error(
      `Unsupported file extension '${ext || "(none)"}' for ts-lsp. Supported: ${[...LANGUAGE_IDS.keys()].join(", ")}. Use rg for .astro, .mdx, .css, and config files.`,
    );
  }
  return lang;
}

/**
 * Convert an LSP file URI to a clean repo-relative (or absolute if external) display path.
 * @param {string} workspaceRoot
 * @param {string} uri
 * @returns {string}
 */
export function formatUriPath(workspaceRoot, uri) {
  try {
    const fsPath = fileURLToPath(uri);
    const rel = path.relative(path.resolve(workspaceRoot), fsPath);
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
      return rel.split(path.sep).join("/");
    }
    return fsPath.split(path.sep).join("/");
  } catch {
    return uri;
  }
}

/**
 * Find the exact 0-based LSP { line, character } position from 1-based line plus
 * either an explicit 1-based column or a symbol identifier name (with +/-2 line search).
 * @param {string} text
 * @param {number} lineOneBased
 * @param {{ character?: number, symbol?: string }} options
 * @returns {{ line: number, character: number }}
 */
export function resolvePosition(text, lineOneBased, options = {}) {
  if (!Number.isInteger(lineOneBased) || lineOneBased < 1) {
    throw new Error("Parameter 'line' must be a positive 1-based integer.");
  }
  const lines = text.split(/\r?\n/);
  if (lineOneBased > lines.length) {
    throw new Error(`Line ${lineOneBased} is out of range (file has ${lines.length} lines).`);
  }
  const targetLineIdx = lineOneBased - 1;

  if (typeof options.symbol === "string" && options.symbol.length > 0) {
    const escaped = options.symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const wholeWord = new RegExp(`(?<![\\w$])${escaped}(?![\\w$])`);
    const offsets = [0, -1, 1, -2, 2];

    for (const offset of offsets) {
      const idx = targetLineIdx + offset;
      if (idx < 0 || idx >= lines.length) continue;
      const lineText = lines[idx];
      const match = wholeWord.exec(lineText);
      if (match) {
        return { line: idx, character: match.index };
      }
    }
    for (const offset of offsets) {
      const idx = targetLineIdx + offset;
      if (idx < 0 || idx >= lines.length) continue;
      const pos = lines[idx].indexOf(options.symbol);
      if (pos !== -1) {
        return { line: idx, character: pos };
      }
    }
    throw new Error(`Symbol '${options.symbol}' not found near line ${lineOneBased}.`);
  }

  if (options.character !== undefined) {
    if (!Number.isInteger(options.character) || options.character < 1) {
      throw new Error("Parameter 'character' must be a positive 1-based integer.");
    }
    return { line: targetLineIdx, character: options.character - 1 };
  }

  // Fallback: first non-whitespace character on the line
  const firstNonWs = lines[targetLineIdx].search(/\S/);
  return { line: targetLineIdx, character: firstNonWs === -1 ? 0 : firstNonWs };
}

/**
 * Safely read a single 0-based line snippet from a file on disk for readable output.
 * @param {string} uri
 * @param {number} zeroBasedLine
 * @returns {string}
 */
function readLineSnippet(uri, zeroBasedLine) {
  try {
    const fsPath = fileURLToPath(uri);
    const content = fs.readFileSync(fsPath, "utf8");
    const lines = content.split(/\r?\n/);
    const line = lines[zeroBasedLine];
    return typeof line === "string" ? line.trim() : "";
  } catch {
    return "";
  }
}

/**
 * Normalize an LSP Location / LocationLink / Location[] response into a uniform array.
 * @param {unknown} raw
 * @returns {Array<{ uri: string, range: { start: { line: number, character: number }, end: { line: number, character: number } } }>}
 */
function normalizeLocations(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : [raw];
  const out = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    if ("targetUri" in item && "targetSelectionRange" in item) {
      out.push({ uri: item.targetUri, range: item.targetSelectionRange });
    } else if ("targetUri" in item && "targetRange" in item) {
      out.push({ uri: item.targetUri, range: item.targetRange });
    } else if ("uri" in item && "range" in item) {
      out.push({ uri: item.uri, range: item.range });
    }
  }
  return out;
}

/**
 * Format LSP hover contents into clean plain text / markdown.
 * @param {unknown} contents
 * @returns {string}
 */
function formatHoverContents(contents) {
  if (!contents) return "";
  if (typeof contents === "string") return contents;
  if (Array.isArray(contents)) {
    return contents
      .map((part) => formatHoverContents(part))
      .filter(Boolean)
      .join("\n\n");
  }
  if (typeof contents === "object") {
    if ("value" in contents && typeof contents.value === "string") {
      if ("language" in contents && typeof contents.language === "string") {
        return `\`\`\`${contents.language}\n${contents.value}\n\`\`\``;
      }
      return contents.value;
    }
  }
  return "";
}

/**
 * Flatten hierarchical DocumentSymbol[] or SymbolInformation[] into readable lines.
 * @param {Array<Record<string, unknown>>} symbols
 * @param {string} [prefix]
 * @returns {string[]}
 */
function formatDocumentSymbols(symbols, prefix = "") {
  const lines = [];
  for (const sym of symbols) {
    const kindNum = typeof sym.kind === "number" ? sym.kind : -1;
    const kindName = SYMBOL_KIND_NAMES.get(kindNum) ?? `Kind(${kindNum})`;
    const name = typeof sym.name === "string" ? sym.name : "";
    const detail = typeof sym.detail === "string" && sym.detail ? ` — ${sym.detail}` : "";
    const range = sym.range ?? sym.location?.range;
    const startLine = range?.start?.line !== undefined ? range.start.line + 1 : "?";
    const endLine = range?.end?.line !== undefined ? range.end.line + 1 : "?";
    const lineRange = startLine === endLine ? `L${startLine}` : `L${startLine}-L${endLine}`;
    lines.push(`${prefix}${kindName} ${name}${detail} (${lineRange})`);
    if (Array.isArray(sym.children) && sym.children.length > 0) {
      lines.push(...formatDocumentSymbols(sym.children, `${prefix}  `));
    }
  }
  return lines;
}

/**
 * Managed child-process LSP client speaking Content-Length framed JSON-RPC 2.0
 * to `tsrs --lsp -stdio`.
 */
class TsrsLspClient {
  /**
   * @param {string} workspaceRoot
   */
  constructor(workspaceRoot) {
    this.workspaceRoot = path.resolve(workspaceRoot);
    this.child = null;
    this.initPromise = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = Buffer.alloc(0);
    /** @type {Map<string, { fsPath: string, version: number, text: string }>} */
    this.openDocs = new Map();
  }

  /**
   * Ensure `tsrs --lsp -stdio` is running and initialized.
   * @returns {Promise<void>}
   */
  async ensureStarted() {
    if (this.initPromise) {
      return this.initPromise;
    }

    const tsrsBin = path.join(this.workspaceRoot, "node_modules", "tsrs", "bin", "tsrs");
    if (!fs.existsSync(tsrsBin)) {
      throw new Error(
        `Could not find tsrs binary at ${tsrsBin}. Run 'pnpm install' in the workspace first.`,
      );
    }

    this.initPromise = (async () => {
      const child = spawn(process.execPath, [tsrsBin, "--lsp", "-stdio"], {
        cwd: this.workspaceRoot,
        stdio: ["pipe", "pipe", "pipe"],
      });
      this.child = child;
      this.buffer = Buffer.alloc(0);
      this.openDocs.clear();

      child.stdout.on("data", (chunk) => this.#onStdoutData(chunk));
      child.stderr.on("data", () => {
        // Suppress tsrs stderr so nothing leaks onto MCP stdout/protocol channels.
      });
      child.on("error", (err) => {
        this.#resetOnExit(new Error(`tsrs LSP failed to start: ${err.message}`));
      });
      child.on("exit", (code, signal) => {
        this.#resetOnExit(
          new Error(
            `tsrs LSP exited unexpectedly (code=${code ?? "null"}, signal=${signal ?? "null"}).`,
          ),
        );
      });

      const rootUri = pathToFileURL(this.workspaceRoot).href;
      await this.#sendRequest("initialize", {
        processId: process.pid,
        rootUri,
        clientInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        capabilities: {
          textDocument: {
            definition: { linkSupport: true },
            typeDefinition: { linkSupport: true },
            references: {},
            hover: { contentFormat: ["markdown", "plaintext"] },
            documentSymbol: { hierarchicalDocumentSymbolSupport: true },
            diagnostic: {},
            publishDiagnostics: {},
            rename: { prepareSupport: true },
          },
          workspace: {
            workspaceFolders: true,
            configuration: true,
            symbol: {},
          },
        },
        workspaceFolders: [
          {
            uri: rootUri,
            name: path.basename(this.workspaceRoot),
          },
        ],
      });
      this.#sendNotification("initialized", {});
    })();

    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  /**
   * Synchronize one file from disk into the running LSP session.
   * @param {string} fsPath
   * @returns {Promise<{ uri: string, text: string }>}
   */
  async syncFile(fsPath) {
    await this.ensureStarted();
    const languageId = getLanguageId(fsPath);
    const uri = pathToFileURL(fsPath).href;
    const text = fs.readFileSync(fsPath, "utf8");
    const existing = this.openDocs.get(uri);

    if (!existing) {
      this.openDocs.set(uri, { fsPath, version: 1, text });
      this.#sendNotification("textDocument/didOpen", {
        textDocument: { uri, languageId, version: 1, text },
      });
    } else if (existing.text !== text) {
      existing.version += 1;
      existing.text = text;
      this.#sendNotification("textDocument/didChange", {
        textDocument: { uri, version: existing.version },
        contentChanges: [{ text }],
      });
    }
    return { uri, text };
  }

  /**
   * Refresh any previously opened documents that have changed or been deleted on disk.
   * @returns {void}
   */
  refreshOpenFiles() {
    for (const [uri, doc] of this.openDocs.entries()) {
      if (!fs.existsSync(doc.fsPath)) {
        this.openDocs.delete(uri);
        this.#sendNotification("textDocument/didClose", {
          textDocument: { uri },
        });
        continue;
      }
      const latestText = fs.readFileSync(doc.fsPath, "utf8");
      if (latestText !== doc.text) {
        doc.version += 1;
        doc.text = latestText;
        this.#sendNotification("textDocument/didChange", {
          textDocument: { uri, version: doc.version },
          contentChanges: [{ text: latestText }],
        });
      }
    }
  }

  /**
   * Send an LSP JSON-RPC request and await its result.
   * @param {string} method
   * @param {unknown} params
   * @returns {Promise<unknown>}
   */
  async request(method, params) {
    await this.ensureStarted();
    this.refreshOpenFiles();
    return this.#sendRequest(method, params);
  }

  /**
   * Shut down the child `tsrs` process cleanly.
   * @returns {void}
   */
  dispose() {
    const child = this.child;
    this.child = null;
    this.initPromise = null;
    this.openDocs.clear();
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error("LSP client disposed."));
    }
    this.pending.clear();
    if (child && !child.killed) {
      try {
        child.kill();
      } catch {
        // Ignore kill race during shutdown.
      }
    }
  }

  #resetOnExit(err) {
    this.child = null;
    this.initPromise = null;
    this.openDocs.clear();
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
  }

  #writeMessage(payload) {
    if (!this.child || !this.child.stdin || this.child.stdin.destroyed) {
      throw new Error("tsrs LSP stdin is not writable.");
    }
    const body = JSON.stringify(payload);
    const header = `Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n\r\n`;
    this.child.stdin.write(header + body);
  }

  #sendNotification(method, params) {
    this.#writeMessage({ jsonrpc: "2.0", method, params });
  }

  #sendRequest(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`LSP request '${method}' timed out after ${LSP_REQUEST_TIMEOUT_MS}ms.`));
      }, LSP_REQUEST_TIMEOUT_MS);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.#writeMessage({ jsonrpc: "2.0", id, method, params });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  #onStdoutData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) return;
      const headerText = this.buffer.subarray(0, headerEnd).toString("utf8");
      const lengthMatch = /Content-Length:\s*(\d+)/i.exec(headerText);
      if (!lengthMatch) {
        // Drop malformed framing prefix up to header delimiter.
        this.buffer = this.buffer.subarray(headerEnd + 4);
        continue;
      }
      const contentLength = Number(lengthMatch[1]);
      const messageEnd = headerEnd + 4 + contentLength;
      if (this.buffer.length < messageEnd) return;

      const bodyText = this.buffer.subarray(headerEnd + 4, messageEnd).toString("utf8");
      this.buffer = this.buffer.subarray(messageEnd);

      let msg;
      try {
        msg = JSON.parse(bodyText);
      } catch {
        continue;
      }
      this.#handleIncomingMessage(msg);
    }
  }

  #handleIncomingMessage(msg) {
    // Server-to-client request: reply immediately so tsrs never blocks waiting on the client.
    if (typeof msg.method === "string" && msg.id !== undefined) {
      if (msg.method === "workspace/configuration") {
        const items = Array.isArray(msg.params?.items) ? msg.params.items : [];
        this.#writeMessage({
          jsonrpc: "2.0",
          id: msg.id,
          result: items.map(() => ({})),
        });
      } else {
        this.#writeMessage({
          jsonrpc: "2.0",
          id: msg.id,
          result: null,
        });
      }
      return;
    }

    // Response to one of our requests.
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const entry = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) {
        entry.reject(new Error(`LSP error (${msg.error.code}): ${msg.error.message}`));
      } else {
        entry.resolve(msg.result);
      }
    }
  }
}

const TOOLS = [
  {
    name: "definition",
    description:
      "Go to the TypeScript definition (or type definition) of a symbol in a .ts/.js/.mjs file. Prefer passing 'symbol' with the 1-based 'line' so column offsets are resolved automatically.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Repo-relative or absolute path to the TS/JS file." },
        line: { type: "integer", minimum: 1, description: "1-based line number." },
        symbol: {
          type: "string",
          description:
            "Identifier name on (or within +/-2 lines of) 'line'. Recommended over 'character'.",
        },
        character: {
          type: "integer",
          minimum: 1,
          description: "1-based column number (used if 'symbol' is omitted).",
        },
        type_definition: {
          type: "boolean",
          description:
            "If true, query textDocument/typeDefinition instead of textDocument/definition.",
        },
      },
      required: ["path", "line"],
    },
  },
  {
    name: "references",
    description:
      "Find all semantic references to a symbol across TypeScript/JavaScript modules. Note: does not search .astro templates — pair with rg over src/**/*.astro for cross-boundary exports.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Repo-relative or absolute path to the TS/JS file." },
        line: { type: "integer", minimum: 1, description: "1-based line number." },
        symbol: {
          type: "string",
          description:
            "Identifier name on (or within +/-2 lines of) 'line'. Recommended over 'character'.",
        },
        character: {
          type: "integer",
          minimum: 1,
          description: "1-based column number (used if 'symbol' is omitted).",
        },
        include_declaration: {
          type: "boolean",
          description: "Include the symbol's own declaration in results (default: true).",
        },
        max_results: {
          type: "integer",
          minimum: 1,
          maximum: MAX_RESULTS_CAP,
          description: `Maximum references to return (default: ${MAX_RESULTS_DEFAULT}, max: ${MAX_RESULTS_CAP}).`,
        },
      },
      required: ["path", "line"],
    },
  },
  {
    name: "hover",
    description:
      "Inspect the resolved TypeScript type signature and JSDoc documentation for a symbol at a given line.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Repo-relative or absolute path to the TS/JS file." },
        line: { type: "integer", minimum: 1, description: "1-based line number." },
        symbol: {
          type: "string",
          description:
            "Identifier name on (or within +/-2 lines of) 'line'. Recommended over 'character'.",
        },
        character: {
          type: "integer",
          minimum: 1,
          description: "1-based column number (used if 'symbol' is omitted).",
        },
      },
      required: ["path", "line"],
    },
  },
  {
    name: "document_symbols",
    description:
      "Return a structured outline of functions, types, interfaces, classes, and top-level symbols with line ranges in a TS/JS file.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Repo-relative or absolute path to the TS/JS file." },
      },
      required: ["path"],
    },
  },
  {
    name: "workspace_symbols",
    description: "Search TypeScript/JavaScript symbols by name across the workspace.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Symbol name or substring to search for." },
        max_results: {
          type: "integer",
          minimum: 1,
          maximum: MAX_RESULTS_CAP,
          description: `Maximum symbols to return (default: ${MAX_RESULTS_DEFAULT}, max: ${MAX_RESULTS_CAP}).`,
        },
      },
      required: ["query"],
    },
  },
  {
    name: "diagnostics",
    description:
      "Pull fresh TypeScript compiler diagnostics (errors/warnings) for one or more TS/JS files. For full project + .astro checking, run 'pnpm check'.",
    inputSchema: {
      type: "object",
      properties: {
        paths: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: MAX_FILES_PER_DIAGNOSTICS_CALL,
          description: `List of repo-relative or absolute TS/JS file paths (max ${MAX_FILES_PER_DIAGNOSTICS_CALL}).`,
        },
      },
      required: ["paths"],
    },
  },
  {
    name: "rename_preview",
    description:
      "Preview every semantic edit that renaming a TypeScript symbol would make across TS/JS files (read-only; does not modify files on disk).",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Repo-relative or absolute path to the TS/JS file." },
        line: { type: "integer", minimum: 1, description: "1-based line number." },
        symbol: {
          type: "string",
          description: "Current identifier name on (or within +/-2 lines of) 'line'.",
        },
        character: {
          type: "integer",
          minimum: 1,
          description: "1-based column number (used if 'symbol' is omitted).",
        },
        new_name: { type: "string", description: "Proposed new identifier name." },
      },
      required: ["path", "line", "new_name"],
    },
  },
];

/**
 * Execute an MCP tool call against the TsrsLspClient and return a text summary.
 * @param {TsrsLspClient} client
 * @param {string} name
 * @param {Record<string, unknown>} args
 * @returns {Promise<string>}
 */
async function executeTool(client, name, args) {
  const workspaceRoot = client.workspaceRoot;

  if (name === "definition") {
    const fsPath = resolveWorkspaceFile(workspaceRoot, args.path);
    const { uri, text } = await client.syncFile(fsPath);
    const position = resolvePosition(text, args.line, {
      symbol: args.symbol,
      character: args.character,
    });
    const method = args.type_definition ? "textDocument/typeDefinition" : "textDocument/definition";
    const result = await client.request(method, { textDocument: { uri }, position });
    const locations = normalizeLocations(result);
    if (locations.length === 0) {
      return "No definition found.";
    }
    return locations
      .map((loc) => {
        const displayPath = formatUriPath(workspaceRoot, loc.uri);
        const line = loc.range.start.line + 1;
        const col = loc.range.start.character + 1;
        const snippet = readLineSnippet(loc.uri, loc.range.start.line);
        return snippet
          ? `${displayPath}:${line}:${col}  ${snippet}`
          : `${displayPath}:${line}:${col}`;
      })
      .join("\n");
  }

  if (name === "references") {
    const fsPath = resolveWorkspaceFile(workspaceRoot, args.path);
    const { uri, text } = await client.syncFile(fsPath);
    const position = resolvePosition(text, args.line, {
      symbol: args.symbol,
      character: args.character,
    });
    const includeDeclaration = args.include_declaration !== false;
    const maxResults = Math.min(
      Math.max(1, Number.isInteger(args.max_results) ? args.max_results : MAX_RESULTS_DEFAULT),
      MAX_RESULTS_CAP,
    );
    const result = await client.request("textDocument/references", {
      textDocument: { uri },
      position,
      context: { includeDeclaration },
    });
    const locations = normalizeLocations(result);
    if (locations.length === 0) {
      return "No references found.";
    }
    const sliced = locations.slice(0, maxResults);
    const lines = sliced.map((loc) => {
      const displayPath = formatUriPath(workspaceRoot, loc.uri);
      const line = loc.range.start.line + 1;
      const col = loc.range.start.character + 1;
      const snippet = readLineSnippet(loc.uri, loc.range.start.line);
      return snippet
        ? `${displayPath}:${line}:${col}  ${snippet}`
        : `${displayPath}:${line}:${col}`;
    });
    if (locations.length > maxResults) {
      lines.push(
        `... (${locations.length - maxResults} more references omitted; total=${locations.length})`,
      );
    }
    return lines.join("\n");
  }

  if (name === "hover") {
    const fsPath = resolveWorkspaceFile(workspaceRoot, args.path);
    const { uri, text } = await client.syncFile(fsPath);
    const position = resolvePosition(text, args.line, {
      symbol: args.symbol,
      character: args.character,
    });
    const result = await client.request("textDocument/hover", {
      textDocument: { uri },
      position,
    });
    const formatted = formatHoverContents(result?.contents);
    return formatted || "No hover information available at this position.";
  }

  if (name === "document_symbols") {
    const fsPath = resolveWorkspaceFile(workspaceRoot, args.path);
    const { uri } = await client.syncFile(fsPath);
    const result = await client.request("textDocument/documentSymbol", {
      textDocument: { uri },
    });
    if (!Array.isArray(result) || result.length === 0) {
      return "No symbols found.";
    }
    return formatDocumentSymbols(result).join("\n");
  }

  if (name === "workspace_symbols") {
    if (typeof args.query !== "string" || args.query.trim().length === 0) {
      throw new Error("Parameter 'query' must be a non-empty string.");
    }
    const maxResults = Math.min(
      Math.max(1, Number.isInteger(args.max_results) ? args.max_results : MAX_RESULTS_DEFAULT),
      MAX_RESULTS_CAP,
    );
    // Ensure tsrs has loaded the workspace tsconfig by syncing a known file if nothing is open yet.
    await client.ensureStarted();
    if (client.openDocs.size === 0) {
      const seed = findSeedTypeScriptFile(workspaceRoot);
      if (seed) {
        await client.syncFile(seed);
      }
    }
    const result = await client.request("workspace/symbol", { query: args.query });
    if (!Array.isArray(result) || result.length === 0) {
      return `No workspace symbols matching '${args.query}'.`;
    }
    const sliced = result.slice(0, maxResults);
    const lines = sliced.map((sym) => {
      const kindName = SYMBOL_KIND_NAMES.get(sym.kind) ?? `Kind(${String(sym.kind)})`;
      const uri = sym.location?.uri ?? "";
      const displayPath = formatUriPath(workspaceRoot, uri);
      const line =
        sym.location?.range?.start?.line !== undefined ? sym.location.range.start.line + 1 : 1;
      const col =
        sym.location?.range?.start?.character !== undefined
          ? sym.location.range.start.character + 1
          : 1;
      const container = sym.containerName ? ` (in ${sym.containerName})` : "";
      return `${kindName} ${sym.name}${container} — ${displayPath}:${line}:${col}`;
    });
    if (result.length > maxResults) {
      lines.push(
        `... (${result.length - maxResults} more symbols omitted; total=${result.length})`,
      );
    }
    return lines.join("\n");
  }

  if (name === "diagnostics") {
    if (!Array.isArray(args.paths) || args.paths.length === 0) {
      throw new Error("Parameter 'paths' must be a non-empty array of file paths.");
    }
    if (args.paths.length > MAX_FILES_PER_DIAGNOSTICS_CALL) {
      throw new Error(`Too many files (max ${MAX_FILES_PER_DIAGNOSTICS_CALL} per call).`);
    }
    const sections = [];
    let totalDiagnostics = 0;

    for (const inputPath of args.paths) {
      const fsPath = resolveWorkspaceFile(workspaceRoot, inputPath);
      const { uri } = await client.syncFile(fsPath);
      const report = await client.request("textDocument/diagnostic", {
        textDocument: { uri },
      });
      const items = Array.isArray(report?.items) ? report.items : [];
      totalDiagnostics += items.length;
      const displayPath = formatUriPath(workspaceRoot, uri);
      if (items.length === 0) {
        sections.push(`${displayPath}: 0 diagnostics`);
      } else {
        const formatted = items.map((d) => {
          const sev = DIAGNOSTIC_SEVERITY_NAMES.get(d.severity) ?? "info";
          const line = (d.range?.start?.line ?? 0) + 1;
          const col = (d.range?.start?.character ?? 0) + 1;
          const code = d.code !== undefined ? ` [TS${d.code}]` : "";
          return `  ${displayPath}:${line}:${col} ${sev}${code}: ${d.message}`;
        });
        sections.push(`${displayPath}: ${items.length} diagnostic(s)\n${formatted.join("\n")}`);
      }
    }

    return totalDiagnostics === 0
      ? `Clean: 0 diagnostics across ${args.paths.length} file(s).\n${sections.join("\n")}`
      : sections.join("\n");
  }

  if (name === "rename_preview") {
    if (typeof args.new_name !== "string" || args.new_name.trim().length === 0) {
      throw new Error("Parameter 'new_name' must be a non-empty string.");
    }
    const fsPath = resolveWorkspaceFile(workspaceRoot, args.path);
    const { uri, text } = await client.syncFile(fsPath);
    const position = resolvePosition(text, args.line, {
      symbol: args.symbol,
      character: args.character,
    });
    const prep = await client.request("textDocument/prepareRename", {
      textDocument: { uri },
      position,
    });
    if (!prep) {
      return "Symbol at this position cannot be renamed.";
    }
    const workspaceEdit = await client.request("textDocument/rename", {
      textDocument: { uri },
      position,
      newName: args.new_name,
    });
    if (!workspaceEdit) {
      return "No rename edits returned.";
    }

    /** @type {Array<{ uri: string, edits: Array<{ range: { start: { line: number, character: number }, end: { line: number, character: number } }, newText: string }> }>} */
    const grouped = [];
    if (workspaceEdit.changes && typeof workspaceEdit.changes === "object") {
      for (const [editUri, edits] of Object.entries(workspaceEdit.changes)) {
        if (Array.isArray(edits) && edits.length > 0) {
          grouped.push({ uri: editUri, edits });
        }
      }
    } else if (Array.isArray(workspaceEdit.documentChanges)) {
      for (const change of workspaceEdit.documentChanges) {
        if (change?.textDocument?.uri && Array.isArray(change.edits) && change.edits.length > 0) {
          grouped.push({ uri: change.textDocument.uri, edits: change.edits });
        }
      }
    }

    if (grouped.length === 0) {
      return "No rename edits returned.";
    }

    let totalEdits = 0;
    const lines = [];
    for (const group of grouped) {
      const displayPath = formatUriPath(workspaceRoot, group.uri);
      lines.push(
        `${displayPath} (${group.edits.length} edit${group.edits.length === 1 ? "" : "s"}):`,
      );
      for (const edit of group.edits) {
        totalEdits += 1;
        const startLine = edit.range.start.line + 1;
        const startCol = edit.range.start.character + 1;
        const endLine = edit.range.end.line + 1;
        const endCol = edit.range.end.character + 1;
        const snippet = readLineSnippet(group.uri, edit.range.start.line);
        lines.push(
          `  L${startLine}:${startCol}-L${endLine}:${endCol} -> "${edit.newText}"  | ${snippet}`,
        );
      }
    }
    lines.unshift(
      `Preview (read-only): ${totalEdits} edit(s) across ${grouped.length} file(s). Remember to also check src/**/*.astro with rg if this symbol is exported.`,
    );
    return lines.join("\n");
  }

  throw new Error(`Unknown tool: ${name}`);
}

/**
 * Find one `.ts` file under `src/` to prime the workspace project for workspace/symbol queries.
 * @param {string} workspaceRoot
 * @returns {string | null}
 */
function findSeedTypeScriptFile(workspaceRoot) {
  const stack = [path.join(workspaceRoot, "src")];
  while (stack.length > 0) {
    const dir = stack.pop();
    if (!dir || !fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile() && entry.name.endsWith(".ts")) {
        return full;
      }
    }
  }
  return null;
}

/**
 * Start the MCP stdio JSON-RPC loop.
 */
function startMcpServer() {
  const workspaceRoot = process.env.TS_LSP_WORKSPACE_ROOT
    ? path.resolve(process.env.TS_LSP_WORKSPACE_ROOT)
    : DEFAULT_WORKSPACE_ROOT;
  const client = new TsrsLspClient(workspaceRoot);

  function writeJsonRpc(msg) {
    process.stdout.write(`${JSON.stringify(msg)}\n`);
  }

  async function handleMessage(msg) {
    if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      return;
    }

    // Notifications (no id) require no response.
    if (msg.id === undefined || msg.id === null) {
      return;
    }

    try {
      if (msg.method === "initialize") {
        const requested = msg.params?.protocolVersion;
        const protocolVersion = SUPPORTED_MCP_VERSIONS.includes(requested)
          ? requested
          : SUPPORTED_MCP_VERSIONS[0];
        writeJsonRpc({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
          },
        });
        return;
      }

      if (msg.method === "ping") {
        writeJsonRpc({ jsonrpc: "2.0", id: msg.id, result: {} });
        return;
      }

      if (msg.method === "tools/list") {
        writeJsonRpc({
          jsonrpc: "2.0",
          id: msg.id,
          result: { tools: TOOLS },
        });
        return;
      }

      if (msg.method === "tools/call") {
        const toolName = msg.params?.name;
        const toolArgs = msg.params?.arguments ?? {};
        try {
          const text = await executeTool(client, toolName, toolArgs);
          writeJsonRpc({
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              content: [{ type: "text", text }],
              isError: false,
            },
          });
        } catch (toolErr) {
          const message = toolErr instanceof Error ? toolErr.message : String(toolErr);
          writeJsonRpc({
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              content: [{ type: "text", text: `Error: ${message}` }],
              isError: true,
            },
          });
        }
        return;
      }

      writeJsonRpc({
        jsonrpc: "2.0",
        id: msg.id,
        error: { code: -32601, message: `Method not found: ${msg.method}` },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      writeJsonRpc({
        jsonrpc: "2.0",
        id: msg.id,
        error: { code: -32603, message },
      });
    }
  }

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      writeJsonRpc({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
      return;
    }
    void handleMessage(parsed);
  });

  const shutdown = () => {
    client.dispose();
    process.exit(0);
  };
  rl.on("close", shutdown);
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

// Only start the stdio server when executed directly (not when imported in tests).
const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  startMcpServer();
}
