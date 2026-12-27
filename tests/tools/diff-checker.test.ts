import { describe, expect, test } from "vitest";
import {
  buildDisplayEntries,
  computeDiff,
  computeInlineDiff,
  SAMPLE_DIFF_LEFT,
  SAMPLE_DIFF_RIGHT,
  toUnifiedPatch,
  tryFormatJsonText,
} from "../../src/tools/diff-checker/engine";

describe("diff-checker engine", () => {
  test("detects identical inputs with zero additions or removals", () => {
    const res = computeDiff("alpha\nbeta\ngamma", "alpha\nbeta\ngamma", {
      formatJson: false,
      sortJsonKeys: false,
      ignoreWhitespace: false,
    });
    expect(res.stats).toEqual({
      added: 0,
      removed: 0,
      unchanged: 3,
      identical: true,
    });
  });

  test("pairs modified lines and highlights exact inline changed tokens", () => {
    const res = computeDiff("port: 3000\nenv: staging", "port: 8080\nenv: staging", {
      formatJson: false,
      sortJsonKeys: false,
      ignoreWhitespace: false,
    });

    expect(res.stats).toEqual({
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
    const rawDiff = computeDiff(SAMPLE_DIFF_LEFT, SAMPLE_DIFF_RIGHT, {
      formatJson: false,
      sortJsonKeys: false,
      ignoreWhitespace: false,
    });
    const sortedJsonDiff = computeDiff(SAMPLE_DIFF_LEFT, SAMPLE_DIFF_RIGHT, {
      formatJson: true,
      sortJsonKeys: true,
      ignoreWhitespace: false,
    });

    expect(sortedJsonDiff.jsonNotice).toEqual({ leftError: null, rightError: null });
    expect(sortedJsonDiff.stats.added + sortedJsonDiff.stats.removed).toBeLessThan(
      rawDiff.stats.added + rawDiff.stats.removed,
    );

    const sameDataDifferentOrder = computeDiff(
      '{"b":2,"a":{"y":1,"x":0}}',
      '{"a":{"x":0,"y":1},"b":2}',
      {
        formatJson: true,
        sortJsonKeys: true,
        ignoreWhitespace: false,
      },
    );
    expect(sameDataDifferentOrder.stats.identical).toBe(true);
  });

  test("reports JSON parse notices per side and falls back to raw text comparison", () => {
    const res = computeDiff("{bad json", '{"ok":true}', {
      formatJson: true,
      sortJsonKeys: true,
      ignoreWhitespace: false,
    });
    expect(res.jsonNotice.leftError).not.toBeNull();
    expect(res.jsonNotice.rightError).toBeNull();
    expect(res.rows.length).toBeGreaterThan(0);

    expect(tryFormatJsonText('{"b":1,"a":2}', true)).toEqual({
      ok: true,
      text: '{\n  "a": 2,\n  "b": 1\n}',
    });
  });

  test("ignores whitespace differences when ignoreWhitespace is enabled", () => {
    const res = computeDiff("  foo   bar  \nbaz", "foo bar\nbaz", {
      formatJson: false,
      sortJsonKeys: false,
      ignoreWhitespace: true,
    });
    expect(res.stats.identical).toBe(true);
  });

  test("collapses long unchanged spans in changesOnly mode and serializes unified patch", () => {
    const lines = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
    const modified = [...lines];
    modified[10] = "line 11 EDITED";

    const diff = computeDiff(lines.join("\n"), modified.join("\n"), {
      formatJson: false,
      sortJsonKeys: false,
      ignoreWhitespace: false,
    });

    const entries = buildDisplayEntries(diff.rows, true, 2);
    expect(entries.some((e) => e.type === "collapsed")).toBe(true);
    expect(entries.length).toBeLessThan(diff.rows.length);

    const patch = toUnifiedPatch(diff.rows);
    expect(patch).toContain("- line 11");
    expect(patch).toContain("+ line 11 EDITED");
  });
});
