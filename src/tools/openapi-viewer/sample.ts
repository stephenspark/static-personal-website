export const SAMPLE_OPENAPI_JSON = JSON.stringify(
  {
    openapi: "3.1.0",
    info: {
      title: "Trail Notes API",
      version: "1.4.0",
      description:
        "Example OpenAPI 3.1 JSON specification for browsing Pacific Northwest trail logs, conditions, and trip reports.",
    },
    servers: [
      { url: "https://api.example.com/v1", description: "Production" },
      { url: "https://staging-api.example.com/v1", description: "Staging" },
    ],
    tags: [
      { name: "Trails", description: "Discover trails and current conditions." },
      { name: "Reports", description: "Submit and review recent trip reports." },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
          description: "Bearer token issued by the Trail Notes auth endpoint.",
        },
      },
      schemas: {
        TrailDifficulty: {
          type: "string",
          enum: ["easy", "moderate", "hard"],
          example: "moderate",
        },
        Trail: {
          type: "object",
          required: ["id", "name", "region", "distanceMiles", "difficulty"],
          properties: {
            id: { type: "string", format: "uuid", example: "7c9e6679-7425-40de-944b-e07fc1f90ae7" },
            name: { type: "string", example: "Snow Lake" },
            region: { type: "string", example: "Alpine Lakes Wilderness" },
            distanceMiles: { type: "number", example: 7.2 },
            elevationGainFt: { type: "integer", example: 1800 },
            difficulty: { $ref: "#/components/schemas/TrailDifficulty" },
            open: { type: "boolean", default: true },
          },
        },
        TripReport: {
          type: "object",
          required: ["id", "trailId", "summary", "hikedOn"],
          properties: {
            id: { type: "string", format: "uuid" },
            trailId: { type: "string", format: "uuid" },
            summary: { type: "string", example: "Clear summit views, light snow above 5,000 ft." },
            hikedOn: { type: "string", format: "date", example: "2026-06-14" },
            trail: { $ref: "#/components/schemas/Trail" },
          },
        },
        CreateTripReport: {
          type: "object",
          required: ["trailId", "summary", "hikedOn"],
          properties: {
            trailId: {
              type: "string",
              format: "uuid",
              example: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
            },
            summary: { type: "string", example: "Trailhead lot filled by 7:45 AM; dry trail." },
            hikedOn: { type: "string", format: "date", example: "2026-06-21" },
          },
        },
        ApiError: {
          type: "object",
          required: ["code", "message"],
          properties: {
            code: { type: "string", example: "not_found" },
            message: { type: "string", example: "Trail not found." },
          },
        },
      },
    },
    paths: {
      "/trails": {
        get: {
          tags: ["Trails"],
          operationId: "listTrails",
          summary: "List trails",
          description: "Returns trails matching optional region or difficulty filters.",
          parameters: [
            {
              name: "region",
              in: "query",
              description: "Filter by wilderness area or region name.",
              schema: { type: "string" },
            },
            {
              name: "difficulty",
              in: "query",
              description: "Filter by trail difficulty.",
              schema: { $ref: "#/components/schemas/TrailDifficulty" },
            },
            {
              name: "limit",
              in: "query",
              description: "Maximum number of results to return.",
              schema: { type: "integer", default: 25 },
            },
          ],
          responses: {
            "200": {
              description: "List of matching trails.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      items: {
                        type: "array",
                        items: { $ref: "#/components/schemas/Trail" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      "/trails/{trailId}": {
        get: {
          tags: ["Trails"],
          operationId: "getTrail",
          summary: "Get trail details",
          parameters: [
            {
              name: "trailId",
              in: "path",
              required: true,
              description: "Unique identifier of the trail.",
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": {
              description: "Trail metadata and current open status.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Trail" },
                },
              },
            },
            "404": {
              description: "No trail exists with that ID.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ApiError" },
                },
              },
            },
          },
        },
      },
      "/reports": {
        post: {
          tags: ["Reports"],
          operationId: "createTripReport",
          summary: "Create a trip report",
          description: "Publishes a hiker condition report for a trail.",
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            description: "Trip report details.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CreateTripReport" },
              },
            },
          },
          responses: {
            "201": {
              description: "Created trip report.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/TripReport" },
                },
              },
            },
            "400": {
              description: "Validation error.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ApiError" },
                },
              },
            },
          },
        },
      },
      "/reports/{reportId}": {
        delete: {
          tags: ["Reports"],
          operationId: "deleteTripReport",
          summary: "Delete a trip report",
          deprecated: true,
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              name: "reportId",
              in: "path",
              required: true,
              description: "ID of the report to remove.",
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "204": {
              description: "Trip report deleted.",
            },
          },
        },
      },
    },
  },
  null,
  2,
);
