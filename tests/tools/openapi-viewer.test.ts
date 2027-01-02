import { describe, expect, it } from "vitest";
import {
  buildCurlSnippet,
  formatByteSize,
  MAX_SPEC_BYTES,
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

    // 6. Diagnostics cap stops at 200
    const badPath: Record<string, unknown> = {};
    for (let i = 0; i < 250; i += 1) {
      badPath[`badmethod${i}`] = {};
    }
    const diagRes = parseOpenApiSpec(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Diag Cap", version: "1.0.0" },
        paths: { "/x": badPath },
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
        ],
        paths: {},
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.servers[0]?.url).toBe("https://api.example.com/v2");
    expect(result.doc.servers[1]?.url).toContain("{a}");
    expect(result.doc.diagnostics.some((d) => d.message.includes("exceeded"))).toBe(true);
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
