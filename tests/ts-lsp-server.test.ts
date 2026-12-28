import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  formatUriPath,
  getLanguageId,
  resolvePosition,
  resolveWorkspaceFile,
} from "../.agents/plugins/ts-lsp/server.mjs";

const REPO_ROOT = process.cwd();
const SERVER_PATH = path.join(REPO_ROOT, ".agents", "plugins", "ts-lsp", "server.mjs");

interface JsonRpcResponse {
  jsonrpc: string;
  id: number | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

class McpTestClient {
  private child;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (value: JsonRpcResponse) => void; reject: (reason: Error) => void }
  >();

  constructor() {
    this.child = spawn(process.execPath, [SERVER_PATH], {
      cwd: REPO_ROOT,
      env: { ...process.env, TS_LSP_WORKSPACE_ROOT: REPO_ROOT },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const rl = readline.createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const msg = JSON.parse(trimmed) as JsonRpcResponse;
      if (typeof msg.id === "number" && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        entry.resolve(msg);
      }
    });

    this.child.on("exit", () => {
      for (const entry of this.pending.values()) {
        entry.reject(new Error("MCP server exited before responding."));
      }
      this.pending.clear();
    });
  }

  request(method: string, params?: Record<string, unknown>): Promise<JsonRpcResponse> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  notify(method: string, params?: Record<string, unknown>): void {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  }

  async callTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ text: string; isError: boolean }> {
    const resp = await this.request("tools/call", { name, arguments: args });
    expect(resp.error).toBeUndefined();
    const result = resp.result as {
      content: Array<{ type: string; text: string }>;
      isError: boolean;
    };
    return { text: result.content[0]?.text ?? "", isError: Boolean(result.isError) };
  }

  close(): void {
    this.child.stdin.end();
    this.child.kill();
  }
}

describe("ts-lsp helpers", () => {
  it("resolves workspace files and blocks directory traversal", () => {
    const resolved = resolveWorkspaceFile(REPO_ROOT, "src/tools/registry.ts");
    expect(resolved).toBe(path.join(REPO_ROOT, "src", "tools", "registry.ts"));
    expect(() => resolveWorkspaceFile(REPO_ROOT, "../outside.ts")).toThrow(/escapes workspace/i);
    expect(() => resolveWorkspaceFile(REPO_ROOT, "src/does-not-exist.ts")).toThrow(
      /File not found/i,
    );
  });

  it("maps TS/JS extensions and rejects .astro files with guidance", () => {
    expect(getLanguageId("src/tools/storage.ts")).toBe("typescript");
    expect(getLanguageId("astro.config.mjs")).toBe("javascript");
    expect(() => getLanguageId("src/pages/index.astro")).toThrow(/Use rg for \.astro/i);
  });

  it("resolves 1-based lines and symbol names with +/-2 line tolerance", () => {
    const sample = [
      "const alpha = 1;",
      "export function computeTotal(items: number[]) {",
      "  return items.reduce((a, b) => a + b, 0);",
      "}",
    ].join("\n");

    expect(resolvePosition(sample, 2, { symbol: "computeTotal" })).toEqual({
      line: 1,
      character: 16,
    });
    // Tolerates +/-1 line drift
    expect(resolvePosition(sample, 3, { symbol: "computeTotal" })).toEqual({
      line: 1,
      character: 16,
    });
    expect(resolvePosition(sample, 2, { character: 8 })).toEqual({ line: 1, character: 7 });
    expect(() => resolvePosition(sample, 2, { symbol: "missingIdent" })).toThrow(/not found/i);
    expect(() => resolvePosition(sample, 0, { character: 1 })).toThrow(/positive 1-based/i);
  });

  it("formats workspace URIs as forward-slash relative paths", () => {
    const uri = new URL(
      `file:///${path.join(REPO_ROOT, "src", "tools", "registry.ts").replace(/\\/g, "/")}`,
    ).href;
    expect(formatUriPath(REPO_ROOT, uri)).toBe("src/tools/registry.ts");
  });
});

describe("ts-lsp MCP server integration (tsrs --lsp -stdio)", () => {
  let mcp: McpTestClient;

  beforeAll(async () => {
    mcp = new McpTestClient();
    const init = await mcp.request("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "vitest", version: "1.0.0" },
    });
    expect(init.error).toBeUndefined();
    expect(init.result?.serverInfo).toEqual({ name: "ts-lsp", version: "1.0.0" });
    mcp.notify("notifications/initialized", {});
  }, 20_000);

  afterAll(() => {
    mcp.close();
  });

  it("lists all 7 expected LSP tools", async () => {
    const resp = await mcp.request("tools/list");
    const tools = (resp.result?.tools ?? []) as Array<{ name: string }>;
    expect(tools.map((t) => t.name)).toEqual([
      "definition",
      "references",
      "hover",
      "document_symbols",
      "workspace_symbols",
      "diagnostics",
      "rename_preview",
    ]);
  });

  it("lists document symbols and pulls clean diagnostics", async () => {
    const symbols = await mcp.callTool("document_symbols", { path: "src/tools/registry.ts" });
    expect(symbols.isError).toBe(false);
    expect(symbols.text).toContain("TOOLS");
    expect(symbols.text).toContain("ToolEntry");

    const diag = await mcp.callTool("diagnostics", { paths: ["src/tools/registry.ts"] });
    expect(diag.isError).toBe(false);
    expect(diag.text).toContain("Clean: 0 diagnostics");
  }, 20_000);

  it("resolves workspace symbols, definitions, hover, references, and read-only rename preview", async () => {
    const ws = await mcp.callTool("workspace_symbols", { query: "createToolStore" });
    expect(ws.isError).toBe(false);
    expect(ws.text).toContain("createToolStore");
    expect(ws.text).toContain("src/tools/storage.ts");

    const storageLines = fs
      .readFileSync(path.join(REPO_ROOT, "src", "tools", "storage.ts"), "utf8")
      .split(/\r?\n/);
    const declLine =
      storageLines.findIndex((l) => l.includes("export function createToolStore")) + 1;
    expect(declLine).toBeGreaterThan(0);

    const hover = await mcp.callTool("hover", {
      path: "src/tools/storage.ts",
      line: declLine,
      symbol: "createToolStore",
    });
    expect(hover.isError).toBe(false);
    expect(hover.text).toContain("createToolStore");

    const refs = await mcp.callTool("references", {
      path: "src/tools/storage.ts",
      line: declLine,
      symbol: "createToolStore",
    });
    expect(refs.isError).toBe(false);
    expect(refs.text).toContain("src/tools/storage.ts");
    expect(refs.text).toContain("src/tools/bill-splitter/");

    const def = await mcp.callTool("definition", {
      path: "src/tools/storage.ts",
      line: declLine,
      symbol: "createToolStore",
    });
    expect(def.isError).toBe(false);
    expect(def.text).toContain(`src/tools/storage.ts:${declLine}:`);

    const rename = await mcp.callTool("rename_preview", {
      path: "src/tools/storage.ts",
      line: declLine,
      symbol: "createToolStore",
      new_name: "createPersistentToolStore",
    });
    expect(rename.isError).toBe(false);
    expect(rename.text).toContain("Preview (read-only):");
    expect(rename.text).toContain("createPersistentToolStore");
    expect(rename.text).toContain("src/tools/storage.ts");
  }, 20_000);

  it("returns actionable errors for .astro files and workspace escapes", async () => {
    const astroRes = await mcp.callTool("document_symbols", { path: "src/pages/index.astro" });
    expect(astroRes.isError).toBe(true);
    expect(astroRes.text).toMatch(/Use rg for \.astro/i);

    const escapeRes = await mcp.callTool("document_symbols", { path: "../../etc/passwd" });
    expect(escapeRes.isError).toBe(true);
    expect(escapeRes.text).toMatch(/escapes workspace/i);
  });
});
