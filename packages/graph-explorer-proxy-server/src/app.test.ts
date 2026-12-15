import type * as NodeFetch from "node-fetch";

import fs from "fs";
import os from "os";
import path from "path";
import { Readable } from "stream";
import request from "supertest";
import { inspect } from "util";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { z } from "zod";

import type { HostCheck } from "./host-check.ts";
import type { Origin } from "./url-settings.ts";

import { createApp, resolveEndpointUrl } from "./app.ts";
import { blockedLookupErrorCode, dbAgentFor } from "./blocked-addresses.ts";
import { resolveDefaultConnection } from "./default-connection.ts";
import { RejectedRequestBodyError } from "./errors.ts";
import { createLogger } from "./logging.ts";
import {
  allowedDbOriginsOf,
  corsOriginsOf,
  createTestEnvironment,
  defaultConnectionUrlOf,
} from "./testing.ts";

// node-fetch is globally mocked in test-setup.ts
const { default: fetch } = await import("node-fetch");
const mockFetch = vi.mocked(fetch);
// test-setup.ts mocks node-fetch's exports, so take the real Response class.
const { Response: NodeFetchResponse } =
  await vi.importActual<typeof NodeFetch>("node-fetch");

const testVersion = "1.2.3";

function createTestApp(
  configPath = ".",
  corsOrigin?: Origin[],
  allowedDbOrigins?: ReadonlySet<Origin>,
  hostCheck?: HostCheck,
) {
  const app = createApp({
    configPath,
    defaultConnection: { kind: "not-configured" },
    staticFilesVirtualPath: "/explorer",
    staticFilesPath: ".",
    version: testVersion,
    corsOrigin,
    allowedDbOrigins,
    hostCheck,
  });
  app.locals.logger = createLogger(createTestEnvironment());
  return app;
}

const graphDbUrl = "https://my-graph-db.example.com:8182";

function dbHeaders(overrides: Record<string, string> = {}) {
  return {
    "graph-db-connection-url": graphDbUrl,
    ...overrides,
  };
}

/** Every route that forwards a request to the database named in the headers. */
const forwardingRoutes = [
  { method: "post", route: "/sparql", body: { query: "test" } },
  { method: "post", route: "/gremlin", body: { gremlin: "test" } },
  { method: "post", route: "/openCypher", body: { query: "test" } },
  { method: "get", route: "/summary", body: undefined },
  { method: "get", route: "/pg/statistics/summary", body: undefined },
  { method: "get", route: "/rdf/statistics/summary", body: undefined },
] as const;

/** Creates a node-fetch Response whose body streams `body`, as fetchData pipes it. */
function createMockFetchResponse(
  body: string,
  status = 200,
  headers: Record<string, string> = {},
) {
  return new NodeFetchResponse(Readable.from([body]), { status, headers });
}

function mockFetchOnce(body = "ok", status = 200, headers = {}) {
  mockFetch.mockResolvedValueOnce(
    createMockFetchResponse(body, status, headers),
  );
}

const queryRoutes = ["sparql", "gremlin", "openCypher"] as const;

/** The JSON body a query route reads its query from. */
function queryBody(route: (typeof queryRoutes)[number], query: string) {
  return route === "gremlin" ? { gremlin: query } : { query };
}

/** The parts of an outbound fetch's options these tests read. */
const SentFetchOptionsSchema = z.object({
  headers: z.record(z.string(), z.string()),
  body: z.string().optional(),
  redirect: z.string().optional(),
  agent: z.unknown(),
});
type SentFetchOptions = z.infer<typeof SentFetchOptionsSchema>;

/**
 * Returns the request options of the single outbound fetch to the given path.
 *
 * Selected by URL rather than by call index because a query cancellation from
 * an abandoned request can be recorded after the test that triggered it,
 * landing in `mock.calls[0]` for whichever test runs next.
 *
 * The length assertion is what makes this stricter than the indexing it
 * replaced: it fails on a missing call and on an unexpected second call to the
 * same path, where reading an index silently accepted both.
 */
function fetchOptionsFor(endpointPath: string): SentFetchOptions {
  const url = `${graphDbUrl}/${endpointPath}`;
  // The proxy always passes url.href, so anything else is a test setup mistake
  const calledUrls = mockFetch.mock.calls.map(([calledUrl]) =>
    typeof calledUrl === "string" ? calledUrl : "(non-string url)",
  );
  const matches = mockFetch.mock.calls.filter(
    (_, index) =>
      calledUrls[index] === url || calledUrls[index].startsWith(`${url}?`),
  );
  expect(
    matches,
    `expected exactly one fetch to ${url}, called: ${calledUrls.join(", ") || "(none)"}`,
  ).toHaveLength(1);
  return SentFetchOptionsSchema.parse(matches[0][1]);
}

/** The parts of a forwarded Gremlin request body these tests read. */
const SentGremlinBodySchema = z.object({
  gremlin: z.string(),
  queryId: z.string().optional(),
});

/** The body the error handler sends, keeping every field it sets. */
const ErrorResponseBodySchema = z.object({
  error: z.looseObject({ status: z.number(), message: z.string() }),
});

/** Returns the `error` object of an error response's JSON body. */
function errorOf(response: { body: unknown }) {
  return ErrorResponseBodySchema.parse(response.body).error;
}

describe("createApp", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  // ── CORS ────────────────────────────────────────────────────────────

  describe("CORS", () => {
    it("does not allow cross-origin requests by default", async () => {
      const app = createTestApp();
      const response = await request(app)
        .get("/status")
        .set("Origin", "http://example.com");

      expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    });

    it("does not set CORS headers on preflight by default", async () => {
      const app = createTestApp();
      const response = await request(app)
        .options("/status")
        .set("Origin", "http://example.com")
        .set("Access-Control-Request-Method", "POST");

      expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    });

    it("does not set origin header when request has no Origin", async () => {
      const app = createTestApp();
      const response = await request(app).get("/status");

      expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    });

    it("sets the configured corsOrigin when provided", async () => {
      const app = createTestApp(
        ".",
        corsOriginsOf("https://my-app.example.com"),
      );
      const response = await request(app)
        .get("/status")
        .set("Origin", "https://my-app.example.com");

      expect(response.headers["access-control-allow-origin"]).toBe(
        "https://my-app.example.com",
      );
    });

    it("sets the configured origin as a fixed header for single-origin config", async () => {
      const app = createTestApp(
        ".",
        corsOriginsOf("https://my-app.example.com"),
      );
      const response = await request(app)
        .get("/status")
        .set("Origin", "https://evil.example.com");

      // The cors library sets a fixed Access-Control-Allow-Origin header
      // when origin is a string. The browser enforces the mismatch by
      // blocking the response when the header doesn't match the page origin.
      expect(response.headers["access-control-allow-origin"]).toBe(
        "https://my-app.example.com",
      );
    });

    it("returns the configured origin on preflight regardless of the requesting origin", async () => {
      const app = createTestApp(
        ".",
        corsOriginsOf("https://my-app.example.com"),
      );
      const response = await request(app)
        .options("/status")
        .set("Origin", "https://evil.example.com")
        .set("Access-Control-Request-Method", "POST");

      expect(response.headers["access-control-allow-origin"]).toBe(
        "https://my-app.example.com",
      );
    });

    it("reflects the matching origin when multiple origins are configured", async () => {
      const app = createTestApp(
        ".",
        corsOriginsOf("https://app-a.example.com,https://app-b.example.com"),
      );
      const response = await request(app)
        .get("/status")
        .set("Origin", "https://app-b.example.com");

      expect(response.headers["access-control-allow-origin"]).toBe(
        "https://app-b.example.com",
      );
    });

    it("does not reflect a non-matching origin when multiple origins are configured", async () => {
      const app = createTestApp(
        ".",
        corsOriginsOf("https://app-a.example.com,https://app-b.example.com"),
      );
      const response = await request(app)
        .get("/status")
        .set("Origin", "https://evil.example.com");

      expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    });

    it("only allows GET and POST methods when corsOrigin is configured", async () => {
      const app = createTestApp(".", corsOriginsOf("http://example.com"));
      const response = await request(app)
        .options("/status")
        .set("Origin", "http://example.com")
        .set("Access-Control-Request-Method", "DELETE");

      expect(response.headers["access-control-allow-methods"]).toBe("GET,POST");
    });

    it("sets preflight max-age cache header when corsOrigin is configured", async () => {
      const app = createTestApp(".", corsOriginsOf("http://example.com"));
      const response = await request(app)
        .options("/status")
        .set("Origin", "http://example.com")
        .set("Access-Control-Request-Method", "POST");

      expect(response.headers["access-control-max-age"]).toBe("86400");
    });

    it("only forwards content-type from upstream responses", async () => {
      mockFetchOnce(JSON.stringify({ results: [] }), 200, {
        "content-type": "application/json",
        "access-control-allow-origin": "https://upstream.example.com",
        "transfer-encoding": "chunked",
        server: "Neptune/1.0",
        "x-request-id": "abc-123",
      });

      const app = createTestApp();
      const response = await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT 1" });

      expect(response.headers["content-type"]).toContain("application/json");
      expect(response.headers["access-control-allow-origin"]).toBeUndefined();
      expect(response.headers["server"]).toBeUndefined();
      expect(response.headers["x-request-id"]).toBeUndefined();
    });
  });

  // ── Static routes ──────────────────────────────────────────────────

  it("GET /status returns 200 OK", async () => {
    const app = createTestApp();
    const response = await request(app).get("/status");
    expect(response.status).toBe(200);
    expect(response.text).toBe("OK");
  });

  it("unknown routes return 404", async () => {
    const app = createTestApp();
    const response = await request(app).get("/nonexistent");
    expect(response.status).toBe(404);
  });

  describe("GET /defaultConnection", () => {
    const defaultConnection = resolveDefaultConnection({
      PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf("https://db:8182"),
    });
    const defaultConnectionJson =
      '{"GRAPH_EXP_CONNECTION_URL":"https://db:8182","GRAPH_EXP_USING_PROXY_SERVER":false}';

    it("serves the in-memory Default Connection as JSON", async () => {
      const app = createApp({
        configPath: ".",
        defaultConnection,
        staticFilesVirtualPath: "/explorer",
        staticFilesPath: ".",
      });
      app.locals.logger = createLogger(createTestEnvironment());

      const response = await request(app).get("/defaultConnection");

      expect(response.status).toBe(200);
      expect(response.type).toBe("application/json");
      expect(response.text).toBe(defaultConnectionJson);
    });

    it("serves a URL holding a quote as valid JSON", async () => {
      const url = 'https://db:8182/a"b';
      const app = createApp({
        configPath: ".",
        defaultConnection: resolveDefaultConnection({
          PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf(url),
        }),
        staticFilesVirtualPath: "/explorer",
        staticFilesPath: ".",
      });
      app.locals.logger = createLogger(createTestEnvironment());

      const response = await request(app).get("/defaultConnection");

      expect(JSON.parse(response.text)).toMatchObject({
        GRAPH_EXP_CONNECTION_URL: url,
      });
    });

    it("prefers the in-memory Default Connection over defaultConnection.json", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-app-test-"));
      try {
        fs.writeFileSync(
          path.join(tmpDir, "defaultConnection.json"),
          JSON.stringify({ GRAPH_EXP_CONNECTION_URL: "https://mounted:8182" }),
        );
        const app = createApp({
          configPath: tmpDir,
          defaultConnection,
          staticFilesVirtualPath: "/explorer",
          staticFilesPath: ".",
        });
        app.locals.logger = createLogger(createTestEnvironment());

        const response = await request(app).get("/defaultConnection");

        expect(response.text).toBe(defaultConnectionJson);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it("returns 404 without a connection, even with defaultConnection.json", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-app-test-"));
      try {
        fs.writeFileSync(
          path.join(tmpDir, "defaultConnection.json"),
          JSON.stringify({ GRAPH_EXP_CONNECTION_URL: "https://mounted:8182" }),
        );
        const app = createApp({
          configPath: tmpDir,
          defaultConnection: { kind: "no-connection" },
          staticFilesVirtualPath: "/explorer",
          staticFilesPath: ".",
        });
        app.locals.logger = createLogger(createTestEnvironment());

        const response = await request(app).get("/defaultConnection");

        expect(response.status).toBe(404);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it("returns 404 with neither", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-app-test-"));
      try {
        const response = await request(createTestApp(tmpDir)).get(
          "/defaultConnection",
        );

        expect(response.status).toBe(404);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  it("GET /defaultConnection serves defaultConnection.json from configPath", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-app-test-"));
    try {
      const connectionData = { endpoint: "https://example:8182" };
      fs.writeFileSync(
        path.join(tmpDir, "defaultConnection.json"),
        JSON.stringify(connectionData),
      );
      const app = createTestApp(tmpDir);
      const response = await request(app).get("/defaultConnection");
      expect(response.status).toBe(200);
      expect(response.body).toEqual(connectionData);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // ── Host check ────────────────────────────────────────────────────

  describe("host check", () => {
    it("refuses a request addressed to another hostname", async () => {
      const app = createTestApp(".", undefined, undefined, {
        allowedHost: undefined,
      });
      const response = await request(app)
        .get("/status")
        .set("Host", "other.example.test");

      expect(response.status).toBe(403);
      expect(errorOf(response).message).toContain(
        "This server answers only requests addressed to localhost, a .localhost name, or an IP address. Open Graph Explorer at localhost, or set HOST to the hostname you use, without a port, and restart the server.",
      );
    });

    it("refuses another hostname before serving the default connection", async () => {
      const app = createTestApp(".", undefined, undefined, {
        allowedHost: undefined,
      });
      const response = await request(app)
        .get("/defaultConnection")
        .set("Host", "other.example.test");

      expect(response.status).toBe(403);
    });

    it("answers a request addressed to localhost", async () => {
      const app = createTestApp(".", undefined, undefined, {
        allowedHost: undefined,
      });
      const response = await request(app)
        .get("/status")
        .set("Host", "localhost:8080");

      expect(response.status).toBe(200);
      expect(response.text).toBe("OK");
    });

    it("answers a request addressed to the HOST name", async () => {
      const app = createTestApp(".", undefined, undefined, {
        allowedHost: "graph.example.test",
      });
      const response = await request(app)
        .get("/status")
        .set("Host", "graph.example.test:8080");

      expect(response.status).toBe(200);
    });

    it("answers any hostname when the check is off", async () => {
      const app = createTestApp();
      const response = await request(app)
        .get("/status")
        .set("Host", "other.example.test");

      expect(response.status).toBe(200);
    });
  });

  // ── Static mount redirect ─────────────────────────────────────────

  describe("static mount redirect", () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-static-test-"));
      fs.writeFileSync(
        path.join(tmpDir, "index.html"),
        "<html>explorer</html>",
      );
      fs.mkdirSync(path.join(tmpDir, "assets"));
      fs.writeFileSync(
        path.join(tmpDir, "assets", "app.js"),
        "console.log('ok');",
      );
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    function createStaticTestApp(staticFilesVirtualPath = "/explorer") {
      const app = createApp({
        configPath: ".",
        defaultConnection: { kind: "not-configured" },
        staticFilesVirtualPath,
        staticFilesPath: tmpDir,
        version: testVersion,
      });
      app.locals.logger = createLogger(createTestEnvironment());
      return app;
    }

    it("redirects the bare mount path with a relative Location", async () => {
      const response = await request(createStaticTestApp()).get("/explorer");

      expect(response.status).toBe(301);
      expect(response.headers["location"]).toBe("explorer/");
    });

    it("uses the last segment of a multi-segment mount path", async () => {
      const response = await request(createStaticTestApp("/ui/graph")).get(
        "/ui/graph",
      );

      expect(response.status).toBe(301);
      // Resolved against "/ui/graph" this gives "/ui/graph/".
      expect(response.headers["location"]).toBe("graph/");
    });

    it("serves index.html for a multi-segment mount path", async () => {
      const response = await request(createStaticTestApp("/ui/graph")).get(
        "/ui/graph/",
      );

      expect(response.status).toBe(200);
      expect(response.text).toContain("explorer");
    });

    it("serves index.html for the trailing-slash form without redirecting", async () => {
      const response = await request(createStaticTestApp()).get("/explorer/");

      expect(response.status).toBe(200);
      expect(response.text).toContain("explorer");
    });

    it("serves an asset beneath the mount path", async () => {
      const response = await request(createStaticTestApp()).get(
        "/explorer/assets/app.js",
      );

      expect(response.status).toBe(200);
      expect(response.text).toContain("console.log");
    });

    it("does not shadow an API route mounted at root", async () => {
      const response = await request(createStaticTestApp()).get("/status");

      expect(response.status).toBe(200);
      expect(response.text).toBe("OK");
    });
  });

  // ── Client log route ───────────────────────────────────────────────

  describe("POST /logger", () => {
    it("returns 400 when the level is missing", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post("/logger")
        .send({ message: "msg" });
      expect(response.status).toBe(400);
      expect(errorOf(response).message).toContain("level");
    });

    it("returns 400 when the message is missing", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post("/logger")
        .send({ level: "info" });
      expect(response.status).toBe(400);
      expect(errorOf(response).message).toContain("message");
    });

    it("returns 400 when the message is empty", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post("/logger")
        .send({ level: "info", message: "" });
      expect(response.status).toBe(400);
      expect(errorOf(response).message).toContain("message");
    });

    it("returns 400 for an unknown log level", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post("/logger")
        .send({ level: "verbose", message: "msg" });
      expect(response.status).toBe(400);
      expect(errorOf(response).message).toContain("level");
    });

    it.each([
      "constructor",
      "__proto__",
      "toString",
      "hasOwnProperty",
      "fatal",
    ])(
      "returns 400 and writes no client entry for the level %s, which is outside the client levels",
      async level => {
        const app = createTestApp();
        const levelSpies = (
          ["fatal", "error", "warn", "info", "debug", "trace"] as const
        ).map(name => vi.spyOn(app.locals.logger, name));

        const response = await request(app)
          .post("/logger")
          .send({ level, message: "msg" });

        expect(response.status).toBe(400);
        expect(errorOf(response).message).toContain("level");
        for (const spy of levelSpies) {
          expect(spy).not.toHaveBeenCalledWith(
            expect.objectContaining({ source: "client" }),
            expect.anything(),
          );
        }
      },
    );

    it("returns 400 when the message is longer than the limit", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post("/logger")
        .send({
          level: "info",
          message: "x".repeat(10_001),
        });
      expect(response.status).toBe(400);
      expect(errorOf(response).message).toContain("message");
    });

    it("returns 400 when the message is not a string", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post("/logger")
        .send({ level: "info", message: 123 });
      expect(response.status).toBe(400);
      expect(errorOf(response).message).toContain("message");
    });

    it("accepts a message of exactly 10,000 characters", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post("/logger")
        .send({ level: "info", message: "x".repeat(10_000) });
      expect(response.status).toBe(200);
    });

    it.each([
      ["application/x-www-form-urlencoded", "level=info&message=msg"],
      ["text/plain", "msg"],
      ["multipart/form-data; boundary=x", "--x--"],
    ])(
      "returns 415 and writes no client entry for a %s body",
      async (type, body) => {
        const app = createTestApp();
        const levelSpies = (
          ["error", "warn", "info", "debug", "trace"] as const
        ).map(level => vi.spyOn(app.locals.logger, level));

        const response = await request(app)
          .post("/logger")
          .set("Content-Type", type)
          .send(body);

        expect(response.status).toBe(415);
        expect(errorOf(response)).toStrictEqual({
          status: 415,
          message: "Content-Type must be application/json.",
        });
        for (const spy of levelSpies) {
          expect(spy).not.toHaveBeenCalledWith(
            expect.objectContaining({ source: "client" }),
            expect.anything(),
          );
        }
      },
    );

    it("returns 400 for the old header-only request", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post("/logger")
        .set("level", "info")
        .set("message", JSON.stringify("msg"));
      expect(response.status).toBe(400);
    });

    it.each(["error", "warn", "info", "debug", "trace"] as const)(
      "logs at the %s level",
      async level => {
        const app = createTestApp();
        const levelSpy = vi.spyOn(app.locals.logger, level);
        const response = await request(app)
          .post("/logger")
          .send({ level, message: "msg" });
        expect(response.status).toBe(200);
        expect(response.text).toBe("Log received.");
        expect(levelSpy).toHaveBeenCalledWith(
          { source: "client", clientLog: "msg" },
          "client log",
        );
      },
    );

    it("logs a message with backslashes and newlines unchanged", async () => {
      const app = createTestApp();
      const infoSpy = vi.spyOn(app.locals.logger, "info");
      await request(app)
        .post("/logger")
        .send({ level: "info", message: "C:\\Users\\kris\nnext line" });
      expect(infoSpy).toHaveBeenCalledWith(
        { source: "client", clientLog: "C:\\Users\\kris\nnext line" },
        "client log",
      );
    });

    it.each([
      ["DEL", "\u007f", "\\u007f"],
      ["the first C1 control", "\u0080", "\\u0080"],
      ["NEL", "\u0085", "\\u0085"],
      ["the last C1 control", "\u009f", "\\u009f"],
    ])("escapes %s in the logged message", async (_name, char, escaped) => {
      const app = createTestApp();
      const infoSpy = vi.spyOn(app.locals.logger, "info");
      const response = await request(app)
        .post("/logger")
        .send({ level: "info", message: `before${char}after` });
      expect(response.status).toBe(200);
      expect(infoSpy).toHaveBeenCalledWith(
        { source: "client", clientLog: `before${escaped}after` },
        "client log",
      );
    });

    it("escapes every control character in a message", async () => {
      const app = createTestApp();
      const infoSpy = vi.spyOn(app.locals.logger, "info");
      await request(app)
        .post("/logger")
        .send({ level: "info", message: "a\u007fb\u009fc" });
      expect(infoSpy).toHaveBeenCalledWith(
        { source: "client", clientLog: "a\\u007fb\\u009fc" },
        "client log",
      );
    });

    it("leaves characters next to the escaped ranges unchanged", async () => {
      const app = createTestApp();
      const infoSpy = vi.spyOn(app.locals.logger, "info");
      await request(app)
        .post("/logger")
        .send({ level: "info", message: "~\u00a0é✓" });
      expect(infoSpy).toHaveBeenCalledWith(
        { source: "client", clientLog: "~\u00a0é✓" },
        "client log",
      );
    });
  });

  // ── Request bodies the parser rejects ─────────────────────────────

  describe("request bodies the parser rejects", () => {
    // Short enough that the JSON parser's error message would quote it whole.
    const marker = "Xq7marker";

    function spyOnEveryLevel(app: ReturnType<typeof createTestApp>) {
      return (
        ["fatal", "error", "warn", "info", "debug", "trace"] as const
      ).map(level => vi.spyOn(app.locals.logger, level));
    }

    function postJson(app: ReturnType<typeof createTestApp>, body: string) {
      return request(app)
        .post("/gremlin")
        .set(dbHeaders())
        .set("Content-Type", "application/json")
        .send(body);
    }

    it.each([
      ["a syntax error after the marker", `{"query": "${marker}", oops}`],
      ["a body that is not an object or array", marker],
      [
        "a syntax error deep in a long body",
        `{"pad": "${"x".repeat(100)}", "query": ${marker}}`,
      ],
    ])(
      "keeps the body out of the logs and the response for %s",
      async (_, body) => {
        const app = createTestApp();
        const spies = spyOnEveryLevel(app);

        const response = await postJson(app, body);

        expect(response.status).toBe(400);
        expect(response.body).toStrictEqual({
          error: {
            type: "entity.parse.failed",
            status: 400,
            message: "Request body could not be parsed",
          },
        });
        const logged = spies
          .flatMap(spy => spy.mock.calls)
          .map(args => inspect(args, { depth: null }))
          .join("\n");
        expect(logged).not.toContain(marker);
      },
    );

    it("logs a RejectedRequestBodyError for a body it cannot parse", async () => {
      const app = createTestApp();
      const errorSpy = vi.spyOn(app.locals.logger, "error");

      await postJson(app, `{"query": "${marker}", oops}`);

      expect(errorSpy).toHaveBeenCalledWith(
        expect.any(RejectedRequestBodyError),
      );
    });

    it("responds 415 with the parser's message for an unsupported charset", async () => {
      const app = createTestApp();

      const response = await request(app)
        .post("/gremlin")
        .set(dbHeaders())
        .set("Content-Type", "application/json; charset=bogus")
        .send("{}");

      expect(response.status).toBe(415);
      expect(response.body).toStrictEqual({
        error: {
          type: "charset.unsupported",
          status: 415,
          message: 'unsupported charset "BOGUS"',
        },
      });
    });

    it("responds 413 for a body over the size limit", async () => {
      const app = createTestApp();
      const body = JSON.stringify({ pad: "x".repeat(51 * 1024 * 1024) });

      const response = await postJson(app, body);

      expect(response.status).toBe(413);
      expect(response.body).toStrictEqual({
        error: {
          type: "entity.too.large",
          status: 413,
          message: "request entity too large",
        },
      });
    });

    it("keeps the body out of the logs when a form body is rejected", async () => {
      const app = createTestApp();
      const spies = spyOnEveryLevel(app);
      const form = Array.from(
        { length: 1001 },
        (_, i) => `p${i}=${marker}`,
      ).join("&");

      const response = await request(app)
        .post("/gremlin")
        .set(dbHeaders())
        .set("Content-Type", "application/x-www-form-urlencoded")
        .send(form);

      expect(response.status).toBe(413);
      const logged = spies
        .flatMap(spy => spy.mock.calls)
        .map(args => inspect(args, { depth: null }))
        .join("\n");
      expect(logged).not.toContain(marker);
      expect(JSON.stringify(response.body)).not.toContain(marker);
    });
  });

  // ── Request header logging ────────────────────────────────────────

  describe("request header logging", () => {
    it("escapes a C1 control character in a logged header value", async () => {
      const app = createTestApp();
      const errorSpy = vi.spyOn(app.locals.logger, "error");

      const response = await request(app)
        .post("/sparql")
        .set("user-agent", "before\u0085after")
        .send({});

      expect(response.status).toBe(400);
      const headerCall = errorSpy.mock.calls.find(
        ([first]) =>
          typeof first === "string" && first.includes("Request headers"),
      );
      expect(headerCall).toBeDefined();
      const line = String(headerCall![1]);
      expect(line).toContain("user-agent: before");
      expect(line).toContain("\\u0085");
      expect(line).not.toMatch(/[\u007f-\u009f]/);
    });
  });

  // ── Query validation (400 cases) ──────────────────────────────────

  describe.each(queryRoutes)("POST /%s input validation", route => {
    it("returns 400 when query is missing but headers are present", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post(`/${route}`)
        .set(dbHeaders())
        .send({});
      expect(response.status).toBe(400);
    });

    it("returns 400 when neither query nor db headers are present", async () => {
      const app = createTestApp();
      const response = await request(app).post(`/${route}`).send({});
      expect(response.status).toBe(400);
    });

    it("returns 400 when query is present but db connection header is missing", async () => {
      mockFetchOnce();

      const app = createTestApp();
      const response = await request(app)
        .post(`/${route}`)
        .send(queryBody(route, "test query"));
      expect(response.status).toBe(400);
    });

    it("returns 400 when graph-db-connection-url is not a valid HTTP URL", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post(`/${route}`)
        .set({ "graph-db-connection-url": "ftp://not-http.example.com" })
        .send(queryBody(route, "test query"));
      expect(response.status).toBe(400);
    });
  });

  describe.each([
    { route: "sparql", error: "[Proxy]SPARQL: Query not provided" },
    { route: "openCypher", error: "[Proxy]OpenCypher: query not provided" },
  ])("POST /$route with a query that is not a string", ({ route, error }) => {
    it.each([
      { kind: "a number", query: 42 },
      { kind: "an array", query: ["MATCH (n) RETURN n"] },
    ])("returns 400 without fetching for $kind", async ({ kind, query }) => {
      const host = `non-string-${kind.replace(/\W/g, "-")}.example.com`;
      const app = createTestApp();
      const response = await request(app)
        .post(`/${route}`)
        .set(dbHeaders({ "graph-db-connection-url": `https://${host}:8182` }))
        .send({ query });

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ error });
      expect(mockFetch).not.toHaveBeenCalledWith(
        expect.stringContaining(host),
        expect.anything(),
      );
    });
  });

  // ── Database URLs carrying userinfo ───────────────────────────────

  describe("graph-db-connection-url with embedded credentials", () => {
    const credentialedUrl = `https://someone:hunter2@my-graph-db.example.com:8182`;

    it.each([
      { method: "post", route: "/sparql", body: { query: "test" } },
      { method: "post", route: "/gremlin", body: { gremlin: "test" } },
      { method: "post", route: "/openCypher", body: { query: "test" } },
      { method: "get", route: "/summary", body: undefined },
      { method: "get", route: "/pg/statistics/summary", body: undefined },
      { method: "get", route: "/rdf/statistics/summary", body: undefined },
    ] as const)(
      "$method $route returns 400 without fetching",
      async ({ method, route, body }) => {
        const app = createTestApp();
        const req = request(app)
          [method](route)
          .set(dbHeaders({ "graph-db-connection-url": credentialedUrl }));
        const response = body ? await req.send(body) : await req;

        expect(response.status).toBe(400);
        expect(errorOf(response).message).toContain(
          "Must not include a username or password",
        );
        expect(mockFetch).not.toHaveBeenCalledWith(
          expect.stringContaining("my-graph-db.example.com"),
          expect.anything(),
        );
      },
    );

    it("rejects a URL carrying only a username", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post("/gremlin")
        .set({
          "graph-db-connection-url": "https://someone@my-graph-db.example.com",
        })
        .send({ gremlin: "test" });

      expect(response.status).toBe(400);
      expect(errorOf(response).message).toContain(
        "Must not include a username or password",
      );
      expect(mockFetch).not.toHaveBeenCalledWith(
        expect.stringContaining("my-graph-db.example.com"),
        expect.anything(),
      );
    });

    it("does not echo the rejected value back to the client", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post("/gremlin")
        .set(dbHeaders({ "graph-db-connection-url": credentialedUrl }))
        .send({ gremlin: "test" });

      expect(JSON.stringify(response.body)).not.toContain("hunter2");
    });

    it("still accepts a URL without userinfo", async () => {
      mockFetchOnce();

      const app = createTestApp();
      const response = await request(app)
        .post("/gremlin")
        .set(dbHeaders())
        .send({ gremlin: "test" });

      expect(response.status).toBe(200);
      expect(fetchOptionsFor("gremlin")).toBeDefined();
    });
  });

  // ── SPARQL happy path ─────────────────────────────────────────────

  describe("POST /sparql", () => {
    it("proxies query to the graph database", async () => {
      mockFetchOnce(JSON.stringify({ results: [] }), 200, {
        "content-type": "application/sparql-results+json",
      });

      const app = createTestApp();
      const response = await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT * WHERE { ?s ?p ?o }" });

      expect(response.status).toBe(200);
      expect(mockFetch).toHaveBeenCalledWith(
        `${graphDbUrl}/sparql`,
        expect.objectContaining({ method: "POST" }),
      );
    });

    it("sends query as url-encoded form body", async () => {
      mockFetchOnce();

      const app = createTestApp();
      const query = "SELECT * WHERE { ?s ?p ?o }";
      await request(app).post("/sparql").set(dbHeaders()).send({ query });

      const fetchOptions = fetchOptionsFor("sparql");
      expect(fetchOptions.headers["content-type"]).toBe(
        "application/x-www-form-urlencoded",
      );
      expect(fetchOptions.body).toContain(`query=${encodeURIComponent(query)}`);
    });

    it("includes queryId in the body when provided", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/sparql")
        .set(dbHeaders({ queryid: "q-123" }))
        .send({ query: "SELECT 1" });

      const fetchOptions = fetchOptionsFor("sparql");
      expect(fetchOptions.body).toContain(
        `queryId=${encodeURIComponent("q-123")}`,
      );
    });

    it("pipes the upstream response status and body back to the client", async () => {
      const upstreamBody = JSON.stringify({
        results: { bindings: [{ x: "1" }] },
      });
      mockFetchOnce(upstreamBody, 200, {
        "content-type": "application/sparql-results+json",
      });

      const app = createTestApp();
      const response = await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT 1" });

      expect(response.status).toBe(200);
      expect(response.text).toBe(upstreamBody);
    });

    it("forwards non-200 status from the upstream database", async () => {
      mockFetchOnce("Bad Request", 400);

      const app = createTestApp();
      const response = await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "INVALID" });

      expect(response.status).toBe(400);
    });
  });

  // ── Gremlin happy path ────────────────────────────────────────────

  describe("POST /gremlin", () => {
    it("proxies query to the graph database", async () => {
      mockFetchOnce(JSON.stringify({ result: {} }), 200, {
        "content-type": "application/vnd.gremlin-v3.0+json",
      });

      const app = createTestApp();
      const response = await request(app)
        .post("/gremlin")
        .set(dbHeaders())
        .send({ gremlin: "g.V().limit(1)" });

      expect(response.status).toBe(200);
      expect(mockFetch).toHaveBeenCalledWith(
        `${graphDbUrl}/gremlin`,
        expect.objectContaining({ method: "POST" }),
      );
    });

    it("sends query as JSON with gremlin key", async () => {
      mockFetchOnce();

      const app = createTestApp();
      const query = "g.V().limit(1)";
      await request(app)
        .post("/gremlin")
        .set(dbHeaders())
        .send({ gremlin: query });

      const fetchOptions = fetchOptionsFor("gremlin");
      const body = SentGremlinBodySchema.parse(
        JSON.parse(fetchOptions.body ?? ""),
      );
      expect(body.gremlin).toBe(query);
    });

    it.each([
      { request: "names no language", language: undefined },
      { request: "names gremlin-lang", language: "gremlin-lang" },
    ])("sends gremlin-lang when the request $request", async ({ language }) => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/gremlin")
        .set(dbHeaders({ queryid: "q-789" }))
        .send({ gremlin: "g.V().limit(1)", language });

      const fetchOptions = fetchOptionsFor("gremlin");
      expect(JSON.parse(fetchOptions.body ?? "")).toStrictEqual({
        gremlin: "g.V().limit(1)",
        language: "gremlin-lang",
        queryId: "q-789",
      });
    });

    it.each([
      { request: "names another language", language: "gremlin-groovy" },
      { request: "names a non-string language", language: 42 },
      { request: "names a null language", language: null },
      { request: "names an empty language", language: "" },
    ])(
      "returns 400 when the request $request",
      async ({ request: kind, language }) => {
        const host = `gremlin-${kind.replace(/\W/g, "-")}.example.com`;
        const app = createTestApp();
        const response = await request(app)
          .post("/gremlin")
          .set(dbHeaders({ "graph-db-connection-url": `https://${host}:8182` }))
          .send({ gremlin: "g.V().limit(1)", language });

        expect(response.status).toBe(400);
        expect(response.body).toStrictEqual({
          error: "[Proxy] Gremlin: language must be gremlin-lang",
        });
        expect(mockFetch).not.toHaveBeenCalledWith(
          expect.stringContaining(host),
          expect.anything(),
        );
      },
    );

    it("returns 400 when the query is not in the gremlin field", async () => {
      const host = "gremlin-missing-field.example.com";
      const app = createTestApp();
      const response = await request(app)
        .post("/gremlin")
        .set(dbHeaders({ "graph-db-connection-url": `https://${host}:8182` }))
        .send({ query: "g.V()" });

      expect(response.status).toBe(400);
      expect(mockFetch).not.toHaveBeenCalledWith(
        expect.stringContaining(host),
        expect.anything(),
      );
    });

    it.each([
      { name: "a number", body: { gremlin: 123 } },
      { name: "an array", body: { gremlin: ["g.V()"] } },
      { name: "an object", body: { gremlin: { query: "g.V()" } } },
      { name: "an empty string", body: { gremlin: "" } },
    ])("returns 400 when the gremlin field is $name", async ({ body }) => {
      const host = "gremlin-not-string.example.com";
      const app = createTestApp();
      const response = await request(app)
        .post("/gremlin")
        .set(dbHeaders({ "graph-db-connection-url": `https://${host}:8182` }))
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({
        error: "[Proxy] Gremlin: query not provided",
      });
      expect(mockFetch).not.toHaveBeenCalledWith(
        expect.stringContaining(host),
        expect.anything(),
      );
    });

    it("returns 400 when the request has no body", async () => {
      const host = "gremlin-no-body.example.com";
      const app = createTestApp();
      const response = await request(app)
        .post("/gremlin")
        .set(dbHeaders({ "graph-db-connection-url": `https://${host}:8182` }));

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({
        error: "[Proxy] Gremlin: query not provided",
      });
      expect(mockFetch).not.toHaveBeenCalledWith(
        expect.stringContaining(host),
        expect.anything(),
      );
    });

    it("reports a missing query before an unsupported language", async () => {
      const app = createTestApp();
      const response = await request(app)
        .post("/gremlin")
        .set(dbHeaders())
        .send({ language: "groovy" });

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({
        error: "[Proxy] Gremlin: query not provided",
      });
    });

    it("includes queryId in the JSON body when provided", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/gremlin")
        .set(dbHeaders({ queryid: "q-456" }))
        .send({ gremlin: "g.V()" });

      const fetchOptions = fetchOptionsFor("gremlin");
      const body = SentGremlinBodySchema.parse(
        JSON.parse(fetchOptions.body ?? ""),
      );
      expect(body.queryId).toBe("q-456");
    });

    it("forwards non-200 status from the upstream database", async () => {
      mockFetchOnce("Server Error", 500);

      const app = createTestApp();
      const response = await request(app)
        .post("/gremlin")
        .set(dbHeaders())
        .send({ gremlin: "g.V()" });

      expect(response.status).toBe(500);
    });
  });

  // ── openCypher happy path ─────────────────────────────────────────

  describe("POST /openCypher", () => {
    it("proxies query to the graph database", async () => {
      mockFetchOnce(JSON.stringify({ results: [] }), 200, {
        "content-type": "application/json",
      });

      const app = createTestApp();
      const response = await request(app)
        .post("/openCypher")
        .set(dbHeaders())
        .send({ query: "MATCH (n) RETURN n LIMIT 1" });

      expect(response.status).toBe(200);
      expect(mockFetch).toHaveBeenCalledWith(
        `${graphDbUrl}/openCypher`,
        expect.objectContaining({ method: "POST" }),
      );
    });

    it("sends query as url-encoded form body", async () => {
      mockFetchOnce();

      const app = createTestApp();
      const query = "MATCH (n) RETURN n";
      await request(app).post("/openCypher").set(dbHeaders()).send({ query });

      const fetchOptions = fetchOptionsFor("openCypher");
      expect(fetchOptions.headers["content-type"]).toBe(
        "application/x-www-form-urlencoded",
      );
      expect(fetchOptions.body).toBe(`query=${encodeURIComponent(query)}`);
    });

    it("forwards non-200 status from the upstream database", async () => {
      mockFetchOnce("Not Found", 404);

      const app = createTestApp();
      const response = await request(app)
        .post("/openCypher")
        .set(dbHeaders())
        .send({ query: "MATCH (n) RETURN n" });

      expect(response.status).toBe(404);
    });
  });

  // ── Summary routes ────────────────────────────────────────────────

  describe("GET /summary", () => {
    it("proxies to the graph database summary endpoint with mode=basic", async () => {
      mockFetchOnce(JSON.stringify({ graphSummary: {} }), 200, {
        "content-type": "application/json",
      });

      const app = createTestApp();
      const response = await request(app).get("/summary").set(dbHeaders());

      expect(response.status).toBe(200);
      expect(mockFetch).toHaveBeenCalledWith(
        `${graphDbUrl}/summary?mode=basic`,
        expect.objectContaining({ method: "GET" }),
      );
    });
  });

  describe("GET /pg/statistics/summary", () => {
    it("proxies to the PG statistics summary endpoint with mode=basic", async () => {
      mockFetchOnce(JSON.stringify({ stats: {} }), 200, {
        "content-type": "application/json",
      });

      const app = createTestApp();
      const response = await request(app)
        .get("/pg/statistics/summary")
        .set(dbHeaders());

      expect(response.status).toBe(200);
      expect(mockFetch).toHaveBeenCalledWith(
        `${graphDbUrl}/pg/statistics/summary?mode=basic`,
        expect.objectContaining({ method: "GET" }),
      );
    });
  });

  describe("GET /rdf/statistics/summary", () => {
    it("proxies to the RDF statistics summary endpoint with mode=basic", async () => {
      mockFetchOnce(JSON.stringify({ stats: {} }), 200, {
        "content-type": "application/json",
      });

      const app = createTestApp();
      const response = await request(app)
        .get("/rdf/statistics/summary")
        .set(dbHeaders());

      expect(response.status).toBe(200);
      expect(mockFetch).toHaveBeenCalledWith(
        `${graphDbUrl}/rdf/statistics/summary?mode=basic`,
        expect.objectContaining({ method: "GET" }),
      );
    });
  });

  // ── IAM signing ───────────────────────────────────────────────────

  describe("IAM signing", () => {
    it("signs the request when aws-neptune-region header is present", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/sparql")
        .set(
          dbHeaders({
            "aws-neptune-region": "us-east-1",
            "service-type": "neptune-db",
          }),
        )
        .send({ query: "SELECT 1" });

      // SigV4 signing adds the authorization and x-amz-* headers to the options
      const fetchOptions = fetchOptionsFor("sparql");
      expect(fetchOptions.headers).toHaveProperty("authorization");
    });

    it("uses only the mocked credentials, never real ones", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/sparql")
        .set(
          dbHeaders({
            "aws-neptune-region": "us-east-1",
            "service-type": "neptune-db",
          }),
        )
        .send({ query: "SELECT 1" });

      const fetchOptions = fetchOptionsFor("sparql");
      const authHeader: string = fetchOptions.headers["authorization"];
      // The Authorization header must reference our fake credential, proving
      // the mock intercepted the credential provider chain.
      expect(
        authHeader.includes("Credential=test-key/"),
        "Authorization header should contain the mock credential",
      ).toBe(true);
      expect(
        authHeader.startsWith("AWS4-HMAC-SHA256"),
        "Authorization header should not contain a real AWS key",
      ).toBe(true);
    });

    it("does not sign the request when aws-neptune-region is absent", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT 1" });

      const fetchOptions = fetchOptionsFor("sparql");
      expect(fetchOptions.headers).not.toHaveProperty("authorization");
    });

    describe("with an http:// Database URL", () => {
      const httpDbUrl = "http://my-graph-db.example.com:8182";

      it.each(forwardingRoutes)(
        "$method $route returns 400 without signing or fetching",
        async ({ method, route, body }) => {
          const host = "iam-over-http.example.com";
          const app = createTestApp();
          const req = request(app)
            [method](route)
            .set(
              dbHeaders({
                "graph-db-connection-url": `http://${host}:8182`,
                "aws-neptune-region": "us-east-1",
                "service-type": "neptune-db",
              }),
            );
          const response = body ? await req.send(body) : await req;

          expect(response.status).toBe(400);
          expect(errorOf(response).message).toContain(
            "IAM authentication needs an https:// Database URL",
          );
          expect(mockFetch).not.toHaveBeenCalledWith(
            expect.stringContaining(host),
            expect.anything(),
          );
        },
      );

      it("forwards an unsigned request to an http:// Database URL unchanged", async () => {
        mockFetchOnce();

        const app = createTestApp();
        const response = await request(app)
          .post("/gremlin")
          .set(dbHeaders({ "graph-db-connection-url": httpDbUrl }))
          .send({ gremlin: "g.V()" });

        expect(response.status).toBe(200);
        expect(mockFetch).toHaveBeenCalledWith(
          `${httpDbUrl}/gremlin`,
          expect.anything(),
        );
        const fetchOptions = mockFetch.mock.calls.find(
          ([url]) => url === `${httpDbUrl}/gremlin`,
        )![1];
        expect(fetchOptions?.headers).not.toHaveProperty("authorization");
      });
    });

    it("signs a request with no Database Origin Allowlist without warning", async () => {
      mockFetchOnce();

      const app = createTestApp();
      const warnSpy = vi.spyOn(app.locals.logger, "warn");
      const response = await request(app)
        .post("/sparql")
        .set(
          dbHeaders({
            "aws-neptune-region": "us-east-1",
            "service-type": "neptune-db",
          }),
        )
        .send({ query: "SELECT 1" });

      expect(response.status).toBe(200);
      expect(fetchOptionsFor("sparql").headers).toHaveProperty("authorization");
      expect(warnSpy).not.toHaveBeenCalled();
    });
  });

  // ── Query logging header ───────────────────────────────────────────

  describe("db-query-logging-enabled header", () => {
    it.each(queryRoutes)(
      "POST /%s logs the query when db-query-logging-enabled is true",
      async route => {
        mockFetchOnce();

        const app = createTestApp();
        const logger = app.locals.logger;
        const debugSpy = vi.spyOn(logger, "debug");

        await request(app)
          .post(`/${route}`)
          .set(dbHeaders({ "db-query-logging-enabled": "true" }))
          .send(queryBody(route, "test query"));

        expect(debugSpy).toHaveBeenCalledWith(
          expect.stringContaining("Received database query"),
          "test query",
        );
      },
    );

    it.each(queryRoutes)(
      "POST /%s does not log the query when db-query-logging-enabled is absent",
      async route => {
        mockFetchOnce();

        const app = createTestApp();
        const logger = app.locals.logger;
        const debugSpy = vi.spyOn(logger, "debug");

        await request(app)
          .post(`/${route}`)
          .set(dbHeaders())
          .send(queryBody(route, "test query"));

        expect(debugSpy).not.toHaveBeenCalledWith(
          expect.stringContaining("Received database query"),
          expect.anything(),
        );
      },
    );
  });

  // ── Service type default ──────────────────────────────────────────

  describe("service-type header default", () => {
    it("defaults service to neptune-db when IAM is enabled but service-type is absent", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/sparql")
        .set(
          dbHeaders({
            "aws-neptune-region": "us-east-1",
          }),
        )
        .send({ query: "SELECT 1" });

      const fetchOptions = fetchOptionsFor("sparql");
      // The service appears in the SigV4 credential scope, not on the request.
      expect(fetchOptions.headers["authorization"]).toContain(
        "/us-east-1/neptune-db/aws4_request",
      );
    });

    it("uses provided service-type when IAM is enabled", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/sparql")
        .set(
          dbHeaders({
            "aws-neptune-region": "us-east-1",
            "service-type": "neptune-graph",
          }),
        )
        .send({ query: "SELECT 1" });

      const fetchOptions = fetchOptionsFor("sparql");
      expect(fetchOptions.headers["authorization"]).toContain(
        "/us-east-1/neptune-graph/aws4_request",
      );
    });
  });

  // ── Query cancellation ──────────────────────────────────────────

  describe("query cancellation", () => {
    /** Upstream response whose body keeps streaming and never ends. */
    function mockUnendingUpstream() {
      mockFetch.mockResolvedValueOnce(
        new NodeFetchResponse(
          new Readable({
            read() {
              this.push("partial");
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    }

    const queryBodies = {
      sparql: { query: "SELECT 1" },
      gremlin: { gremlin: "g.V()" },
    };

    /**
     * Sends a query, abandons it once the upstream request is in flight, and
     * resolves with the cancellation request's options. Awaiting the
     * cancellation keeps it from being recorded against the next test's mock.
     */
    async function abandonQuery(route: keyof typeof queryBodies) {
      mockUnendingUpstream();
      mockFetchOnce();

      const pending = request(createTestApp())
        .post(`/${route}`)
        .set(dbHeaders({ queryid: "q-abort" }))
        .send(queryBodies[route]);
      const settled = pending.then(
        () => {},
        () => {},
      );

      await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
      pending.abort();
      await settled;

      await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
      return fetchOptionsFor(`${route}/status`);
    }

    it("cancels an abandoned SPARQL query", async () => {
      const options = await abandonQuery("sparql");

      expect(options.body).toBe("cancelQuery&queryId=q-abort&silent=true");
      expect(options.headers["User-Agent"]).toBe(
        `graph-explorer/${testVersion}`,
      );
    });

    it("cancels an abandoned Gremlin query", async () => {
      const options = await abandonQuery("gremlin");

      expect(mockFetch).toHaveBeenCalledWith(
        `${graphDbUrl}/gremlin/status?cancelQuery=&queryId=q-abort`,
        expect.anything(),
      );
      expect(options.headers["User-Agent"]).toBe(
        `graph-explorer/${testVersion}`,
      );
    });

    it.each(["sparql", "gremlin"] as const)(
      "does not cancel a completed %s query",
      async route => {
        mockFetchOnce();

        const response = await request(createTestApp())
          .post(`/${route}`)
          .set(dbHeaders({ queryid: "q-done" }))
          .send(queryBodies[route]);

        expect(response.status).toBe(200);
        expect(mockFetch).toHaveBeenCalledTimes(1);
      },
    );
  });

  // ── User-Agent header ───────────────────────────────────────────

  describe("User-Agent header", () => {
    it("sets User-Agent on outbound requests", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT 1" });

      const fetchOptions = fetchOptionsFor("sparql");
      expect(fetchOptions.headers["User-Agent"]).toBe(
        `graph-explorer/${testVersion}`,
      );
    });

    it("falls back to 'graph-explorer' when version is not provided", async () => {
      mockFetchOnce();

      const app = createApp({
        configPath: ".",
        defaultConnection: { kind: "not-configured" },
        staticFilesVirtualPath: "/explorer",
        staticFilesPath: ".",
      });
      app.locals.logger = createLogger(createTestEnvironment());

      await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT 1" });

      const fetchOptions = fetchOptionsFor("sparql");
      expect(fetchOptions.headers["User-Agent"]).toBe("graph-explorer");
    });

    it("preserves User-Agent after IAM signing", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/sparql")
        .set(
          dbHeaders({
            "aws-neptune-region": "us-east-1",
            "service-type": "neptune-db",
          }),
        )
        .send({ query: "SELECT 1" });

      const fetchOptions = fetchOptionsFor("sparql");
      expect(fetchOptions.headers["User-Agent"]).toBe(
        `graph-explorer/${testVersion}`,
      );
    });

    it("preserves request-specific headers after IAM signing", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/sparql")
        .set(
          dbHeaders({
            "aws-neptune-region": "us-east-1",
            "service-type": "neptune-db",
          }),
        )
        .send({ query: "SELECT 1" });

      const fetchOptions = fetchOptionsFor("sparql");
      expect(fetchOptions.headers["content-type"]).toBe(
        "application/x-www-form-urlencoded",
      );
      expect(fetchOptions.headers["accept"]).toBe(
        "application/sparql-results+json",
      );
      expect(fetchOptions.headers["authorization"]).toBeDefined();
    });
  });

  // ── URL path preservation ────────────────────────────────────────

  describe("preserves base URL path for non-root endpoints", () => {
    const blazegraphUrl = "http://blazegraph:9999/blazegraph/namespace/kb";

    function blazegraphHeaders(overrides: Record<string, string> = {}) {
      return {
        "graph-db-connection-url": blazegraphUrl,
        ...overrides,
      };
    }

    it("POST /sparql appends to the base URL path", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/sparql")
        .set(blazegraphHeaders())
        .send({ query: "SELECT 1" });

      expect(mockFetch).toHaveBeenCalledWith(
        `${blazegraphUrl}/sparql`,
        expect.anything(),
      );
    });

    it("POST /gremlin appends to the base URL path", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/gremlin")
        .set(blazegraphHeaders())
        .send({ gremlin: "g.V()" });

      expect(mockFetch).toHaveBeenCalledWith(
        `${blazegraphUrl}/gremlin`,
        expect.anything(),
      );
    });

    it("POST /openCypher appends to the base URL path", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/openCypher")
        .set(blazegraphHeaders())
        .send({ query: "MATCH (n) RETURN n" });

      expect(mockFetch).toHaveBeenCalledWith(
        `${blazegraphUrl}/openCypher`,
        expect.anything(),
      );
    });

    it("GET /summary appends to the base URL path", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app).get("/summary").set(blazegraphHeaders());

      expect(mockFetch).toHaveBeenCalledWith(
        `${blazegraphUrl}/summary?mode=basic`,
        expect.anything(),
      );
    });

    it("GET /pg/statistics/summary appends to the base URL path", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app).get("/pg/statistics/summary").set(blazegraphHeaders());

      expect(mockFetch).toHaveBeenCalledWith(
        `${blazegraphUrl}/pg/statistics/summary?mode=basic`,
        expect.anything(),
      );
    });

    it("GET /rdf/statistics/summary appends to the base URL path", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .get("/rdf/statistics/summary")
        .set(blazegraphHeaders());

      expect(mockFetch).toHaveBeenCalledWith(
        `${blazegraphUrl}/rdf/statistics/summary?mode=basic`,
        expect.anything(),
      );
    });
  });

  // ── Fetch error handling ──────────────────────────────────────────

  describe("fetch error handling", () => {
    it("returns 500 when the upstream fetch throws", async () => {
      mockFetch.mockRejectedValueOnce(new Error("Connection refused"));

      const app = createTestApp();
      const response = await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT 1" });

      expect(response.status).toBe(500);
    });

    it("disables HTTP redirects on outbound requests", async () => {
      mockFetchOnce();

      const app = createTestApp();
      await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT 1" });

      const fetchOptions = fetchOptionsFor("sparql");
      expect(fetchOptions.redirect).toBe("error");
    });
  });

  // ── Allowed DB origins ─────────────────────────────────────────────

  describe("PROXY_SERVER_ALLOWED_DB_ORIGINS", () => {
    const allowedOrigins = allowedDbOriginsOf(
      "https://my-graph-db.example.com:8182",
    );

    it("allows requests when the origin is in the allowlist", async () => {
      mockFetchOnce(JSON.stringify({ results: [] }), 200, {
        "content-type": "application/json",
      });

      const app = createTestApp(".", undefined, allowedOrigins);
      const response = await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT 1" });

      expect(response.status).toBe(200);
    });

    it("allows all requests when allowlist is not configured", async () => {
      mockFetchOnce();

      const app = createTestApp();
      const response = await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT 1" });

      expect(response.status).toBe(200);
    });

    it.each(forwardingRoutes)(
      "$method $route returns 403 without fetching the disallowed origin",
      async ({ method, route, body }) => {
        const app = createTestApp(".", undefined, allowedOrigins);
        const req = request(app)
          [method](route)
          .set(
            dbHeaders({ "graph-db-connection-url": "https://blocked:8182" }),
          );
        const response = body ? await req.send(body) : await req;

        expect(response.status).toBe(403);
        expect(errorOf(response).message).toContain(
          "PROXY_SERVER_ALLOWED_DB_ORIGINS",
        );
        expect(mockFetch).not.toHaveBeenCalledWith(
          expect.stringContaining("https://blocked:8182"),
          expect.anything(),
        );
      },
    );

    it.each(forwardingRoutes)(
      "$method $route returns 403 for a signed request without fetching the disallowed origin",
      async ({ method, route, body }) => {
        const app = createTestApp(".", undefined, allowedOrigins);
        const req = request(app)
          [method](route)
          .set(
            dbHeaders({
              "graph-db-connection-url": "https://blocked:8182",
              "aws-neptune-region": "us-east-1",
              "service-type": "neptune-db",
            }),
          );
        const response = body ? await req.send(body) : await req;

        expect(response.status).toBe(403);
        expect(errorOf(response).message).toContain(
          "PROXY_SERVER_ALLOWED_DB_ORIGINS",
        );
        expect(mockFetch).not.toHaveBeenCalledWith(
          expect.stringContaining("https://blocked:8182"),
          expect.anything(),
        );
      },
    );
  });

  describe("reserved database origins", () => {
    const reservedUrl = "http://169.254.169.254:8182";

    it.each(forwardingRoutes)(
      "$method $route returns 403 without an allowlist and without fetching",
      async ({ method, route, body }) => {
        const app = createTestApp();
        const req = request(app)
          [method](route)
          .set(dbHeaders({ "graph-db-connection-url": reservedUrl }));
        const response = body ? await req.send(body) : await req;

        expect(response.status).toBe(403);
        expect(errorOf(response).message).toContain(
          "not a permitted database host",
        );
        expect(mockFetch).not.toHaveBeenCalledWith(
          expect.stringContaining(reservedUrl),
          expect.anything(),
        );
      },
    );

    it("returns 403 when the allowlist names the reserved origin", async () => {
      const app = createTestApp(
        ".",
        undefined,
        allowedDbOriginsOf(reservedUrl),
      );
      const response = await request(app)
        .post("/sparql")
        .set(dbHeaders({ "graph-db-connection-url": reservedUrl }))
        .send({ query: "SELECT 1" });

      expect(response.status).toBe(403);
      expect(mockFetch).not.toHaveBeenCalledWith(
        expect.stringContaining(reservedUrl),
        expect.anything(),
      );
    });

    it.each(forwardingRoutes)(
      "$method $route forwards to a link-local origin outside the reserved ranges",
      async ({ method, route, body }) => {
        mockFetchOnce();

        const app = createTestApp();
        const req = request(app)
          [method](route)
          .set(
            dbHeaders({ "graph-db-connection-url": "http://169.254.1.2:8182" }),
          );
        const response = body ? await req.send(body) : await req;

        expect(response.status).toBe(200);
        expect(mockFetch).toHaveBeenCalledWith(
          expect.stringMatching(/^http:\/\/169\.254\.1\.2:8182\//),
          expect.anything(),
        );
      },
    );
  });

  describe("database host names that resolve to a blocked address", () => {
    const lookupFailure =
      "request to https://my-graph-db.example.com:8182/sparql failed, reason: my-graph-db.example.com resolves to 169.254.169.254, a reserved cloud service or IPv6 link-local address";
    const expectedMessage = `Database origin "${new URL(graphDbUrl).origin}" resolves to a reserved cloud service or IPv6 link-local address, which is not a permitted database host. The server log names the address. Edit the connection and change the Database URL to your database's address, or fix the host name's DNS records.`;

    function failLookupOnce() {
      mockFetch.mockRejectedValueOnce(
        Object.assign(new Error(lookupFailure), {
          code: blockedLookupErrorCode,
        }),
      );
    }

    it.each(forwardingRoutes)(
      "$method $route returns 403 without retrying",
      async ({ method, route, body }) => {
        failLookupOnce();

        const app = createTestApp();
        const req = request(app)[method](route).set(dbHeaders());
        const response = body ? await req.send(body) : await req;

        expect(response.status).toBe(403);
        expect(errorOf(response).message).toBe(expectedMessage);
        fetchOptionsFor(route.slice(1));
      },
    );

    it("returns 403 when the allowlist names the origin", async () => {
      failLookupOnce();

      const app = createTestApp(".", undefined, allowedDbOriginsOf(graphDbUrl));
      const response = await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT 1" });

      expect(response.status).toBe(403);
      expect(errorOf(response).message).toBe(expectedMessage);
    });

    it("uses the same 403 sentence for any blocked lookup error", async () => {
      mockFetch.mockRejectedValueOnce(
        Object.assign(
          new Error(
            "request to https://my-graph-db.example.com:8182/sparql failed, reason: my-graph-db.example.com resolves to fe80::1, a reserved cloud service or IPv6 link-local address",
          ),
          { code: blockedLookupErrorCode },
        ),
      );

      const app = createTestApp();
      const response = await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT 1" });

      expect(response.status).toBe(403);
      expect(errorOf(response).message).toBe(expectedMessage);
    });

    it("logs the resolved address and leaves it out of the response", async () => {
      failLookupOnce();

      const app = createTestApp();
      const warn = vi.spyOn(app.locals.logger, "warn");
      const response = await request(app)
        .post("/sparql")
        .set(dbHeaders())
        .send({ query: "SELECT 1" });

      expect(warn).toHaveBeenCalledWith(lookupFailure);
      expect(errorOf(response).message).not.toContain("169.254.169.254");
    });

    it.each(forwardingRoutes)(
      "$method $route sends the request through the agent that checks resolved addresses",
      async ({ method, route, body }) => {
        mockFetchOnce();

        const app = createTestApp();
        const req = request(app)[method](route).set(dbHeaders());
        await (body ? req.send(body) : req);

        expect(fetchOptionsFor(route.slice(1)).agent).toBe(dbAgentFor);
      },
    );
  });
});

describe("resolveEndpointUrl", () => {
  it("appends a relative endpoint to the base path", () => {
    const url = resolveEndpointUrl(
      "https://neptune:8182",
      "pg/statistics/summary",
    );
    expect(url.href).toBe("https://neptune:8182/pg/statistics/summary");
  });

  it("preserves the base path when appending", () => {
    const url = resolveEndpointUrl("https://neptune:8182/blazegraph", "sparql");
    expect(url.href).toBe("https://neptune:8182/blazegraph/sparql");
  });

  it("preserves query params from the endpoint", () => {
    const url = resolveEndpointUrl(
      "https://neptune:8182",
      "pg/statistics/summary?mode=basic&foo=bar",
    );
    expect(url.href).toBe(
      "https://neptune:8182/pg/statistics/summary?mode=basic&foo=bar",
    );
  });

  it("throws if the resolved URL escapes the base origin", () => {
    expect(() =>
      resolveEndpointUrl("https://neptune:8182", "https://other-host.com/data"),
    ).toThrow(/does not match base/);
  });

  it("does not allow protocol-relative URLs to escape the origin", () => {
    expect(() =>
      // @ts-expect-error Testing runtime SSRF guard with input rejected by type
      resolveEndpointUrl("https://neptune:8182", "//other-host.com/data"),
    ).toThrow(/does not match base/);
  });
});
