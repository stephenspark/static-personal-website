import { describe, expect, it } from "vitest";
import {
  buildCurlSnippet,
  formatByteSize,
  MAX_SPEC_BYTES,
  measureOperationRenderCost,
  parseOpenApiSpec,
  resolveJsonPointer,
  validateSpecFile,
} from "../../src/tools/openapi-viewer/engine";
import { SAMPLE_OPENAPI_JSON } from "../../src/tools/openapi-viewer/sample";

describe("openapi-viewer engine", () => {
  it("parses the bundled OpenAPI 3.1 sample cleanly with resolved $refs and zero diagnostics", () => {
    const result = parseOpenApiSpec(SAMPLE_OPENAPI_JSON);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.doc.title).toBe("Trail Notes API");
    expect(result.doc.version).toBe("1.4.0");
    expect(result.doc.openapiVersion).toBe("3.1.0");
    expect(result.doc.servers).toHaveLength(2);
    expect(result.doc.securitySchemes).toHaveLength(1);
    expect(result.doc.operations).toHaveLength(4);
    expect(result.doc.tags.map((t) => t.name)).toEqual(["Trails", "Reports"]);
    expect(result.doc.diagnostics).toEqual([]);

    const createReport = result.doc.operations.find((op) => op.operationId === "createTripReport");
    expect(createReport?.requestBody?.required).toBe(true);
    const bodyContent = createReport?.requestBody?.contents[0];
    expect(bodyContent?.schema?.refName).toBe("CreateTripReport");
    expect(bodyContent?.schema?.properties.map((p) => p.name)).toEqual([
      "trailId",
      "summary",
      "hikedOn",
    ]);
    expect(bodyContent?.sampleJson).toContain('"trailId"');

    const deleteReport = result.doc.operations.find((op) => op.operationId === "deleteTripReport");
    expect(deleteReport?.deprecated).toBe(true);
  });

  it("formats byte sizes cleanly", () => {
    expect(formatByteSize(512)).toBe("512 B");
    expect(formatByteSize(2048)).toBe("2.0 KB");
    expect(formatByteSize(2 * 1024 * 1024)).toBe("2.00 MB");
  });

  it("rejects empty input, invalid JSON, non-objects, oversize payloads, and Swagger 2.0", () => {
    expect(parseOpenApiSpec("   ")).toMatchObject({ ok: false });
    expect(parseOpenApiSpec("{bad")).toMatchObject({
      ok: false,
      error: expect.stringContaining("Invalid JSON"),
    });
    expect(parseOpenApiSpec("[]")).toMatchObject({
      ok: false,
      error: expect.stringContaining("object"),
    });
    expect(
      parseOpenApiSpec(
        JSON.stringify({ swagger: "2.0", info: { title: "Legacy", version: "1.0" }, paths: {} }),
      ),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("Swagger 2.0"),
    });
    expect(parseOpenApiSpec(JSON.stringify({ info: { title: "No version" } }))).toMatchObject({
      ok: false,
      error: expect.stringContaining('"openapi"'),
    });

    const oversize = "x".repeat(MAX_SPEC_BYTES + 1);
    expect(parseOpenApiSpec(oversize)).toMatchObject({
      ok: false,
      error: expect.stringContaining("5 MB"),
    });
  });

  it("validates uploaded spec files by size and type", () => {
    expect(validateSpecFile({ name: "api.json", size: 1024, type: "application/json" })).toBeNull();
    expect(validateSpecFile({ name: "api.yaml", size: 1024, type: "application/yaml" })).toContain(
      "YAML",
    );
    expect(validateSpecFile({ name: "big.json", size: MAX_SPEC_BYTES + 1, type: "" })).toContain(
      "5 MB",
    );
    expect(validateSpecFile({ name: "notes.pdf", size: 100, type: "application/pdf" })).toContain(
      "Unsupported",
    );
    expect(
      validateSpecFile({ name: `${"a".repeat(2_000)}.bin`, size: 100, type: "x".repeat(2_000) })!
        .length,
    ).toBeLessThanOrEqual(600);
    expect(validateSpecFile({ name: `${"b".repeat(2_000)}.bin`, size: 100, type: "" })).toBeNull();
  });

  it("resolves RFC 6901 local pointers safely and blocks prototype traversal and external refs", () => {
    const doc = {
      components: {
        schemas: {
          "a/b~c": { type: "string" },
        },
      },
      arr: ["zero", "one"],
    };

    expect(resolveJsonPointer(doc, "#/components/schemas/a~1b~0c")).toEqual({
      ok: true,
      value: { type: "string" },
    });
    expect(resolveJsonPointer(doc, "#/arr/1")).toEqual({ ok: true, value: "one" });
    expect(resolveJsonPointer(doc, "#/arr/notanindex")).toEqual({ ok: false, reason: "missing" });
    expect(resolveJsonPointer(doc, "#/__proto__/polluted")).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(resolveJsonPointer(doc, "#/constructor/prototype")).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(resolveJsonPointer(doc, "https://evil.example/spec.json#/foo")).toEqual({
      ok: false,
      reason: "external",
    });
    expect(resolveJsonPointer(doc, "./other.json")).toEqual({
      ok: false,
      reason: "external",
    });
    expect(resolveJsonPointer(doc, "#")).toEqual({ ok: true, value: doc });
    let deepDoc: Record<string, unknown> = {};
    for (let i = 0; i < 135; i += 1) deepDoc = { a: deepDoc };
    expect(resolveJsonPointer(deepDoc, `#/${"a/".repeat(127)}a`).ok).toBe(true);
    expect(resolveJsonPointer(deepDoc, `#/${"a/".repeat(128)}a`)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("supports OpenAPI 3.1 type arrays, boolean schemas (inline + $ref siblings), $ref properties/required merge, chained $refs, allOf/oneOf/anyOf, and $ref examples", () => {
    const spec = JSON.stringify({
      openapi: "3.1.0",
      info: { title: "OAS 3.1 API", version: "2.0.0" },
      components: {
        schemas: {
          AllowAll: true,
          DenyAll: false,
          Base: {
            type: "object",
            required: ["id"],
            properties: { id: { type: "string", format: "uuid" } },
          },
          Extended: {
            $ref: "#/components/schemas/Base",
            required: ["label"],
            properties: { label: { type: "string" } },
          },
          Alias: { $ref: "#/components/schemas/Base" },
          Composed: {
            allOf: [{ $ref: "#/components/schemas/Alias" }],
            properties: {
              name: { type: ["string", "null"] },
              choice: { oneOf: [{ const: "alpha" }, { type: "integer" }] },
              anything: { anyOf: [{ type: "boolean" }] },
              allowed: {
                $ref: "#/components/schemas/AllowAll",
                enum: ["yes", "no"],
                default: "yes",
              },
              denied: { $ref: "#/components/schemas/DenyAll" },
              inlineTrue: true,
              inlineFalse: false,
              extended: { $ref: "#/components/schemas/Extended" },
            },
          },
        },
        examples: {
          SampleComposed: {
            value: { id: "abc-123", name: "hello" },
          },
        },
      },
      paths: {
        "/things": {
          post: {
            requestBody: {
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/Composed",
                    description: "Sibling description preserved",
                  },
                },
              },
            },
            responses: {
              "200": {
                description: "OK",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/Composed" },
                    examples: {
                      first: { $ref: "#/components/examples/SampleComposed" },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    const result = parseOpenApiSpec(spec);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.doc.diagnostics).toEqual([]);
    const op = result.doc.operations[0];
    const reqMedia = op?.requestBody?.contents[0];
    expect(reqMedia?.schema?.description).toBe("Sibling description preserved");
    expect(reqMedia?.sampleJson).toContain('"id": "00000000-0000-4000-8000-000000000000"');
    expect(reqMedia?.sampleJson).toContain('"name": "string"');
    expect(reqMedia?.sampleJson).toContain('"choice": "alpha"');
    expect(reqMedia?.sampleJson).toContain('"allowed": "yes"');

    const resMedia = op?.responses[0]?.contents[0];
    expect(resMedia?.sampleJson).toContain('"id": "abc-123"');
    const allowedProp = resMedia?.schema?.properties.find((p) => p.name === "allowed");
    expect(allowedProp?.typeLabel).toContain("any");
    expect(allowedProp?.enumValues).toEqual(["yes", "no"]);
    expect(allowedProp?.defaultValue).toBe("yes");
    expect(resMedia?.schema?.properties.find((p) => p.name === "denied")?.typeLabel).toContain(
      "never",
    );
    expect(resMedia?.schema?.properties.find((p) => p.name === "inlineTrue")?.typeLabel).toBe(
      "any",
    );
    expect(resMedia?.schema?.properties.find((p) => p.name === "inlineFalse")?.typeLabel).toBe(
      "never",
    );
    const extendedProp = resMedia?.schema?.properties.find((p) => p.name === "extended");
    expect(extendedProp?.properties.map((p) => [p.name, p.required])).toEqual([
      ["id", true],
      ["label", true],
    ]);
    expect(resMedia?.schema?.properties.find((p) => p.name === "name")?.typeLabel).toBe(
      "string | null",
    );
  });

  it("handles circular $refs, deep 35-hop $ref chains hitting MAX_REF_DEPTH, non-object $refs, and external $refs without throwing", () => {
    const schemas: Record<string, unknown> = {
      NotAnObject: "oops",
      Node: {
        type: "object",
        properties: {
          id: { type: "string" },
          parent: { $ref: "#/components/schemas/Node" },
          ext: { $ref: "https://example.com/shared.json#/Thing" },
          missing: { $ref: "#/components/schemas/DoesNotExist" },
          bad: { $ref: "#/components/schemas/NotAnObject" },
          deep: { $ref: "#/components/schemas/Hop0" },
        },
      },
    };
    for (let i = 0; i < 35; i += 1) {
      schemas[`Hop${i}`] =
        i < 34 ? { $ref: `#/components/schemas/Hop${i + 1}` } : { type: "string" };
    }

    const spec = JSON.stringify({
      openapi: "3.0.3",
      info: { title: "Graph API", version: "1.0.0" },
      components: { schemas },
      paths: {
        "/nodes/{id}": {
          get: {
            parameters: [{ name: "id", in: "path", schema: { type: "string" } }],
            responses: {
              "200": {
                description: "OK",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/Node" },
                  },
                },
              },
            },
          },
        },
      },
    });

    const result = parseOpenApiSpec(spec);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const schema = result.doc.operations[0]?.responses[0]?.contents[0]?.schema;
    expect(schema?.properties.find((p) => p.name === "parent")?.circular).toBe(true);
    expect(schema?.properties.find((p) => p.name === "deep")?.circular).toBe(true);
    expect(schema?.properties.find((p) => p.name === "ext")?.externalRef).toBe(
      "https://example.com/shared.json#/Thing",
    );
    expect(schema?.properties.find((p) => p.name === "missing")?.unresolvedRef).toBe(
      "#/components/schemas/DoesNotExist",
    );
    expect(schema?.properties.find((p) => p.name === "bad")?.unresolvedRef).toBe(
      "#/components/schemas/NotAnObject",
    );
    expect(result.doc.diagnostics.some((d) => d.message.includes("not fetched"))).toBe(true);
    expect(result.doc.diagnostics.some((d) => d.message.includes("Unresolved $ref"))).toBe(true);
    expect(result.doc.diagnostics.some((d) => d.message.includes('"required": true'))).toBe(true);
  });

  it("allows OpenAPI 3.1 specs without paths when components or webhooks exist, and flags missing paths on 3.0", () => {
    const oas31 = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Components Only", version: "1.0.0" },
        components: { schemas: { Thing: { type: "string" } } },
      }),
    );
    expect(oas31.ok).toBe(true);
    if (oas31.ok) {
      expect(oas31.doc.diagnostics).toEqual([]);
    }

    const oas30 = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.0.3",
        info: { title: "Missing Paths", version: "1.0.0" },
        components: { schemas: { Thing: { type: "string" } } },
      }),
    );
    expect(oas30.ok).toBe(true);
    if (oas30.ok) {
      expect(oas30.doc.diagnostics.some((d) => d.path === "paths")).toBe(true);
    }
  });

  it("deduplicates and caps op.tags, separates cardsTruncated from operationsTruncated, and enforces DoS budgets", () => {
    // 1. Duplicate tags & >20 distinct tags capped at MAX_TAGS_PER_OP = 20
    const dupTagSpec = JSON.stringify({
      openapi: "3.1.0",
      info: { title: "Tag Flood", version: "1.0.0" },
      paths: {
        "/spam": {
          get: {
            tags: Array.from({ length: 500 }, () => "dup"),
            responses: { "200": { description: "ok" } },
          },
        },
        "/many-tags": {
          get: {
            tags: Array.from({ length: 30 }, (_, i) => `t${i}`),
            responses: { "200": { description: "ok" } },
          },
        },
      },
    });
    const dupResult = parseOpenApiSpec(dupTagSpec);
    expect(dupResult.ok).toBe(true);
    if (dupResult.ok) {
      expect(dupResult.doc.operations.find((o) => o.path === "/spam")?.tags).toEqual(["dup"]);
      expect(dupResult.doc.operations.find((o) => o.path === "/many-tags")?.tags).toHaveLength(20);
    }

    // 2. MAX_GROUPED_CARDS sets cardsTruncated without falsely marking operationsTruncated
    const cardFloodPaths: Record<string, unknown> = {};
    const twentyTags = Array.from({ length: 20 }, (_, i) => `g${i}`);
    for (let i = 0; i < 80; i += 1) {
      cardFloodPaths[`/c/${i}`] = {
        get: { tags: twentyTags, responses: { "200": { description: "ok" } } },
      };
    }
    const cardFloodRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Card Flood", version: "1.0.0" },
        paths: cardFloodPaths,
      }),
    );
    expect(cardFloodRes.ok).toBe(true);
    if (cardFloodRes.ok) {
      expect(cardFloodRes.doc.operations).toHaveLength(80);
      expect(cardFloodRes.doc.operationsTruncated).toBe(false);
      expect(cardFloodRes.doc.cardsTruncated).toBe(true);
    }

    // 3. Spec-wide schema node budget keeps ancestor truncated=false with a trailing truncated child
    const wideProps: Record<string, { type: string }> = {};
    for (let i = 0; i < 60; i += 1) wideProps[`p${i}`] = { type: "string" };
    const manyOps: Record<string, unknown> = {};
    for (let i = 0; i < 40; i += 1) {
      manyOps[`/op/${i}`] = {
        get: {
          responses: {
            "200": {
              description: "ok",
              content: {
                "application/json": { schema: { type: "object", properties: wideProps } },
              },
            },
          },
        },
      };
    }
    const budgetResult = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Budget", version: "1.0.0" },
        paths: manyOps,
      }),
    );
    expect(budgetResult.ok).toBe(true);
    if (budgetResult.ok) {
      const schemas = budgetResult.doc.operations
        .map((op) => op.responses[0]?.contents[0]?.schema)
        .filter((s): s is NonNullable<typeof s> => Boolean(s));
      const midBoundary = schemas.find(
        (s) => !s.truncated && s.properties.some((p) => p.truncated),
      );
      expect(midBoundary).toBeDefined();
    }

    // 4. operationsTruncated is false at 1,000 + {} and true at 1,001
    const exact1000: Record<string, unknown> = {};
    for (let i = 0; i < 1_000; i += 1) {
      exact1000[`/p/${i}`] = { get: { responses: { "200": { description: "ok" } } } };
    }
    exact1000["/empty"] = {};
    const exactRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Exact", version: "1.0.0" },
        paths: exact1000,
      }),
    );
    expect(exactRes.ok).toBe(true);
    if (exactRes.ok) {
      expect(exactRes.doc.operations).toHaveLength(1_000);
      expect(exactRes.doc.operationsTruncated).toBe(false);
    }

    exact1000["/p/1000"] = { get: { responses: { "200": { description: "ok" } } } };
    const overRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Over", version: "1.0.0" },
        paths: exact1000,
      }),
    );
    expect(overRes.ok).toBe(true);
    if (overRes.ok) {
      expect(overRes.doc.operations).toHaveLength(1_000);
      expect(overRes.doc.operationsTruncated).toBe(true);
    }

    // 5. Large primitive string examples & oversized object examples truncate/skip cleanly
    const bigSampleRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Big Sample", version: "1.0.0" },
        paths: {
          "/big-str": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: { "application/json": { example: "a".repeat(60_000) } },
                },
              },
            },
          },
          "/big-obj": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": {
                      schema: {
                        type: "object",
                        example: Object.fromEntries(
                          Array.from({ length: 600 }, (_, i) => [`k${i}`, i]),
                        ),
                      },
                      example: Object.fromEntries(
                        Array.from({ length: 600 }, (_, i) => [`k${i}`, i]),
                      ),
                    },
                  },
                },
              },
            },
          },
        },
      }),
    );
    expect(bigSampleRes.ok).toBe(true);
    if (bigSampleRes.ok) {
      const strSample = bigSampleRes.doc.operations[0]?.responses[0]?.contents[0]?.sampleJson;
      expect(strSample).toContain("... (truncated)");
      expect(strSample!.length).toBeLessThan(25_000);
      const objMedia = bigSampleRes.doc.operations[1]?.responses[0]?.contents[0];
      expect(objMedia?.schema?.exampleValue).toBe("{...}");
      expect(objMedia?.sampleJson).toBeNull();
    }

    // 6. Diagnostics cap stops at 200 (spread across paths to stay within MAX_PATH_ITEM_KEY_SCAN)
    const badPaths: Record<string, unknown> = {};
    for (let i = 0; i < 250; i += 1) {
      badPaths[`/x/${i}`] = { badmethod: {} };
    }
    const diagRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Diag Cap", version: "1.0.0" },
        paths: badPaths,
      }),
    );
    expect(diagRes.ok).toBe(true);
    if (diagRes.ok) {
      expect(diagRes.doc.diagnostics).toHaveLength(200);
      expect(diagRes.doc.diagnosticsTruncated).toBe(true);
    }
  });

  it("reports structural warnings for duplicate operationId, missing path param, and invalid methods", () => {
    const spec = JSON.stringify({
      openapi: "3.1.0",
      info: { title: "Warn API", version: "0.1.0" },
      paths: {
        "/items/{itemId}": {
          get: {
            operationId: "dupOp",
            responses: { "200": { description: "ok" } },
          },
          post: {
            operationId: "dupOp",
            responses: { "201": { description: "created" } },
          },
          bogus: {},
        },
      },
    });

    const result = parseOpenApiSpec(spec);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const messages = result.doc.diagnostics.map((d) => d.message);
    expect(messages.some((m) => m.includes('Duplicate operationId "dupOp"'))).toBe(true);
    expect(messages.some((m) => m.includes('"{itemId}"'))).toBe(true);
    expect(messages.some((m) => m.includes('unrecognized HTTP method "bogus"'))).toBe(true);
  });

  it("substitutes server variables defaults and guards against template expansion OOM", () => {
    const result = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Var API", version: "1.0.0" },
        servers: [
          {
            url: "https://{env}.example.com/{base}",
            variables: {
              env: { default: "api" },
              base: { default: "v2" },
            },
          },
          {
            url: `https://${"{a}".repeat(100)}`,
            variables: { a: { default: "A".repeat(400) } },
          },
          {
            url: "https://{big}.example.com",
            variables: { big: { default: "A".repeat(600) } },
          },
          {
            url: `https://${"x".repeat(2_200)}/{env}`,
            variables: { env: { default: "api" } },
          },
        ],
        paths: {},
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.servers[0]?.url).toBe("https://api.example.com/v2");
    expect(result.doc.servers[1]?.url).toContain("{a}");
    expect(result.doc.servers[2]?.url).toContain("{big}");
    expect(result.doc.servers[3]?.url.length).toBeLessThanOrEqual(2_048);
    expect(result.doc.servers[3]?.url.endsWith("… (truncated)")).toBe(true);
    expect(
      result.doc.diagnostics.some((d) =>
        d.message.includes('Server variable "big" default exceeded 512'),
      ),
    ).toBe(true);
    expect(
      result.doc.diagnostics.some((d) => d.message.includes("Expanded server URL exceeded 2048")),
    ).toBe(true);
    expect(result.doc.diagnostics.some((d) => d.message.includes("Server URL exceeded 2048"))).toBe(
      true,
    );
  });

  it("enforces ReDoS, media/sample/tag/path caps, non-schema $ref isolation, and memoized parameter chains", () => {
    // 1. TEMPLATE_PARAM_RE does not backtrack quadratically on repeated "{"
    const redosRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "ReDoS", version: "1.0.0" },
        servers: [
          {
            url: `${"{".repeat(40_000)}/}`,
            variables: { a: { default: "x" } },
          },
        ],
        paths: {
          [`/${"{".repeat(40_000)}/}`]: {
            get: { responses: { "200": { description: "ok" } } },
          },
        },
      }),
    );
    expect(redosRes.ok).toBe(true);
    if (redosRes.ok) {
      expect(redosRes.doc.operations).toHaveLength(1);
    }

    // 2. MAX_TOTAL_MEDIA_CONTENTS warning & MAX_SERIALIZED_SAMPLES cap (500)
    const manyMediaPaths: Record<string, unknown> = {};
    const tenMedia = Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [`application/vnd.t${i}+json`, { example: { idx: i } }]),
    );
    for (let i = 0; i < 210; i += 1) {
      manyMediaPaths[`/m/${i}`] = {
        get: { responses: { "200": { description: "ok", content: tenMedia } } },
      };
    }
    const mediaRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Media Cap", version: "1.0.0" },
        paths: manyMediaPaths,
      }),
    );
    expect(mediaRes.ok).toBe(true);
    if (mediaRes.ok) {
      expect(
        mediaRes.doc.diagnostics.some((d) =>
          d.message.includes("Media content limit (2000) reached"),
        ),
      ).toBe(true);
    }

    const sampleCapPaths: Record<string, unknown> = {};
    for (let i = 0; i < 510; i += 1) {
      sampleCapPaths[`/s/${i}`] = {
        get: {
          responses: {
            "200": {
              description: "ok",
              content: { "application/json": { example: { n: i } } },
            },
          },
        },
      };
    }
    const sampleCapRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Sample Cap", version: "1.0.0" },
        paths: sampleCapPaths,
      }),
    );
    expect(sampleCapRes.ok).toBe(true);
    if (sampleCapRes.ok) {
      const nonNullSamples = sampleCapRes.doc.operations.filter(
        (op) => op.responses[0]?.contents[0]?.sampleJson !== null,
      ).length;
      expect(nonNullSamples).toBe(500);
    }

    // 3. MAX_OP_TAG_SCAN drops distinct tags past index 199
    const scanRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Tag Scan", version: "1.0.0" },
        paths: {
          "/scan": {
            get: {
              tags: [...Array.from({ length: 205 }, () => "dup"), "after-cap"],
              responses: { "200": { description: "ok" } },
            },
          },
        },
      }),
    );
    expect(scanRes.ok).toBe(true);
    if (scanRes.ok) {
      expect(scanRes.doc.operations[0]?.tags).toEqual(["dup"]);
    }

    // 4. Non-schema $ref skips sibling merging; prose fields and diagnostic fields are bounded
    const nonSchemaRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "T".repeat(700), version: "1.0.0" },
        components: {
          parameters: {
            Shared: {
              name: "id",
              in: "query",
              description: "D".repeat(10_000),
              schema: { type: "string" },
            },
          },
        },
        paths: {
          "/ref-param": {
            get: {
              summary: "S".repeat(800),
              description: "P".repeat(10_000),
              parameters: [
                {
                  $ref: "#/components/parameters/Shared",
                  description: "sibling should be ignored",
                },
              ],
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": {
                      schema: { $ref: `https://evil.example/${"a".repeat(1_000)}` },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    );
    expect(nonSchemaRes.ok).toBe(true);
    if (nonSchemaRes.ok) {
      expect(nonSchemaRes.doc.title.length).toBeLessThanOrEqual(512);
      const op = nonSchemaRes.doc.operations[0];
      expect(op?.summary?.length).toBeLessThanOrEqual(512);
      expect(op?.description?.length).toBeLessThanOrEqual(8_192);
      expect(op?.parameters[0]?.description?.length).toBeLessThanOrEqual(8_192);
      expect(op?.parameters[0]?.description).not.toBe("sibling should be ignored");
      const extDiag = nonSchemaRes.doc.diagnostics.find((d) => d.message.includes("External $ref"));
      expect(extDiag?.message.length).toBeLessThanOrEqual(512);
    }

    // 5. MAX_PATHS emits warning when > 2,000 paths are present
    const overPaths: Record<string, unknown> = {};
    for (let i = 0; i < 2_005; i += 1) {
      overPaths[`/empty/${i}`] = {};
    }
    const overPathsRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Many Paths", version: "1.0.0" },
        paths: overPaths,
      }),
    );
    expect(overPathsRes.ok).toBe(true);
    if (overPathsRes.ok) {
      expect(
        overPathsRes.doc.diagnostics.some((d) => d.message.includes("Paths limit (2000) reached")),
      ).toBe(true);
    }

    // 6. Unrecognized pathItem keys are bounded yet still discover lowercase HTTP methods
    const noisyItem: Record<string, unknown> = {};
    for (let i = 0; i < 5_000; i += 1) noisyItem[`unknown${i}`] = {};
    noisyItem.get = { responses: { "200": { description: "found" } } };
    const noisyRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Noisy", version: "1.0.0" },
        components: { pathItems: { Noisy: noisyItem } },
        paths: Object.fromEntries(
          Array.from({ length: 100 }, (_, i) => [
            `/n/${i}`,
            { $ref: "#/components/pathItems/Noisy" },
          ]),
        ),
      }),
    );
    expect(noisyRes.ok).toBe(true);
    if (noisyRes.ok) {
      expect(noisyRes.doc.operations).toHaveLength(100);
      expect(noisyRes.doc.diagnostics.every((d) => !d.path.includes("unknown64"))).toBe(true);
    }

    // 7. 31-hop shared parameter $ref chain is memoized via WeakMap and avoids $ref cap
    const chainParams: Record<string, unknown> = {};
    for (let i = 0; i < 31; i += 1) {
      chainParams[`P${i}`] =
        i < 30
          ? { $ref: `#/components/parameters/P${i + 1}` }
          : { name: "x", in: "query", schema: { type: "string" } };
    }
    const chainRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Chain", version: "1.0.0" },
        components: {
          parameters: chainParams,
          pathItems: {
            S: {
              parameters: Array.from({ length: 50 }, () => ({
                $ref: "#/components/parameters/P0",
              })),
              get: { responses: { "200": { description: "ok" } } },
            },
          },
        },
        paths: Object.fromEntries(
          Array.from({ length: 500 }, (_, i) => [`/c/${i}`, { $ref: "#/components/pathItems/S" }]),
        ),
      }),
    );
    expect(chainRes.ok).toBe(true);
    if (chainRes.ok) {
      expect(chainRes.doc.operations).toHaveLength(500);
      expect(chainRes.doc.operations[0]?.parameters.map((p) => p.name)).toEqual(["x"]);
      expect(
        chainRes.doc.diagnostics.every((d) => !d.message.includes("$ref resolution limit")),
      ).toBe(true);
      expect(
        chainRes.doc.diagnostics.filter((d) =>
          d.message.includes("Parameter limit (2000) reached"),
        ),
      ).toHaveLength(1);
      expect(chainRes.doc.operations[chainRes.doc.operations.length - 1]?.parameters).toEqual([]);
    }

    // 7b. MAX_SCHEMA_NODES (2,000) emits warning and sets skipped parameter typeLabel to "truncated"
    const wideObj = {
      type: "object",
      properties: Object.fromEntries(
        Array.from({ length: 100 }, (_, i) => [`f${i}`, { type: "string" }]),
      ),
    };
    const schemaTruncRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "SchemaTrunc", version: "1.0.0" },
        components: { schemas: { Wide: wideObj } },
        paths: Object.fromEntries(
          Array.from({ length: 25 }, (_, i) => [
            `/st/${i}`,
            {
              get: {
                parameters: [
                  { name: "q", in: "query", schema: { $ref: "#/components/schemas/Wide" } },
                ],
                responses: { "200": { description: "ok" } },
              },
            },
          ]),
        ),
      }),
    );
    expect(schemaTruncRes.ok).toBe(true);
    if (schemaTruncRes.ok) {
      expect(
        schemaTruncRes.doc.diagnostics.filter((d) =>
          d.message.includes("Schema display node limit"),
        ),
      ).toHaveLength(1);
      const lastParam =
        schemaTruncRes.doc.operations[schemaTruncRes.doc.operations.length - 1]?.parameters[0];
      expect(lastParam?.typeLabel).toBe("truncated");
    }

    // 8. allOf ownProps with __proto__ skips forbidden key without dropping later properties
    const allOfProtoRes = parseOpenApiSpec(
      '{"openapi":"3.1.0","info":{"title":"Proto","version":"1.0.0"},"paths":{"/p":{"post":{"requestBody":{"content":{"application/json":{"schema":{"allOf":[{"type":"object","properties":{"a":{"type":"string"}}}],"properties":{"__proto__":{"type":"string"},"after":{"type":"string"}}}}}},"responses":{"200":{"description":"ok"}}}}}}',
    );
    expect(allOfProtoRes.ok).toBe(true);
    if (allOfProtoRes.ok) {
      const sample = allOfProtoRes.doc.operations[0]?.requestBody?.contents[0]?.sampleJson;
      expect(sample).toContain('"after": "string"');
      expect(sample).not.toContain('"__proto__"');
    }
  });

  it("enforces DAG/escaping, lone surrogates, schema $ref memoization/cycles, parameter/response budgets, bounds, and curl validation", () => {
    // 1a. Control-char JSON escaping alone (10 KB raw < 48 KB, 60 KB escaped > 48 KB)
    const nulLeafRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "NUL Escape", version: "1.0.0" },
        paths: {
          "/nul": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": { schema: { example: { a: "\u0000".repeat(10_000) } } },
                  },
                },
              },
            },
          },
        },
      }),
    );
    expect(nulLeafRes.ok).toBe(true);
    if (nulLeafRes.ok) {
      expect(nulLeafRes.doc.operations[0]?.responses[0]?.contents[0]?.sampleJson).toBeNull();
    }

    // 1b. Lone UTF-16 surrogates expand 6x in ES2019+ JSON.stringify
    const surrogateRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Surrogates", version: "1.0.0" },
        paths: {
          "/sur": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": { schema: { example: { a: "\ud800".repeat(10_000) } } },
                  },
                },
              },
            },
          },
        },
      }),
    );
    expect(surrogateRes.ok).toBe(true);
    if (surrogateRes.ok) {
      expect(surrogateRes.doc.operations[0]?.responses[0]?.contents[0]?.sampleJson).toBeNull();
    }

    // 1c. Plain-string DAG fan-out alone (2 KB leaf, > 48 KB expanded across 30 incoming edges)
    const plainInner: Record<string, unknown> = {};
    for (let i = 0; i < 6; i += 1) plainInner[`k${i}`] = { $ref: "#/components/schemas/Plain" };
    const plainOuter: Record<string, unknown> = {};
    for (let i = 0; i < 5; i += 1) {
      plainOuter[`g${i}`] = { type: "object", properties: plainInner };
    }
    const dagRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "DAG", version: "1.0.0" },
        components: { schemas: { Plain: { example: { a: "x".repeat(2_000) } } } },
        paths: {
          "/dag": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": { schema: { type: "object", properties: plainOuter } },
                  },
                },
              },
            },
          },
        },
      }),
    );
    expect(dagRes.ok).toBe(true);
    if (dagRes.ok) {
      expect(dagRes.doc.operations[0]?.responses[0]?.contents[0]?.sampleJson).toBeNull();
    }

    // 2. MAX_REF_RESOLUTIONS (4,000) emits exactly 1 warning + non-schema resolveRefObject cycle
    // Spread unique refs across pathItem, requestBody, response, parameter, and example slots
    // so MAX_TOTAL_PARAMETERS/RESPONSES/MEDIA_CONTENTS (2,000) are not hit first.
    const respDefs: Record<string, unknown> = {
      CycleA: { $ref: "#/components/responses/CycleB" },
      CycleB: { $ref: "#/components/responses/CycleA" },
    };
    const pathItemDefs: Record<string, unknown> = {};
    const bodyDefs: Record<string, unknown> = {};
    const paramDefs: Record<string, unknown> = {};
    const exampleDefs: Record<string, unknown> = {};
    const refCapPaths: Record<string, unknown> = {
      "/cycle": {
        get: { responses: { "200": { $ref: "#/components/responses/CycleA" } } },
      },
    };
    for (let i = 0; i < 900; i += 1) {
      respDefs[`R${i}`] = { description: "ok" };
      bodyDefs[`B${i}`] = {
        content: {
          "application/json": { examples: { e: { $ref: `#/components/examples/E${i}` } } },
        },
      };
      paramDefs[`P${i}`] = { name: `p${i}`, in: "query", schema: { type: "string" } };
      exampleDefs[`E${i}`] = { value: i };
      pathItemDefs[`PI${i}`] = {
        post: {
          parameters: [{ $ref: `#/components/parameters/P${i}` }],
          requestBody: { $ref: `#/components/requestBodies/B${i}` },
          responses: { "200": { $ref: `#/components/responses/R${i}` } },
        },
      };
      refCapPaths[`/r/${i}`] = { $ref: `#/components/pathItems/PI${i}` };
    }
    const refCapRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "RefCap", version: "1.0.0" },
        components: {
          pathItems: pathItemDefs,
          requestBodies: bodyDefs,
          parameters: paramDefs,
          responses: respDefs,
          examples: exampleDefs,
        },
        paths: refCapPaths,
      }),
    );
    expect(refCapRes.ok).toBe(true);
    if (refCapRes.ok) {
      const limitWarnings = refCapRes.doc.diagnostics.filter((d) =>
        d.message.includes("$ref resolution limit (4000) reached"),
      );
      expect(limitWarnings).toHaveLength(1);
      expect(refCapRes.doc.operations.find((o) => o.path === "/cycle")?.responses).toEqual([]);
    }

    // 2b. resolveSchemaRef cross-path cycle & non-poisoned emitDiagnostics=false cache
    const schemaCycleRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "SchemaCycle", version: "1.0.0" },
        components: {
          schemas: {
            X: { type: "object", properties: { loop: { $ref: "#/components/schemas/A" } } },
            A: { $ref: "#/components/schemas/X" },
            BadAlias: { $ref: "#/components/schemas/DoesNotExist" },
          },
        },
        paths: {
          "/first": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: { "application/json": { schema: { $ref: "#/components/schemas/A" } } },
                },
              },
            },
          },
          "/second": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: { "application/json": { schema: { $ref: "#/components/schemas/X" } } },
                },
              },
            },
          },
          "/poison-a": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": {
                      schema: { allOf: [{}], oneOf: [{ $ref: "#/components/schemas/BadAlias" }] },
                    },
                  },
                },
              },
            },
          },
          "/poison-b": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": { schema: { $ref: "#/components/schemas/BadAlias" } },
                  },
                },
              },
            },
          },
        },
      }),
    );
    expect(schemaCycleRes.ok).toBe(true);
    if (schemaCycleRes.ok) {
      const secondLoop = schemaCycleRes.doc.operations
        .find((o) => o.path === "/second")
        ?.responses[0]?.contents[0]?.schema?.properties.find((p) => p.name === "loop");
      expect(secondLoop?.circular).toBe(true);
      expect(
        schemaCycleRes.doc.diagnostics.some(
          (d) => d.severity === "error" && d.message.includes("DoesNotExist"),
        ),
      ).toBe(true);
    }

    // 2c. Spec-wide MAX_TOTAL_PARAMETERS (2,000) and MAX_TOTAL_RESPONSES (2,000) budgets
    const sharedParams = Array.from({ length: 100 }, (_, i) => ({
      name: `p${i}`,
      in: "query",
      description: "D".repeat(50),
      schema: { type: "string" },
    }));
    const manyParamPaths: Record<string, unknown> = {};
    for (let i = 0; i < 40; i += 1) {
      manyParamPaths[`/mp/${i}`] = {
        parameters: sharedParams,
        get: { responses: { "200": { description: "ok" } } },
        post: { responses: { "200": { description: "ok" } } },
        put: { responses: { "200": { description: "ok" } } },
        patch: { responses: { "200": { description: "ok" } } },
        delete: { responses: { "200": { description: "ok" } } },
      };
    }
    const paramBudgetRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "ParamBudget", version: "1.0.0" },
        paths: manyParamPaths,
      }),
    );
    expect(paramBudgetRes.ok).toBe(true);
    if (paramBudgetRes.ok) {
      const totalParams = paramBudgetRes.doc.operations.reduce(
        (sum, op) => sum + op.parameters.length,
        0,
      );
      expect(totalParams).toBe(2_000);
      expect(
        paramBudgetRes.doc.diagnostics.filter((d) =>
          d.message.includes("Parameter limit (2000) reached"),
        ),
      ).toHaveLength(1);
      // No spurious missing path parameter warnings after parameter truncation
      expect(
        paramBudgetRes.doc.diagnostics.every(
          (d) => !d.message.includes("is missing from parameters"),
        ),
      ).toBe(true);
    }

    // 2d. Tag fan-out card-weighted budget caps duplicate secondary cards across 20 tags
    const fanoutTags = Array.from({ length: 20 }, (_, i) => `t${i}`);
    const fanoutParams = Object.fromEntries(
      Array.from({ length: 26 }, (_, i) => [
        `P${i}`,
        { name: `p${i}`, in: "query", schema: { type: "string" } },
      ]),
    );
    const fanoutResps = Object.fromEntries(
      Array.from({ length: 26 }, (_, i) => [`R${i}`, { description: "ok" }]),
    );
    const fanoutPaths: Record<string, unknown> = {};
    for (let i = 0; i < 15; i += 1) {
      const opObj = {
        tags: fanoutTags,
        parameters: Array.from({ length: 26 }, (_, k) => ({
          $ref: `#/components/parameters/P${k}`,
        })),
        responses: Object.fromEntries(
          Array.from({ length: 26 }, (_, k) => [
            String(200 + k),
            { $ref: `#/components/responses/R${k}` },
          ]),
        ),
      };
      fanoutPaths[`/fo/${i}`] = {
        get: opObj,
        post: opObj,
        put: opObj,
        patch: opObj,
        delete: opObj,
      };
    }
    const fanoutRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Fanout", version: "1.0.0" },
        components: { parameters: fanoutParams, responses: fanoutResps },
        paths: fanoutPaths,
      }),
    );
    expect(fanoutRes.ok).toBe(true);
    if (fanoutRes.ok) {
      expect(fanoutRes.doc.cardsTruncated).toBe(true);
      const totalCards = fanoutRes.doc.tags.reduce((s, t) => s + t.operations.length, 0);
      expect(totalCards).toBeLessThan(1_500);
      expect(
        fanoutRes.doc.diagnostics.some((d) =>
          d.message.includes("Tag fan-out display budget (10000) reached"),
        ),
      ).toBe(true);
    }

    // 2e. Deeply nested indentation bypasses (32x58 Array(200) and 20x40 nested objects) are rejected
    let nestedNode: unknown = Array.from({ length: 200 }, () => 0);
    for (let i = 0; i < 58; i += 1) nestedNode = { a: nestedNode };
    const root32 = Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`p${i}`, nestedNode]));
    let nestedObj: unknown = 0;
    for (let i = 0; i < 40; i += 1) nestedObj = { a: nestedObj };
    const root20Obj = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [`o${i}`, nestedObj]),
    );
    const nestedRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "NestedIndent", version: "1.0.0" },
        paths: {
          "/indent": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: { "application/json": { example: root32 } },
                },
                "201": {
                  description: "ok",
                  content: { "application/json": { example: root20Obj } },
                },
              },
            },
          },
        },
      }),
    );
    expect(nestedRes.ok).toBe(true);
    if (nestedRes.ok) {
      expect(nestedRes.doc.operations[0]?.responses[0]?.contents[0]?.sampleJson).toBeNull();
      expect(nestedRes.doc.operations[0]?.responses[1]?.contents[0]?.sampleJson).toBeNull();
    }

    // 2e2. Sample-heavy tag fan-out is weighted into MAX_GROUPED_CARD_WEIGHT and latched for later light ops
    const arr499 = Array.from({ length: 499 }, () => 0);
    const sampleMedia = Object.fromEntries(
      Array.from({ length: 10 }, (_, m) => [`application/vnd.m${m}+json`, { example: arr499 }]),
    );
    const sampleResps = Object.fromEntries(
      Array.from({ length: 20 }, (_, r) => [
        String(200 + r),
        { description: "ok", content: sampleMedia },
      ]),
    );
    const sampleFanoutRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "SampleFanout", version: "1.0.0" },
        paths: {
          "/heavy": {
            get: {
              tags: fanoutTags,
              responses: sampleResps,
            },
          },
          "/light": {
            get: {
              tags: fanoutTags,
              responses: { "200": { description: "ok" } },
            },
          },
        },
      }),
    );
    expect(sampleFanoutRes.ok).toBe(true);
    if (sampleFanoutRes.ok) {
      expect(sampleFanoutRes.doc.cardsTruncated).toBe(true);
      // Both heavy and later light op keep only their primary tag once fanoutTruncated latches
      const totalCards = sampleFanoutRes.doc.tags.reduce((s, t) => s + t.operations.length, 0);
      expect(totalCards).toBe(2);
      const heavyCost = measureOperationRenderCost(sampleFanoutRes.doc.operations[0]!);
      expect(heavyCost.sampleChars).toBeGreaterThan(490_000);
      expect(heavyCost.rows).toBeGreaterThan(99_000);
      expect(heavyCost.chars).toBeGreaterThanOrEqual(heavyCost.sampleChars);
      expect(
        sampleFanoutRes.doc.diagnostics.filter((d) =>
          d.message.includes("Tag fan-out display budget (10000) reached"),
        ),
      ).toHaveLength(1);
    }

    // 2e3. Oversized Swagger version string is bounded before entering error output
    const hugeSwaggerRes = parseOpenApiSpec(
      JSON.stringify({
        swagger: `2.0${"x".repeat(20_000)}`,
        info: { title: "Legacy", version: "1.0" },
        paths: {},
      }),
    );
    expect(hugeSwaggerRes.ok).toBe(false);
    if (!hugeSwaggerRes.ok) {
      expect(hugeSwaggerRes.error.length).toBeLessThanOrEqual(650);
    }

    // 2e4. Security requirements, operationId, curl, and per-media labels are weighted in render cost & tag fan-out
    const bigSecKeys = Array.from({ length: 20 }, (_, i) => `s${i}_${"K".repeat(500)}`);
    const bigSec = Array.from({ length: 20 }, (_, g) =>
      Object.fromEntries(bigSecKeys.map((k) => [`g${g}_${k}`, []])),
    );
    const secFanoutPaths = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [
        `/sec/${i}`,
        {
          get: {
            tags: fanoutTags,
            operationId: `op_${i}`,
            responses: { "200": { description: "ok" } },
          },
        },
      ]),
    );
    const secFanoutRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "SecFanout", version: "1.0.0" },
        security: bigSec,
        paths: secFanoutPaths,
      }),
    );
    expect(secFanoutRes.ok).toBe(true);
    if (secFanoutRes.ok) {
      const firstCost = measureOperationRenderCost(secFanoutRes.doc.operations[0]!);
      expect(firstCost.chars).toBeGreaterThan(200_000);
      expect(secFanoutRes.doc.cardsTruncated).toBe(true);
      const totalCards = secFanoutRes.doc.tags.reduce((s, t) => s + t.operations.length, 0);
      expect(totalCards).toBeLessThan(100);
      expect(
        secFanoutRes.doc.diagnostics.filter((d) =>
          d.message.includes("Tag fan-out display budget (10000) reached"),
        ),
      ).toHaveLength(1);
    }

    // 2e5. isValueWithinSize rejects null when remaining limit is 0..3 and accepts exact 48,000-char payload
    const nullBoundaryRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "NullBoundary", version: "1.0.0" },
        paths: {
          "/null-edge": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": {
                      example: ["x".repeat(47_988), null],
                    },
                  },
                },
                "201": {
                  description: "ok",
                  content: {
                    "application/json": {
                      example: ["x".repeat(47_984), null],
                    },
                  },
                },
              },
            },
          },
        },
      }),
    );
    expect(nullBoundaryRes.ok).toBe(true);
    if (nullBoundaryRes.ok) {
      expect(nullBoundaryRes.doc.operations[0]?.responses[0]?.contents[0]?.sampleJson).toBeNull();
      expect(
        nullBoundaryRes.doc.operations[0]?.responses[1]?.contents[0]?.sampleJson,
      ).not.toBeNull();
    }

    // 2e6. Chained broken $ref pre-warmed with emitDiagnostics=false emits diagnostic once, and serializedSampleChars never exceeds 512,000
    const chainedBrokenRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "ChainedBroken", version: "1.0.0" },
        components: {
          schemas: {
            Target: { $ref: "#/components/schemas/Missing" },
            Alias: { $ref: "#/components/schemas/Target" },
          },
        },
        paths: {
          "/1": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": {
                      schema: { allOf: [{}], oneOf: [{ $ref: "#/components/schemas/Alias" }] },
                    },
                  },
                },
              },
            },
          },
          "/2": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": { schema: { $ref: "#/components/schemas/Alias" } },
                  },
                },
              },
            },
          },
          "/3": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": { schema: { $ref: "#/components/schemas/Target" } },
                  },
                },
              },
            },
          },
        },
      }),
    );
    expect(chainedBrokenRes.ok).toBe(true);
    if (chainedBrokenRes.ok) {
      expect(
        chainedBrokenRes.doc.diagnostics.filter((d) =>
          d.message.includes('Unresolved $ref "#/components/schemas/Missing"'),
        ),
      ).toHaveLength(1);
    }

    const exactSampleCapRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "SampleCap", version: "1.0.0" },
        components: { examples: { arr: { value: Array.from({ length: 499 }, () => 0) } } },
        paths: {
          "/boom": {
            get: {
              responses: Object.fromEntries(
                Array.from({ length: 21 }, (_, r) => [
                  String(200 + r),
                  {
                    description: "ok",
                    content: Object.fromEntries(
                      Array.from({ length: 10 }, (_, m) => [
                        `application/vnd.m${m}+json`,
                        { examples: { a: { $ref: "#/components/examples/arr" } } },
                      ]),
                    ),
                  },
                ]),
              ),
            },
          },
        },
      }),
    );
    expect(exactSampleCapRes.ok).toBe(true);
    if (exactSampleCapRes.ok) {
      const totalSampleChars = measureOperationRenderCost(
        exactSampleCapRes.doc.operations[0]!,
      ).sampleChars;
      expect(totalSampleChars).toBeLessThanOrEqual(512_000);
    }

    // 2e7. measureOperationRenderCost accounts for duplicated regionLabel aria-label text
    const ariaCostRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "AriaCost", version: "1.0.0" },
        paths: {
          [`/${"p".repeat(2_047)}`]: {
            get: {
              responses: Object.fromEntries(
                Array.from({ length: 50 }, (_, r) => [
                  `${r}_${"s".repeat(508)}`,
                  {
                    description: "ok",
                    content: Object.fromEntries(
                      Array.from({ length: 10 }, (_, m) => [
                        `m${m}_${"t".repeat(507)}`,
                        { example: 1 },
                      ]),
                    ),
                  },
                ]),
              ),
            },
          },
        },
      }),
    );
    expect(ariaCostRes.ok).toBe(true);
    if (ariaCostRes.ok) {
      expect(
        measureOperationRenderCost(ariaCostRes.doc.operations[0]!).chars,
      ).toBeGreaterThanOrEqual(3_359_000);
    }

    // 2e8. Sliced percent-encoded $ref display names decode cleanly (including 4-byte UTF-8 cuts),
    // unsliced segments preserve literal invalid %, and circular object/schema $refs reuse the
    // unified MAX_REF_RESOLUTIONS pointer cache without consuming slots on cache hits.
    const encodedRefRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "EncodedRef", version: "1.0.0" },
        paths: {
          "/enc": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": {
                      schema: { $ref: `#/components/schemas/${"%20".repeat(683)}` },
                    },
                  },
                },
                "201": {
                  description: "ok",
                  content: {
                    "application/json": {
                      schema: { $ref: `#/components/schemas/${"%20".repeat(679)}%F0%9F%98%80` },
                    },
                  },
                },
                "202": {
                  description: "ok",
                  content: {
                    "application/json": {
                      schema: { $ref: "#/components/schemas/foo%20bar%FF" },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    );
    expect(encodedRefRes.ok).toBe(true);
    if (encodedRefRes.ok) {
      const refName =
        encodedRefRes.doc.operations[0]?.responses[0]?.contents[0]?.schema?.refName ?? "";
      expect(refName).toBe(`${" ".repeat(511)}…`);
      const utf8RefName =
        encodedRefRes.doc.operations[0]?.responses[1]?.contents[0]?.schema?.refName ?? "";
      expect(utf8RefName).toBe(`${" ".repeat(511)}…`);
      const unslicedRefName =
        encodedRefRes.doc.operations[0]?.responses[2]?.contents[0]?.schema?.refName ?? "";
      expect(unslicedRefName).toBe("foo%20bar%FF");
    }

    const hugeCircularKey = `c${"~1".repeat(250_000)}`;
    const circObjRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "CircObj", version: "1.0.0" },
        components: {
          examples: {
            Alias: { $ref: `#/components/examples/${hugeCircularKey}` },
            [hugeCircularKey]: { $ref: "#/components/examples/Alias" },
          },
        },
        paths: Object.fromEntries(
          Array.from({ length: 100 }, (_, i) => [
            `/c/${i}`,
            {
              get: {
                responses: {
                  "200": {
                    description: "ok",
                    content: {
                      "application/json": {
                        examples: {
                          a: { $ref: "#/components/examples/Alias" },
                        },
                      },
                    },
                  },
                },
              },
            },
          ]),
        ),
      }),
    );
    expect(circObjRes.ok).toBe(true);
    if (circObjRes.ok) {
      expect(circObjRes.doc.operations).toHaveLength(100);
      expect(
        circObjRes.doc.diagnostics.some((d) => d.message.includes("$ref resolution limit")),
      ).toBe(false);
    }

    // 2e9. Circular schema $ref reused across >1,000 short refs hits pointer cache without false exhaustion
    const shortDummySchemas = Object.fromEntries(
      Array.from({ length: 1_005 }, (_, i) => [`SD${i}`, { type: "string" }]),
    );
    const circSchemaCacheRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "CircSchemaCache", version: "1.0.0" },
        components: {
          schemas: {
            ...shortDummySchemas,
            CA: { $ref: "#/components/schemas/CB" },
            CB: { $ref: "#/components/schemas/CA" },
          },
        },
        paths: Object.fromEntries(
          Array.from({ length: 200 }, (_, i) => [
            `/cs/${i}`,
            {
              get: {
                responses: {
                  "200": {
                    description: "ok",
                    content: {
                      "application/json": {
                        schema: { $ref: "#/components/schemas/CA" },
                      },
                    },
                  },
                },
              },
            },
          ]),
        ),
      }),
    );
    expect(circSchemaCacheRes.ok).toBe(true);
    if (circSchemaCacheRes.ok) {
      expect(
        circSchemaCacheRes.doc.diagnostics.some((d) => d.message.includes("$ref resolution limit")),
      ).toBe(false);
    }

    // 2f. resolveSchemaRef chainDepth > remainingHops returns circular when reused at deeper depth
    const depthSchemas: Record<string, unknown> = {};
    for (let i = 0; i < 10; i += 1) {
      depthSchemas[`D${i}`] =
        i < 9 ? { $ref: `#/components/schemas/D${i + 1}` } : { type: "string" };
    }
    let deepWrap: Record<string, unknown> = { $ref: "#/components/schemas/D0" };
    for (let i = 0; i < 25; i += 1) {
      deepWrap = { type: "object", properties: { n: deepWrap } };
    }
    const depthReuseRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "DepthReuse", version: "1.0.0" },
        components: { schemas: depthSchemas },
        paths: {
          "/shallow": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: { "application/json": { schema: { $ref: "#/components/schemas/D0" } } },
                },
              },
            },
          },
          "/deep": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: { "application/json": { schema: deepWrap } },
                },
              },
            },
          },
        },
      }),
    );
    expect(depthReuseRes.ok).toBe(true);
    if (depthReuseRes.ok) {
      let cur = depthReuseRes.doc.operations[1]?.responses[0]?.contents[0]?.schema ?? null;
      while (cur && cur.properties.length > 0) cur = cur.properties[0] ?? null;
      expect(cur?.circular).toBe(true);
    }

    const fiftyResponses = Object.fromEntries(
      Array.from({ length: 50 }, (_, s) => [String(200 + s), { description: "ok" }]),
    );
    const manyRespPaths: Record<string, unknown> = {};
    for (let i = 0; i < 50; i += 1) {
      manyRespPaths[`/mr/${i}`] = { get: { responses: fiftyResponses } };
    }
    const respBudgetRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "RespBudget", version: "1.0.0" },
        paths: manyRespPaths,
      }),
    );
    expect(respBudgetRes.ok).toBe(true);
    if (respBudgetRes.ok) {
      const totalResps = respBudgetRes.doc.operations.reduce(
        (sum, op) => sum + op.responses.length,
        0,
      );
      expect(totalResps).toBe(2_000);
      expect(
        respBudgetRes.doc.diagnostics.filter((d) =>
          d.message.includes("Response limit (2000) reached"),
        ),
      ).toHaveLength(1);
    }

    // 3. Unbounded schema typeLabel/refName/externalRef/unresolvedRef are capped at 512 chars
    const huge = "T".repeat(10_000);
    const labelRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Labels", version: "1.0.0" },
        components: {
          schemas: {
            Huge: { type: ["string", huge], format: "F".repeat(10_000) },
          },
        },
        paths: {
          "/labels": {
            get: {
              responses: {
                "200": {
                  description: "ok",
                  content: {
                    "application/json": {
                      schema: {
                        type: "object",
                        properties: {
                          h: { $ref: "#/components/schemas/Huge" },
                          e: { $ref: `https://evil.example/${huge}` },
                          u: { $ref: `#/components/schemas/${huge}` },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    );
    expect(labelRes.ok).toBe(true);
    if (labelRes.ok) {
      const props = labelRes.doc.operations[0]?.responses[0]?.contents[0]?.schema?.properties ?? [];
      for (const p of props) {
        expect(p.typeLabel.length).toBeLessThanOrEqual(512);
        if (p.refName) expect(p.refName.length).toBeLessThanOrEqual(512);
        if (p.externalRef) expect(p.externalRef.length).toBeLessThanOrEqual(512);
        if (p.unresolvedRef) expect(p.unresolvedRef.length).toBeLessThanOrEqual(512);
      }
    }

    // 4. Duplicate mixed-case methods deduplicate; huge colliding paths get unique op.id suffixes; curl validates path/authority/headers
    const bigPathA = `/${"p".repeat(5_000)}A`;
    const bigPathB = `/${"p".repeat(5_000)}B`;
    const bigServer = `https://example.com/${"s".repeat(3_000)}`;
    const dupCaseRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "DupCase", version: "1.0.0" },
        servers: [{ url: bigServer }],
        paths: {
          [bigPathA]: {
            get: { responses: { "200": { description: "ok" } } },
            Get: { responses: { "200": { description: "dup" } } },
            gEt: { responses: { "200": { description: "dup2" } } },
          },
          [bigPathB]: {
            get: { responses: { "200": { description: "ok2" } } },
          },
        },
      }),
    );
    expect(dupCaseRes.ok).toBe(true);
    if (dupCaseRes.ok) {
      expect(dupCaseRes.doc.operations).toHaveLength(2);
      const [opA, opB] = dupCaseRes.doc.operations;
      expect(opA!.path.length).toBeLessThanOrEqual(2_048);
      expect(opA!.id.endsWith("#0")).toBe(true);
      expect(opB!.id.endsWith("#1")).toBe(true);
      expect(dupCaseRes.doc.servers[0]?.url.length).toBeLessThanOrEqual(2_048);
      expect(
        dupCaseRes.doc.diagnostics.some((d) => d.message.includes("duplicate HTTP method")),
      ).toBe(true);
      expect(buildCurlSnippet(opA!, dupCaseRes.doc.servers[0]!.url, [])).toContain(
        "# Refused to generate curl command",
      );
      expect(buildCurlSnippet(opA!, "https://api.example.com", [])).toContain(
        "# Refused to generate curl command",
      );
      expect(buildCurlSnippet({ ...opA!, path: "//evil.com" }, "/", [])).toContain(
        "# Refused to generate curl command",
      );
      expect(buildCurlSnippet({ ...opA!, path: "//evil.com" }, "https://", [])).toContain(
        "# Refused to generate curl command",
      );
      for (const badBase of [
        "https://?",
        "https://#",
        "https://\\evil.com",
        "https://@evil.com",
        "https://foo\\@evil.com/ok",
        "https://:8080",
      ]) {
        expect(buildCurlSnippet({ ...opA!, path: "/ok" }, badBase, [])).toContain(
          "# Refused to generate curl command",
        );
      }
      const badCookieCurl = buildCurlSnippet(
        { ...opA!, path: "/ok", parameters: [], securityRequirements: ["cKey"] },
        "https://api.example.com",
        [
          {
            name: "cKey",
            type: "apiKey",
            scheme: null,
            bearerFormat: null,
            headerName: "sid=1; admin=true; x",
            inLocation: "cookie",
            description: null,
          },
        ],
      );
      expect(badCookieCurl).not.toContain("Cookie:");
      const badHeaderCurl = buildCurlSnippet(
        {
          ...opA!,
          path: "/ok",
          parameters: [
            {
              name: "@evil",
              inLocation: "header",
              required: true,
              deprecated: false,
              description: null,
              typeLabel: "string",
              enumValues: [],
              exampleValue: null,
            },
          ],
        },
        "https://api.example.com",
        [],
      );
      expect(badHeaderCurl).not.toContain("@evil");
    }
  });

  it("builds shell-safe curl snippets, blocks option/scheme injection, handles HEAD & apiKey query/cookie, and strips control/bidi chars", () => {
    const result = parseOpenApiSpec(SAMPLE_OPENAPI_JSON);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const postOp = result.doc.operations.find((op) => op.operationId === "createTripReport");
    expect(postOp).toBeDefined();
    if (!postOp) return;

    const snippet = buildCurlSnippet(
      postOp,
      "https://api.example.com/v1/",
      result.doc.securitySchemes,
    );
    expect(snippet).toContain(
      "curl -X POST --proto '=http,https' -- 'https://api.example.com/v1/reports'",
    );
    expect(snippet).toContain("-H 'Authorization: Bearer <token>'");
    expect(snippet).toContain("-H 'Content-Type: application/json'");
    expect(snippet).toContain("--data-raw '{");

    // Refuses curl option injection, backslash-relative, and non-HTTP schemes
    expect(buildCurlSnippet(postOp, "-K/tmp", result.doc.securitySchemes)).toContain(
      "# Refused to generate curl command",
    );
    expect(buildCurlSnippet(postOp, "file:///etc/passwd#", result.doc.securitySchemes)).toContain(
      "# Refused to generate curl command",
    );
    expect(buildCurlSnippet(postOp, "//evil.example/api", result.doc.securitySchemes)).toContain(
      "# Refused to generate curl command",
    );
    expect(buildCurlSnippet(postOp, "/\\evil.example", result.doc.securitySchemes)).toContain(
      "# Refused to generate curl command",
    );

    // Allows root "/" and relative single-leading-/ paths
    expect(buildCurlSnippet(postOp, "/", result.doc.securitySchemes)).toContain("-- '/reports'");
    expect(buildCurlSnippet(postOp, "/api/v1", result.doc.securitySchemes)).toContain(
      "-- '/api/v1/reports'",
    );

    // HEAD emits -I and omits Content-Type / --data-raw even if requestBody is present
    const headQuery = buildCurlSnippet(
      {
        ...postOp,
        method: "HEAD",
        path: "/ping",
        parameters: [],
        securityRequirements: ["qKey"],
      },
      "https://api.example.com",
      [
        {
          name: "qKey",
          type: "apiKey",
          scheme: null,
          bearerFormat: null,
          headerName: "api_key",
          inLocation: "query",
          description: null,
        },
      ],
    );
    expect(headQuery).toContain(
      "curl -I --proto '=http,https' -- 'https://api.example.com/ping?api_key=<api-key>'",
    );
    expect(headQuery).not.toContain("--data-raw");
    expect(headQuery).not.toContain("Content-Type");

    // GET also omits Content-Type / --data-raw so curl does not silently switch to POST
    const getWithBody = buildCurlSnippet(
      { ...postOp, method: "GET", path: "/search", parameters: [] },
      "https://api.example.com",
      [],
    );
    expect(getWithBody).not.toContain("--data-raw");
    expect(getWithBody).not.toContain("Content-Type");

    const cookieKey = buildCurlSnippet(
      {
        ...postOp,
        method: "GET",
        path: "/me",
        parameters: [],
        requestBody: null,
        securityRequirements: ["cKey"],
      },
      "https://api.example.com",
      [
        {
          name: "cKey",
          type: "apiKey",
          scheme: null,
          bearerFormat: null,
          headerName: "sid",
          inLocation: "cookie",
          description: null,
        },
      ],
    );
    expect(cookieKey).toContain("-H 'Cookie: sid=<api-key>'");

    // Escapes single quotes and strips ANSI ESC, C0/C1 controls, and bidi overrides
    const injected = buildCurlSnippet(
      {
        ...postOp,
        method: "GET",
        path: "/o'reilly\r\n\u001b\u202e/{id}",
        parameters: [],
        requestBody: null,
      },
      "https://api.example.com",
      result.doc.securitySchemes,
    );
    expect(injected).toContain("'https://api.example.com/o'\\''reilly/<id>'");
    expect(injected).not.toContain("\u001b");
    expect(injected).not.toContain("\u202e");
    expect(injected).not.toContain("\r");

    // Never slices mid-quote on oversized curl lines
    const manyHeaders = Array.from({ length: 300 }, (_, i) => ({
      name: `X-Custom-Long-Header-${i}`,
      inLocation: "header",
      required: true,
      deprecated: false,
      description: null,
      typeLabel: "string",
      enumValues: [],
      exampleValue: null,
    }));
    const longCurl = buildCurlSnippet(
      { ...postOp, method: "GET", path: "/h", parameters: manyHeaders, requestBody: null },
      "https://api.example.com",
      [],
    );
    expect(longCurl).toContain("remaining flags omitted due to length limit");
    const lastFlagLine = longCurl.split("\n").findLast((l) => l.includes("-H "));
    expect(lastFlagLine?.replace(/\s*\\$/, "").endsWith("'")).toBe(true);
  });
});
