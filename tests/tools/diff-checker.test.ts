import { describe, expect, test } from "vitest";
import {
  buildDisplayEntries,
  buildUnifiedItems,
  computeDiff,
  computeInlineDiff,
  type DiffOptions,
  findChangeHunks,
  findUnifiedChangeHunks,
  formatSqlText,
  isLikelyBinaryText,
  MAX_DIFF_CHARS,
  MAX_DIFF_LINES,
  SAMPLE_DIFF_JSON_LEFT,
  SAMPLE_DIFF_JSON_RIGHT,
  SAMPLE_DIFF_SQL_LEFT,
  SAMPLE_DIFF_SQL_RIGHT,
  stripSqlComments,
  toUnifiedPatch,
  tryFormatJsonText,
  validateDiffFile,
} from "../../src/tools/diff-checker/engine";

const BASE_OPTS: DiffOptions = {
  inputFormat: "text",
  formatJson: true,
  sortJsonKeys: true,
  normalizeSql: true,
  ignoreSqlComments: false,
  ignoreWhitespace: false,
  ignoreCase: false,
};

describe("diff-checker engine", () => {
  test("detects identical inputs and supports ignoreWhitespace & ignoreCase in text mode", () => {
    const identical = computeDiff("alpha\nbeta\ngamma", "alpha\nbeta\ngamma", BASE_OPTS);
    expect(identical.kind).toBe("ok");
    if (identical.kind !== "ok") return;
    expect(identical.stats).toMatchObject({
      added: 0,
      removed: 0,
      unchanged: 3,
      identical: true,
    });

    const relaxed = computeDiff("  Hello   World ", "hello world", {
      ...BASE_OPTS,
      ignoreWhitespace: true,
      ignoreCase: true,
    });
    expect(relaxed.kind === "ok" && relaxed.stats.identical).toBe(true);
  });

  test("pairs modified lines and highlights exact inline changed tokens", () => {
    const res = computeDiff("port: 3000\nenv: staging", "port: 8080\nenv: staging", BASE_OPTS);
    expect(res.kind).toBe("ok");
    if (res.kind !== "ok") return;

    expect(res.stats).toMatchObject({
      added: 1,
      removed: 1,
      unchanged: 1,
      identical: false,
    });
    expect(res.rows[0]?.kind).toBe("modify");
    expect(res.rows[0]?.leftSegments).toEqual([
      { kind: "equal", text: "port: " },
      { kind: "del", text: "3000" },
    ]);
    expect(res.rows[0]?.rightSegments).toEqual([
      { kind: "equal", text: "port: " },
      { kind: "add", text: "8080" },
    ]);

    const inline = computeInlineDiff("hello world", "hello astro");
    expect(inline.leftSegments.some((s) => s.kind === "del" && s.text === "world")).toBe(true);
    expect(inline.rightSegments.some((s) => s.kind === "add" && s.text === "astro")).toBe(true);
  });

  test("normalizes and recursively sorts JSON keys to eliminate key-order noise", () => {
    const rawDiff = computeDiff(SAMPLE_DIFF_JSON_LEFT, SAMPLE_DIFF_JSON_RIGHT, {
      ...BASE_OPTS,
      inputFormat: "json",
      formatJson: false,
      sortJsonKeys: false,
    });
    const sortedJsonDiff = computeDiff(SAMPLE_DIFF_JSON_LEFT, SAMPLE_DIFF_JSON_RIGHT, {
      ...BASE_OPTS,
      inputFormat: "json",
      formatJson: true,
      sortJsonKeys: true,
    });

    expect(rawDiff.kind).toBe("ok");
    expect(sortedJsonDiff.kind).toBe("ok");
    if (rawDiff.kind !== "ok" || sortedJsonDiff.kind !== "ok") return;

    expect(sortedJsonDiff.parseNotice).toEqual({ leftError: null, rightError: null });
    expect(sortedJsonDiff.stats.added + sortedJsonDiff.stats.removed).toBeLessThan(
      rawDiff.stats.added + rawDiff.stats.removed,
    );

    const sameDataDifferentOrder = computeDiff(
      '{"b":2,"a":{"y":1,"x":0}}',
      '{"a":{"x":0,"y":1},"b":2}',
      {
        ...BASE_OPTS,
        inputFormat: "json",
      },
    );
    expect(sameDataDifferentOrder.kind === "ok" && sameDataDifferentOrder.stats.identical).toBe(
      true,
    );

    const invalidSide = computeDiff("{bad json", '{"ok":true}', {
      ...BASE_OPTS,
      inputFormat: "json",
    });
    expect(invalidSide.kind).toBe("ok");
    if (invalidSide.kind === "ok") {
      expect(invalidSide.parseNotice.leftError).not.toBeNull();
      expect(invalidSide.parseNotice.rightError).toBeNull();
    }

    expect(tryFormatJsonText('{"b":1,"a":2}', true)).toEqual({
      ok: true,
      text: '{\n  "a": 2,\n  "b": 1\n}',
    });
  });

  test("normalizes SQL keywords & clauses and strips comments while preserving string literals", () => {
    const stripped = stripSqlComments(
      "-- header comment\nSELECT '-- not a comment' /* block */ FROM users;",
    );
    expect(stripped).toContain("'-- not a comment'");
    expect(stripped).not.toContain("header comment");
    expect(stripped).not.toContain("block");

    const formattedA = formatSqlText(
      "select id, 'select from' from users where active = true;",
      true,
    );
    const formattedB = formatSqlText(
      "-- note\nSELECT id, 'select from'\nFROM users\nWHERE active = TRUE;",
      true,
    );
    expect(formattedA).toBe(formattedB);
    expect(formattedA).toContain("'select from'");

    const sqlDiff = computeDiff(SAMPLE_DIFF_SQL_LEFT, SAMPLE_DIFF_SQL_RIGHT, {
      ...BASE_OPTS,
      inputFormat: "sql",
      normalizeSql: true,
      ignoreSqlComments: true,
    });
    expect(sqlDiff.kind).toBe("ok");
    if (sqlDiff.kind === "ok") {
      expect(sqlDiff.stats.unchanged).toBeGreaterThan(0);
      expect(sqlDiff.stats.added).toBeGreaterThan(0);
    }
  });

  test("diffs 100,000-line files with scattered edits accurately and fast via Patience+Myers", () => {
    const lineCount = 100_000;
    const leftArr = Array.from({ length: lineCount }, (_, i) => `record_${i}: value=${i}`);
    const rightArr = [...leftArr];
    rightArr[4] = "record_4: value=EDITED_TOP";
    rightArr[50_000] = "record_50000: value=EDITED_MID";
    rightArr[99_995] = "record_99995: value=EDITED_BOTTOM";

    const start = performance.now();
    const result = computeDiff(leftArr.join("\n"), rightArr.join("\n"), BASE_OPTS);
    const elapsedMs = performance.now() - start;

    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.stats).toMatchObject({
      added: 3,
      removed: 3,
      unchanged: 99_997,
      identical: false,
      totalRows: 100_000,
    });
    expect(elapsedMs).toBeLessThan(1_500);
  });

  test("rejects inputs exceeding MAX_DIFF_LINES cleanly without running diff", () => {
    const tooManyLines = "\n".repeat(MAX_DIFF_LINES);
    const result = computeDiff(tooManyLines, "ok", BASE_OPTS);
    expect(result.kind).toBe("limit-exceeded");
    if (result.kind === "limit-exceeded") {
      expect(result.error.side).toBe("left");
      expect(result.error.message).toContain("200,000");
    }
  });

  test("collapses unchanged stretches, expands individual hunks, and flattens unified view", () => {
    const lines = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
    const modified = [...lines];
    modified[10] = "line 11 EDITED";

    const diff = computeDiff(lines.join("\n"), modified.join("\n"), BASE_OPTS);
    expect(diff.kind).toBe("ok");
    if (diff.kind !== "ok") return;

    const collapsed = buildDisplayEntries(diff.rows, true, 2);
    const collapsedHunks = collapsed.filter((e) => e.type === "collapsed");
    expect(collapsedHunks.length).toBeGreaterThan(0);

    const firstKey = collapsedHunks[0]?.hunkKey ?? "";
    const expanded = buildDisplayEntries(diff.rows, true, 2, new Set([firstKey]));
    expect(expanded.length).toBeGreaterThan(collapsed.length);

    const unified = buildUnifiedItems(collapsed);
    expect(unified.some((u) => u.type === "collapsed")).toBe(true);

    const patch = toUnifiedPatch(diff.rows);
    expect(patch).toContain("- line 11");
    expect(patch).toContain("+ line 11 EDITED");

    const labeledPatch = toUnifiedPatch(diff.rows, { left: "old.txt", right: "new.txt" });
    expect(labeledPatch.startsWith("--- a/old.txt\n+++ b/new.txt\n")).toBe(true);
  });

  test("handles 40,009-line adversarial inputs with 10 large unanchored gaps quickly without stalling", () => {
    const leftLines: string[] = [];
    const rightLines: string[] = [];
    const gaps = 10;
    const gapSize = 4_000;

    for (let g = 0; g < gaps; g += 1) {
      if (g > 0) {
        const anchor = `=== UNIQUE_ANCHOR_${g} ===`;
        leftLines.push(anchor);
        rightLines.push(anchor);
      }
      for (let i = 0; i < gapSize; i += 1) {
        // Repeated non-unique lines across gaps so Patience cannot anchor inside each 4,000-line gap
        leftLines.push(`left_block_line_${i}`);
        rightLines.push(`right_block_line_${i}`);
      }
    }

    expect(leftLines).toHaveLength(40_009);
    const start = performance.now();
    const result = computeDiff(leftLines.join("\n"), rightLines.join("\n"), BASE_OPTS);
    const elapsedMs = performance.now() - start;

    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.stats.unchanged).toBe(9);
    expect(result.stats.added).toBe(40_000);
    expect(result.stats.removed).toBe(40_000);
    // Linear-space Myers + global work budget prevents multi-second stall and 640 MiB allocation
    expect(elapsedMs).toBeLessThan(500);
  });

  test("locates change hunk start indices and validates uploaded files", () => {
    const res = computeDiff("a\nb\nc\nd\ne\nf", "a\nB\nc\nd\nE\nF", BASE_OPTS);
    expect(res.kind).toBe("ok");
    if (res.kind !== "ok") return;

    const entries = buildDisplayEntries(res.rows, false);
    expect(findChangeHunks(entries)).toEqual([1, 4]);

    const unified = buildUnifiedItems(entries);
    const unifiedHunks = findUnifiedChangeHunks(unified);
    expect(unifiedHunks).toHaveLength(2);
    expect(unifiedHunks[0]).toBe(1);

    expect(validateDiffFile(1024, "text/plain")).toBeNull();
    expect(validateDiffFile(MAX_DIFF_CHARS + 1, "text/plain")).toContain("10 MB");
    expect(validateDiffFile(1024, "image/png")).toContain("Binary files");
    expect(isLikelyBinaryText("normal utf8 text")).toBe(false);
    expect(isLikelyBinaryText("abc\0def")).toBe(true);
  });
});
