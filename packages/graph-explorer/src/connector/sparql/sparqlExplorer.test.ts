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

import { createVertexId } from "@/core";
import { DatabaseTimeoutError, FetchTimeoutError } from "@/utils";
import {
  abortableFetch,
  headersSentTo,
  stubDocumentUrl,
  rejectionOf,
} from "@/utils/testing";

import type { BlankNodesMap } from "./types";

import { createSparqlExplorer } from "./sparqlExplorer";

function createConnection(
  overrides?: Partial<NormalizedConnection>,
): NormalizedConnection {
  return {
    queryEngine: "sparql",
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

function isSparqlRequest(input: RequestInfo | URL) {
  return input instanceof URL && input.pathname === "/sparql";
}

describe("createSparqlExplorer", () => {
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
            numDistinctSubjects: 10,
            numQuads: 5,
            numClasses: 1,
            classes: ["http://example.org/Person"],
            predicates: [{ "http://example.org/knows": 5 }],
          },
        },
      };
      mockFetch
        .mockResolvedValueOnce(jsonResponse(summaryResponse))
        .mockImplementation(() =>
          Promise.resolve(jsonResponse({ results: { bindings: [] } })),
        );

      const explorer = createSparqlExplorer(
        createConnection(),
        createFeatureFlags(),
        new Map(),
      );
      await explorer.fetchSchema();

      expect(mockFetch).toHaveBeenCalledWith(
        new URL("http://localhost/rdf/statistics/summary?mode=basic"),
        expect.objectContaining({ method: "GET" }),
      );
    });

    it("falls back to query-based discovery when summary API fails", async () => {
      // The server logger also calls fetch, so route by path, not call order.
      mockFetch.mockImplementation(input => {
        const url = new URL(input instanceof Request ? input.url : input);
        return Promise.resolve(
          url.pathname.endsWith("/statistics/summary")
            ? new Response("Not Found", {
                status: 404,
                headers: { "Content-Type": "text/plain" },
              })
            : jsonResponse({ results: { bindings: [] } }),
        );
      });

      const explorer = createSparqlExplorer(
        createConnection(),
        createFeatureFlags(),
        new Map(),
      );
      const schema = await explorer.fetchSchema();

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

      const explorer = createSparqlExplorer(
        createConnection(),
        createFeatureFlags(),
        new Map(),
      );

      const error = await rejectionOf(
        explorer.rawQuery({ query: "SELECT * WHERE { ?s ?p ?o } LIMIT 10" }),
        DatabaseTimeoutError,
      );

      expect(error).toBeInstanceOf(DatabaseTimeoutError);
      expect(error.databaseCode).toBe("TimeLimitExceededException");
    });

    it("throws FetchTimeoutError when the connection's fetch timeout is exceeded", async () => {
      mockFetch.mockImplementation(abortableFetch);

      const explorer = createSparqlExplorer(
        createConnection({ fetchTimeoutMs: 1 }),
        createFeatureFlags(),
        new Map(),
      );

      const error = await rejectionOf(
        explorer.rawQuery({ query: "SELECT * WHERE { ?s ?p ?o } LIMIT 10" }),
        FetchTimeoutError,
      );

      expect(error).toBeInstanceOf(FetchTimeoutError);
      expect(error.timeoutMs).toBe(1);
    });
  });
  describe("request routing", () => {
    it("sends a proxy connection's keyword search to the Graph Explorer server with a queryId", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(
          jsonResponse({ head: { vars: [] }, results: { bindings: [] } }),
        ),
      );

      const explorer = createSparqlExplorer(
        createConnection(),
        createFeatureFlags(),
        new Map(),
      );
      await explorer.keywordSearch({ searchTerm: "person" });

      expect(mockFetch).toHaveBeenCalledWith(
        new URL("http://localhost/sparql"),
        expect.objectContaining({
          headers: expect.objectContaining({
            "graph-db-connection-url": "https://my-neptune:8182",
            queryId: expect.any(String),
          }),
        }),
      );
    });

    it("sends a direct connection's keyword search to the database without proxy headers", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(
          jsonResponse({ head: { vars: [] }, results: { bindings: [] } }),
        ),
      );

      const explorer = createSparqlExplorer(
        createConnection({ proxyConnection: false }),
        createFeatureFlags(),
        new Map(),
      );
      await explorer.keywordSearch({ searchTerm: "person" });

      expect(
        headersSentTo(mockFetch, "https://my-neptune:8182/sparql"),
      ).toStrictEqual({
        accept: "application/sparql-results+json",
        "content-type": "application/x-www-form-urlencoded",
      });
    });

    it("requests a direct connection's summary from the database", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(
          jsonResponse({ head: { vars: [] }, results: { bindings: [] } }),
        ),
      );

      const explorer = createSparqlExplorer(
        createConnection({ proxyConnection: false }),
        createFeatureFlags(),
        new Map(),
      );
      await explorer.fetchSchema();

      expect(mockFetch).toHaveBeenCalledWith(
        new URL("https://my-neptune:8182/rdf/statistics/summary?mode=basic"),
        expect.objectContaining({ method: "GET" }),
      );
    });
  });

  describe("neighbor expansion", () => {
    it("counts an edge-only blank node neighbor through the blank node path", async () => {
      const sourceId = "http://example.org/laureate/259";
      const blankNodeId = "d31718c5856d46f9aa8963926f0fd13299";
      const neighborsBody = {
        head: { vars: ["subject", "predicate", "object"] },
        results: {
          bindings: [
            {
              subject: { type: "uri", value: sourceId },
              predicate: {
                type: "uri",
                value: "http://example.org/deathPlace",
              },
              object: { type: "bnode", value: blankNodeId },
            },
          ],
        },
      };
      const emptyBody = { head: { vars: [] }, results: { bindings: [] } };
      let sparqlRequests = 0;
      mockFetch.mockImplementation(input => {
        const isFirstSparqlRequest =
          isSparqlRequest(input) && sparqlRequests++ === 0;
        return Promise.resolve(
          jsonResponse(isFirstSparqlRequest ? neighborsBody : emptyBody),
        );
      });

      const blankNodes: BlankNodesMap = new Map();
      const explorer = createSparqlExplorer(
        createConnection(),
        createFeatureFlags(),
        blankNodes,
      );

      const neighbors = await explorer.fetchNeighbors({
        vertexId: createVertexId(sourceId),
      });
      const counts = await explorer.neighborCounts({
        vertexIds: neighbors.vertices.map(v => v.id),
      });
      const sentQueries = mockFetch.mock.calls
        .filter(([input]) => isSparqlRequest(input))
        .slice(1)
        .map(([, init]) =>
          typeof init?.body === "string" ? decodeURIComponent(init.body) : "",
        );

      expect(neighbors.vertices.map(v => v.isBlankNode)).toStrictEqual([true]);
      expect(blankNodes.has(createVertexId(blankNodeId))).toBe(true);
      expect(sentQueries.length).toBeGreaterThan(0);
      expect(
        sentQueries.some(query => query.includes(`<${blankNodeId}>`)),
      ).toBe(false);
      expect(
        sentQueries.some(query => query.includes("isBlank(?neighbor)")),
      ).toBe(true);
      expect(counts.counts.map(c => c.vertexId)).toStrictEqual([
        createVertexId(blankNodeId),
      ]);
    });
  });
});
