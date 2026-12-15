// @vitest-environment happy-dom

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vite-plus/test";

import type { NormalizedConnection } from "@/connections";
import type { FeatureFlags } from "@/core";

import { DatabaseTimeoutError, FetchTimeoutError } from "@/utils";
import {
  abortableFetch,
  headersSentTo,
  stubDocumentUrl,
  rejectionOf,
} from "@/utils/testing";

import { createOpenCypherExplorer } from "./openCypherExplorer";

function createConnection(
  overrides?: Partial<NormalizedConnection>,
): NormalizedConnection {
  return {
    queryEngine: "openCypher",
    graphDbUrl: "https://my-neptune:8182",
    awsAuthEnabled: false,
    ...overrides,
  };
}

function createFeatureFlags(): FeatureFlags {
  return {
    showDebugActions: false,
    allowLoggingDbQuery: false,
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("createOpenCypherExplorer", () => {
  let mockFetch: Mock<typeof fetch>;

  beforeEach(() => {
    mockFetch = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", mockFetch);
    stubDocumentUrl();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("fetchSchema", () => {
    it("requests the summary API with mode=basic", async () => {
      const summaryResponse = {
        payload: {
          graphSummary: {
            numNodes: 10,
            numEdges: 5,
            nodeLabels: ["Person"],
            edgeLabels: ["knows"],
          },
        },
      };
      mockFetch
        .mockResolvedValueOnce(jsonResponse(summaryResponse))
        .mockImplementation(() =>
          Promise.resolve(jsonResponse({ results: [] })),
        );

      const explorer = createOpenCypherExplorer(
        createConnection(),
        createFeatureFlags(),
      );
      await explorer.fetchSchema();

      expect(mockFetch).toHaveBeenCalledWith(
        new URL("http://localhost/pg/statistics/summary?mode=basic"),
        expect.objectContaining({ method: "GET" }),
      );
    });

    it("requests the summary API from non-standard endpoint for neptune-graph service type", async () => {
      const summaryResponse = {
        graphSummary: {
          numNodes: 10,
          numEdges: 5,
          nodeLabels: ["Person"],
          edgeLabels: ["knows"],
        },
      };
      mockFetch
        .mockResolvedValueOnce(jsonResponse(summaryResponse))
        .mockImplementation(() =>
          Promise.resolve(jsonResponse({ results: [] })),
        );

      const explorer = createOpenCypherExplorer(
        createConnection({ serviceType: "neptune-graph" }),
        createFeatureFlags(),
      );
      await explorer.fetchSchema();

      expect(mockFetch).toHaveBeenCalledWith(
        new URL("http://localhost/summary?mode=basic"),
        expect.objectContaining({ method: "GET" }),
      );
    });

    const graphSummary = {
      numNodes: 10,
      numEdges: 5,
      nodeLabels: ["Person"],
      edgeLabels: ["knows"],
    };

    async function fetchSchemaGivenSummaryResponse(
      connection: NormalizedConnection,
      summaryResponse: Response,
    ) {
      // The server logger also calls fetch, so route by path, not call order.
      mockFetch.mockImplementation(input => {
        const url = new URL(input instanceof Request ? input.url : input);
        const isSummaryRequest = url.pathname.endsWith("/summary");
        return Promise.resolve(
          isSummaryRequest ? summaryResponse : jsonResponse({ results: [] }),
        );
      });

      const explorer = createOpenCypherExplorer(
        connection,
        createFeatureFlags(),
      );
      return explorer.fetchSchema();
    }

    it("falls back to query-based discovery when summary API fails", async () => {
      const schema = await fetchSchemaGivenSummaryResponse(
        createConnection(),
        new Response("Not Found", {
          status: 404,
          headers: { "Content-Type": "text/plain" },
        }),
      );

      expect(schema.totalVertices).toBe(0);
      expect(schema.totalEdges).toBe(0);
    });

    it("uses the Neptune Database summary from the response payload", async () => {
      const schema = await fetchSchemaGivenSummaryResponse(
        createConnection(),
        jsonResponse({ payload: { graphSummary } }),
      );

      expect(schema.totalVertices).toBe(10);
      expect(schema.totalEdges).toBe(5);
    });

    it("uses the Neptune Analytics summary from the top of the response", async () => {
      const schema = await fetchSchemaGivenSummaryResponse(
        createConnection({ serviceType: "neptune-graph" }),
        jsonResponse({ graphSummary }),
      );

      expect(schema.totalVertices).toBe(10);
      expect(schema.totalEdges).toBe(5);
    });

    it("ignores a top-level summary on a Neptune Database connection", async () => {
      const schema = await fetchSchemaGivenSummaryResponse(
        createConnection(),
        jsonResponse({ graphSummary }),
      );

      expect(schema.totalVertices).toBe(0);
      expect(schema.totalEdges).toBe(0);
    });

    it("ignores a payload summary on a Neptune Analytics connection", async () => {
      const schema = await fetchSchemaGivenSummaryResponse(
        createConnection({ serviceType: "neptune-graph" }),
        jsonResponse({ payload: { graphSummary } }),
      );

      expect(schema.totalVertices).toBe(0);
      expect(schema.totalEdges).toBe(0);
    });
  });

  describe("rawQuery", () => {
    it("throws DatabaseTimeoutError for a Neptune query timeout", async () => {
      mockFetch.mockResolvedValue(
        new Response(
          JSON.stringify({
            requestId: "abc-123",
            code: "TimeLimitExceededException",
            detailedMessage: "A timeout occurred during the request.",
          }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        ),
      );

      const explorer = createOpenCypherExplorer(
        createConnection(),
        createFeatureFlags(),
      );

      const error = await rejectionOf(
        explorer.rawQuery({ query: "MATCH (n) RETURN n LIMIT 10" }),
        DatabaseTimeoutError,
      );

      expect(error).toBeInstanceOf(DatabaseTimeoutError);
      expect(error.databaseCode).toBe("TimeLimitExceededException");
    });

    it("throws FetchTimeoutError when the connection's fetch timeout is exceeded", async () => {
      mockFetch.mockImplementation(abortableFetch);

      const explorer = createOpenCypherExplorer(
        createConnection({ fetchTimeoutMs: 1 }),
        createFeatureFlags(),
      );

      const error = await rejectionOf(
        explorer.rawQuery({ query: "MATCH (n) RETURN n LIMIT 10" }),
        FetchTimeoutError,
      );

      expect(error).toBeInstanceOf(FetchTimeoutError);
      expect(error.timeoutMs).toBe(1);
    });
  });
  describe("request routing", () => {
    it("sends a proxied connection's query to the same-origin openCypher endpoint", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(jsonResponse({ results: [] })),
      );

      const explorer = createOpenCypherExplorer(
        createConnection(),
        createFeatureFlags(),
      );
      await explorer.rawQuery({ query: "MATCH (n) RETURN n LIMIT 10" });

      expect(mockFetch).toHaveBeenCalledWith(
        new URL("http://localhost/openCypher"),
        expect.objectContaining({ method: "POST" }),
      );
    });

    it("sends a direct connection's query to the database without proxy headers", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(jsonResponse({ results: [] })),
      );

      const explorer = createOpenCypherExplorer(
        createConnection({ proxyConnection: false }),
        createFeatureFlags(),
      );
      await explorer.rawQuery({ query: "MATCH (n) RETURN n LIMIT 10" });

      expect(
        headersSentTo(mockFetch, "https://my-neptune:8182/openCypher"),
      ).toStrictEqual({
        "content-type": "application/json",
      });
    });

    it("requests a direct connection's summary from the database", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(jsonResponse({ results: [] })),
      );

      const explorer = createOpenCypherExplorer(
        createConnection({ proxyConnection: false }),
        createFeatureFlags(),
      );
      await explorer.fetchSchema();

      expect(mockFetch).toHaveBeenCalledWith(
        new URL("https://my-neptune:8182/pg/statistics/summary?mode=basic"),
        expect.objectContaining({ method: "GET" }),
      );
    });
  });
});
