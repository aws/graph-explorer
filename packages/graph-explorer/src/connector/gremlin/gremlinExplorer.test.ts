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

import { normalizeConnection, transformLegacyConnection } from "@/connections";
import { DatabaseTimeoutError, FetchTimeoutError } from "@/utils";
import {
  abortableFetch,
  bodySentTo,
  headersSentTo,
  stubDocumentUrl,
  rejectionOf,
} from "@/utils/testing";

import { createGremlinExplorer } from "./gremlinExplorer";

function createConnection(
  overrides?: Partial<NormalizedConnection>,
): NormalizedConnection {
  return {
    queryEngine: "gremlin",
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

const emptyGremlinList = {
  result: {
    data: { "@type": "g:List", "@value": [{ "@type": "g:Map", "@value": [] }] },
  },
};

describe("createGremlinExplorer", () => {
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
          Promise.resolve(jsonResponse(emptyGremlinList)),
        );

      const explorer = createGremlinExplorer(
        createConnection(),
        createFeatureFlags(),
      );
      await explorer.fetchSchema();

      expect(mockFetch).toHaveBeenCalledWith(
        new URL("http://localhost/pg/statistics/summary?mode=basic"),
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
            : jsonResponse(emptyGremlinList),
        );
      });

      const explorer = createGremlinExplorer(
        createConnection(),
        createFeatureFlags(),
      );
      const schema = await explorer.fetchSchema();

      expect(schema.totalVertices).toBe(0);
      expect(schema.totalEdges).toBe(0);
    });
  });

  describe("rawQuery", () => {
    it("throws DatabaseTimeoutError for a Gremlin Server evaluation timeout", async () => {
      // Captured from a local `tinkerpop/gremlin-server:3.8` container after
      // a query exceeded the server's `evaluationTimeout`.
      mockFetch.mockResolvedValue(
        new Response(
          JSON.stringify({
            message:
              "Evaluation exceeded the configured 'evaluationTimeout' threshold of 30000 ms or evaluation was otherwise cancelled directly for request [...]",
            "Exception-Class": "java.util.concurrent.TimeoutException",
            exceptions: ["java.util.concurrent.TimeoutException"],
            requestId: "65a196b9-48a3-48c0-911a-b73ae7903f04",
          }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        ),
      );

      const explorer = createGremlinExplorer(
        createConnection(),
        createFeatureFlags(),
      );

      const error = await rejectionOf(
        explorer.rawQuery({ query: "g.V().limit(10)" }),
        DatabaseTimeoutError,
      );

      expect(error).toBeInstanceOf(DatabaseTimeoutError);
      expect(error.databaseCode).toBe("java.util.concurrent.TimeoutException");
    });

    it("throws FetchTimeoutError when the connection's fetch timeout is exceeded", async () => {
      mockFetch.mockImplementation(abortableFetch);

      const explorer = createGremlinExplorer(
        createConnection({ fetchTimeoutMs: 1 }),
        createFeatureFlags(),
      );

      const error = await rejectionOf(
        explorer.rawQuery({ query: "g.V().limit(10)" }),
        FetchTimeoutError,
      );

      expect(error).toBeInstanceOf(FetchTimeoutError);
      expect(error.timeoutMs).toBe(1);
    });
  });
  describe("request routing", () => {
    it("sends a proxy connection's query to the Graph Explorer server with a queryId", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(jsonResponse(emptyGremlinList)),
      );

      const explorer = createGremlinExplorer(
        createConnection(),
        createFeatureFlags(),
      );
      await explorer.rawQuery({ query: "g.V().limit(10)" });

      expect(
        headersSentTo(mockFetch, "http://localhost/gremlin"),
      ).toStrictEqual({
        "content-type": "application/json",
        accept: "application/vnd.gremlin-v3.0+json",
        "graph-db-connection-url": "https://my-neptune:8182",
        "db-query-logging-enabled": "false",
        queryid: expect.any(String),
      });
    });

    it("sends a proxied IAM connection stored by an earlier version through the Graph Explorer server", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(jsonResponse(emptyGremlinList)),
      );
      const connection = normalizeConnection(
        transformLegacyConnection({
          url: "http://proxy.example.com",
          proxyConnection: true,
          graphDbUrl: "https://neptune:8182/",
          awsAuthEnabled: true,
          awsRegion: "us-east-1",
          serviceType: "neptune-db",
        }),
      );

      const explorer = createGremlinExplorer(connection, createFeatureFlags());
      await explorer.rawQuery({ query: "g.V().limit(10)" });

      expect(
        headersSentTo(mockFetch, "http://localhost/gremlin"),
      ).toStrictEqual({
        "content-type": "application/json",
        accept: "application/vnd.gremlin-v3.0+json",
        "graph-db-connection-url": "https://neptune:8182",
        "db-query-logging-enabled": "false",
        "aws-neptune-region": "us-east-1",
        "service-type": "neptune-db",
        queryid: expect.any(String),
      });
    });

    it("sends a direct connection's query to the database without proxy headers", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(jsonResponse(emptyGremlinList)),
      );

      const explorer = createGremlinExplorer(
        createConnection({ proxyConnection: false }),
        createFeatureFlags(),
      );
      await explorer.rawQuery({ query: "g.V().limit(10)" });

      expect(
        headersSentTo(mockFetch, "https://my-neptune:8182/gremlin"),
      ).toStrictEqual({
        "content-type": "text/plain",
        accept: "application/vnd.gremlin-v3.0+json",
      });
    });

    it("sends a direct connection stored by an earlier version to its url without proxy or IAM headers", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(jsonResponse(emptyGremlinList)),
      );
      // An earlier version's form kept the IAM fields when the proxy box was
      // unchecked, and sent the AWS headers straight to the database.
      const connection = normalizeConnection(
        transformLegacyConnection({
          url: "https://db.example.com:8182/",
          proxyConnection: false,
          graphDbUrl: "",
          awsAuthEnabled: true,
          awsRegion: "us-east-1",
          serviceType: "neptune-db",
        }),
      );

      const explorer = createGremlinExplorer(connection, createFeatureFlags());
      await explorer.rawQuery({ query: "g.V().limit(10)" });

      expect(
        headersSentTo(mockFetch, "https://db.example.com:8182/gremlin"),
      ).toStrictEqual({
        "content-type": "text/plain",
        accept: "application/vnd.gremlin-v3.0+json",
      });
    });

    it("sends a proxy connection's query in the gremlin field as gremlin-lang", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(jsonResponse(emptyGremlinList)),
      );

      const explorer = createGremlinExplorer(
        createConnection(),
        createFeatureFlags(),
      );
      await explorer.rawQuery({ query: "g.V().limit(10)" });

      expect(bodySentTo(mockFetch, "http://localhost/gremlin")).toBe(
        JSON.stringify({
          gremlin: "g.V().limit(10)",
          language: "gremlin-lang",
        }),
      );
    });

    it("sends a direct connection's query in the gremlin field as gremlin-lang", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(jsonResponse(emptyGremlinList)),
      );

      const explorer = createGremlinExplorer(
        createConnection({ proxyConnection: false }),
        createFeatureFlags(),
      );
      await explorer.rawQuery({ query: "g.V().limit(10)" });

      expect(bodySentTo(mockFetch, "https://my-neptune:8182/gremlin")).toBe(
        JSON.stringify({
          gremlin: "g.V().limit(10)",
          language: "gremlin-lang",
        }),
      );
    });

    it("asks for gremlin-lang on every query a direct connection's schema sync sends", async () => {
      // One label of each kind, so schema sync also sends its attribute queries.
      const oneLabel = {
        result: {
          data: {
            "@type": "g:List",
            "@value": [
              {
                "@type": "g:Map",
                "@value": ["person", { "@type": "g:Int64", "@value": 1 }],
              },
            ],
          },
        },
      };
      mockFetch.mockImplementation((_input, init) =>
        Promise.resolve(
          jsonResponse(
            typeof init?.body === "string" && init.body.includes("groupCount")
              ? oneLabel
              : emptyGremlinList,
          ),
        ),
      );

      await createGremlinExplorer(
        createConnection({ proxyConnection: false }),
        createFeatureFlags(),
      ).fetchSchema();

      const bodies = mockFetch.mock.calls
        .filter(
          ([input]) =>
            input instanceof URL &&
            input.href === "https://my-neptune:8182/gremlin",
        )
        .map(([, init]) => init?.body)
        .filter(body => typeof body === "string")
        .map((body): unknown => JSON.parse(body));
      expect(bodies.length).toBeGreaterThanOrEqual(4);
      for (const body of bodies) {
        expect(body).toMatchObject({ language: "gremlin-lang" });
      }
    });

    it("requests a direct connection's summary from the database", async () => {
      mockFetch.mockImplementation(() =>
        Promise.resolve(jsonResponse(emptyGremlinList)),
      );

      const explorer = createGremlinExplorer(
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
