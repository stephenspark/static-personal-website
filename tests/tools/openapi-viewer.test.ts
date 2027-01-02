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

  it("supports OpenAPI 3.1 type arrays, boolean schemas, $ref sibling keywords, chained $refs, allOf/oneOf/anyOf, and $ref examples", () => {
    const spec = JSON.stringify({
      openapi: "3.1.0",
      info: { title: "OAS 3.1 API", version: "2.0.0" },
      components: {
        schemas: {
          AllowAll: true,
          DenyAll: false,
          Base: {
            type: "object",
            properties: { id: { type: "string", format: "uuid" } },
          },
          Alias: { $ref: "#/components/schemas/Base" },
          Composed: {
            allOf: [{ $ref: "#/components/schemas/Alias" }],
            properties: {
              name: { type: ["string", "null"] },
              choice: { oneOf: [{ const: "alpha" }, { type: "integer" }] },
              anything: { anyOf: [{ type: "boolean" }] },
              allowed: { $ref: "#/components/schemas/AllowAll" },
              denied: { $ref: "#/components/schemas/DenyAll" },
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

    const resMedia = op?.responses[0]?.contents[0];
    expect(resMedia?.sampleJson).toContain('"id": "abc-123"');
    expect(resMedia?.schema?.properties.find((p) => p.name === "allowed")?.typeLabel).toContain(
      "any",
    );
    expect(resMedia?.schema?.properties.find((p) => p.name === "denied")?.typeLabel).toContain(
      "never",
    );
    expect(resMedia?.schema?.properties.find((p) => p.name === "name")?.typeLabel).toBe(
      "string | null",
    );
  });

  it("handles circular $refs, deep $ref chains, non-object $refs, and external $refs without throwing", () => {
    const spec = JSON.stringify({
      openapi: "3.0.3",
      info: { title: "Graph API", version: "1.0.0" },
      components: {
        schemas: {
          NotAnObject: "oops",
          Node: {
            type: "object",
            properties: {
              id: { type: "string" },
              parent: { $ref: "#/components/schemas/Node" },
              ext: { $ref: "https://example.com/shared.json#/Thing" },
              missing: { $ref: "#/components/schemas/DoesNotExist" },
              bad: { $ref: "#/components/schemas/NotAnObject" },
            },
          },
        },
      },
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

  it("deduplicates and caps op.tags and enforces spec-wide schema/operation/diagnostic budgets", () => {
    // 1. Duplicate tags must not amplify card counts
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
      },
    });
    const dupResult = parseOpenApiSpec(dupTagSpec);
    expect(dupResult.ok).toBe(true);
    if (dupResult.ok) {
      expect(dupResult.doc.tags).toHaveLength(1);
      expect(dupResult.doc.tags[0]?.operations).toHaveLength(1);
    }

    // 2. Spec-wide schema node budget truncates at leaf without repeating on every ancestor
    const wideProps: Record<string, { type: string }> = {};
    for (let i = 0; i < 60; i += 1) wideProps[`p${i}`] = { type: "string" };
    const manyOps: Record<string, unknown> = {};
    for (let i = 0; i < 45; i += 1) {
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
      const lastSchema =
        budgetResult.doc.operations[budgetResult.doc.operations.length - 1]?.responses[0]
          ?.contents[0]?.schema;
      expect(lastSchema?.truncated).toBe(true);
    }

    // 3. operationsTruncated is false when exactly 1,000 ops are followed by an empty path item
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

    // 4. Diagnostics cap stops at 200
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

  it("substitutes server variables defaults into parsed server URLs", () => {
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
        ],
        paths: {},
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.servers[0]?.url).toBe("https://api.example.com/v2");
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

    // Refuses curl option injection and non-HTTP schemes
    expect(buildCurlSnippet(postOp, "-K/tmp", result.doc.securitySchemes)).toContain(
      "# Refused to generate curl command",
    );
    expect(buildCurlSnippet(postOp, "file:///etc/passwd#", result.doc.securitySchemes)).toContain(
      "# Refused to generate curl command",
    );
    expect(buildCurlSnippet(postOp, "//evil.example/api", result.doc.securitySchemes)).toContain(
      "# Refused to generate curl command",
    );

    // Allows relative single-leading-/ paths
    expect(buildCurlSnippet(postOp, "/api/v1", result.doc.securitySchemes)).toContain(
      "-- '/api/v1/reports'",
    );

    // HEAD emits -I rather than -X HEAD; query & cookie apiKey schemes are placed correctly
    const headQuery = buildCurlSnippet(
      {
        ...postOp,
        method: "HEAD",
        path: "/ping",
        parameters: [],
        requestBody: null,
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
