import { describe, expect, test } from "vitest";
import {
  formatJsonInput,
  SAMPLE_JSON,
  unescapeJsonString,
} from "../../src/tools/json-formatter/engine";

describe("json-formatter engine", () => {
  test("returns empty for blank input", () => {
    expect(formatJsonInput("   \n\t ", { indent: "2", sortKeys: false })).toEqual({
      kind: "empty",
    });
  });

  test("pretty-prints with 2 spaces, 4 spaces, tab, and minify", () => {
    const raw = '{"b":1,"a":[true,null]}';

    const two = formatJsonInput(raw, { indent: "2", sortKeys: false });
    expect(two.kind).toBe("valid");
    if (two.kind !== "valid") return;
    expect(two.formatted).toBe('{\n  "b": 1,\n  "a": [\n    true,\n    null\n  ]\n}');
    expect(two.stats).toMatchObject({
      rootType: "Object (2 keys)",
      keyCount: 2,
      maxDepth: 2,
      canUnescape: false,
    });

    const four = formatJsonInput(raw, { indent: "4", sortKeys: false });
    expect(four.kind === "valid" && four.formatted.includes('    "b": 1')).toBe(true);

    const tab = formatJsonInput(raw, { indent: "tab", sortKeys: false });
    expect(tab.kind === "valid" && tab.formatted.includes('\t"b": 1')).toBe(true);

    const min = formatJsonInput(two.formatted, { indent: "minify", sortKeys: false });
    expect(min.kind === "valid" && min.formatted).toBe(raw);
  });

  test("sorts object keys recursively while preserving array element order", () => {
    const raw = '{"z":1,"a":{"d":4,"b":2},"list":[{"y":2,"x":1},{"b":2,"a":1}]}';
    const result = formatJsonInput(raw, { indent: "minify", sortKeys: true });

    expect(result.kind).toBe("valid");
    if (result.kind !== "valid") return;
    expect(result.formatted).toBe('{"a":{"b":2,"d":4},"list":[{"x":1,"y":2},{"a":1,"b":2}],"z":1}');
  });

  test("detects and unescapes double-encoded JSON log strings", () => {
    const escaped = JSON.stringify('{"event":"deploy","ok":true}');
    const formatted = formatJsonInput(escaped, { indent: "2", sortKeys: false });
    expect(formatted.kind).toBe("valid");
    if (formatted.kind === "valid") {
      expect(formatted.stats.canUnescape).toBe(true);
    }

    const unwrapped = unescapeJsonString(escaped);
    expect(unwrapped).toBe('{\n  "event": "deploy",\n  "ok": true\n}');

    expect(unescapeJsonString('{"already":"object"}')).toBeNull();
    expect(unescapeJsonString('"just a plain string"')).toBeNull();
  });

  test("reports syntax errors with line/column when available", () => {
    const broken = '{\n  "ok": true,\n  "bad": ,\n}';
    const result = formatJsonInput(broken, { indent: "2", sortKeys: false });

    expect(result.kind).toBe("error");
    if (result.kind !== "error") return;
    expect(result.message.length).toBeGreaterThan(0);
    if (result.line !== null) {
      expect(result.line).toBe(3);
    }
  });

  test("formats SAMPLE_JSON cleanly", () => {
    const res = formatJsonInput(SAMPLE_JSON, { indent: "2", sortKeys: false });
    expect(res.kind).toBe("valid");
    if (res.kind !== "valid") return;
    expect(res.stats.rootType).toBe("Object (7 keys)");
    expect(res.stats.keyCount).toBe(13);
  });
});
