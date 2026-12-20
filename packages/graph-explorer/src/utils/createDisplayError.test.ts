// @vitest-environment happy-dom

import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import {
  EmptyIdentifierError,
  QueryValueError,
  UnescapableValueError,
  UnsupportedValueTypeError,
} from "@/connector/queryValueError";
import { FileEnvelopeError } from "@/core/fileEnvelope";
import { PersistedStateLoadError } from "@/core/StateProvider/PersistedStateLoadError";

import { createDisplayError } from "./createDisplayError";
import { DatabaseTimeoutError } from "./DatabaseTimeoutError";
import { DatabaseUnreachableError } from "./DatabaseUnreachableError";
import { FetchTimeoutError } from "./FetchTimeoutError";
import { InsecureDatabaseUrlError } from "./InsecureDatabaseUrlError";
import { InvalidDatabaseUrlError } from "./InvalidDatabaseUrlError";
import { MissingDatabaseUrlError } from "./MissingDatabaseUrlError";
import { NetworkError } from "./NetworkError";
import { ReverseProxyMisconfiguredError } from "./ReverseProxyMisconfiguredError";
import { ServerConnectionError } from "./ServerConnectionError";
import { createCancelledError } from "./testing";

const defaultResult = {
  title: "Something went wrong",
  message: "An error occurred. Please try again.",
};

describe("createDisplayError", () => {
  it("Should handle empty object", () => {
    const result = createDisplayError({});
    expect(result).toStrictEqual(defaultResult);
  });

  it("Should give a specific message for a value that cannot be used in a query", () => {
    const error = new UnsupportedValueTypeError("openCypher", "id", 124);
    const result = createDisplayError(error);
    expect(result).toStrictEqual({
      title: "This value cannot be used",
      message:
        'The value "124" cannot be used in a query against this database.',
    });
  });

  it("Should fall back to generic wording for an unrecognized query value failure", () => {
    const result = createDisplayError(new UnrecognizedQueryValueError());
    expect(result).toStrictEqual({
      title: "This value cannot be used",
      message: "This value cannot be used in a query against this database.",
    });
  });

  it.each(["gremlin", "openCypher"] as const)(
    "Should give the same language-agnostic message for an empty %s identifier",
    language => {
      const result = createDisplayError(new EmptyIdentifierError(language));
      expect(result).toStrictEqual({
        title: "This identifier cannot be used",
        message: "An empty identifier cannot be used in a query.",
      });
    },
  );

  it("Should fall back to generic wording for an unescapable value failure", () => {
    const error = new UnescapableValueError("sparql", "IRI", "a b", [" "]);
    const result = createDisplayError(error);
    expect(result).toStrictEqual({
      title: "This value cannot be used",
      message: "This value cannot be used in a query against this database.",
    });
  });

  it("Should handle null", () => {
    const result = createDisplayError(null);
    expect(result).toStrictEqual(defaultResult);
  });

  it("Should handle undefined", () => {
    const result = createDisplayError(undefined);
    expect(result).toStrictEqual(defaultResult);
  });

  it("Should handle string", () => {
    const result = createDisplayError("Some error message string");
    expect(result).toStrictEqual(defaultResult);
  });

  it("Should handle connection refused", () => {
    const result = createDisplayError({ code: "ECONNREFUSED" });
    expect(result).toStrictEqual({
      title: "Connection refused",
      message:
        "The database host answered but refused the connection. Check that the port in the connection is correct and the database is running.",
    });
  });

  it("Should handle connection reset", () => {
    const result = createDisplayError({ code: "ECONNRESET" });
    expect(result).toStrictEqual({
      title: "Connection reset",
      message: "Please check your connection and try again.",
    });
  });

  it("Should handle connection refused as inner error", () => {
    const error = new NetworkError("Some error message string", 500, {
      cause: { code: "ECONNREFUSED" },
    });
    const result = createDisplayError(error);
    expect(result).toStrictEqual({
      title: "Connection refused",
      message:
        "The database host answered but refused the connection. Check that the port in the connection is correct and the database is running.",
    });
  });

  it("Should handle connection reset as inner error", () => {
    const error = new NetworkError("Some error message string", 500, {
      cause: { code: "ECONNRESET" },
    });
    const result = createDisplayError(error);
    expect(result).toStrictEqual({
      title: "Connection reset",
      message: "Please check your connection and try again.",
    });
  });

  // The proxy server's error handler used to send only { status, message }, so
  // an errno could never reach the browser and every network failure fell
  // through to a generic "Network Response 500". These use the exact payload
  // extractErrorInfo now sends
  // (packages/graph-explorer-proxy-server/src/error-handler.ts).
  describe("errno codes from the proxy server's error payload", () => {
    const unreachable = {
      title: "Database unreachable",
      message:
        "The database hostname could not be resolved. Check the hostname in the connection and try again.",
    };
    const timedOut = {
      title: "Database connection timed out",
      message:
        "The database hostname resolved, but nothing answered at that address. Check that a security group or firewall permits the Graph Explorer server, and that the port in the connection is correct.",
    };

    it("Should handle an unresolvable host", () => {
      const error = new NetworkError("getaddrinfo ENOTFOUND bad-host", 500, {
        status: 500,
        message: "getaddrinfo ENOTFOUND bad-host",
        code: "ENOTFOUND",
      });

      expect(createDisplayError(error)).toStrictEqual(unreachable);
    });

    it("Should handle a connection that timed out", () => {
      const error = new NetworkError("connect ETIMEDOUT 10.0.0.4:8182", 500, {
        status: 500,
        message: "connect ETIMEDOUT 10.0.0.4:8182",
        code: "ETIMEDOUT",
      });

      expect(createDisplayError(error)).toStrictEqual(timedOut);
    });

    it("Should handle a connection that timed out reported under cause", () => {
      const error = new NetworkError("fetch failed", 500, {
        status: 500,
        message: "fetch failed",
        cause: { code: "ETIMEDOUT" },
      });

      expect(createDisplayError(error)).toStrictEqual(timedOut);
    });

    it("Should handle a temporary DNS failure", () => {
      const error = new NetworkError("getaddrinfo EAI_AGAIN db", 500, {
        status: 500,
        message: "getaddrinfo EAI_AGAIN db",
        code: "EAI_AGAIN",
      });

      expect(createDisplayError(error)).toStrictEqual(unreachable);
    });

    it("Should handle an unresolvable host reported under cause", () => {
      const error = new NetworkError("fetch failed", 500, {
        status: 500,
        message: "fetch failed",
        cause: { code: "ENOTFOUND" },
      });

      expect(createDisplayError(error)).toStrictEqual(unreachable);
    });

    it("Should handle a refused port", () => {
      const message =
        "request to http://localhost:9999/gremlin failed, reason: connect ECONNREFUSED 127.0.0.1:9999";
      const error = new NetworkError(message, 500, {
        status: 500,
        message,
        code: "ECONNREFUSED",
      });

      expect(createDisplayError(error)).toStrictEqual({
        title: "Connection refused",
        message:
          "The database host answered but refused the connection. Check that the port in the connection is correct and the database is running.",
      });
    });
  });

  it("should handle cancelled error", async () => {
    const error = await createCancelledError();
    const result = createDisplayError(error);
    expect(result).toStrictEqual({
      title: "Request cancelled",
      message: "The request was cancelled.",
    });
  });

  it("Should handle AbortError", () => {
    const controller = new AbortController();
    controller.abort();
    const error = controller.signal.reason;
    const result = createDisplayError(error);
    expect(result).toStrictEqual({
      title: "Request cancelled",
      message: "The request was cancelled.",
    });
  });

  it("Should handle malformed query", () => {
    const result = createDisplayError({ code: "MalformedQueryException" });
    expect(result).toStrictEqual({
      title: "Malformed Query",
      message:
        "The executed query was rejected by the database. It is possible the query structure is not supported by your database.",
    });
  });

  describe("Malformed query from the database", () => {
    it("Should add the Groovy hint to a Gremlin Server parse failure returned as HTTP 500", () => {
      const error = new NetworkError("Network error", 500, {
        message:
          "Failed to interpret Gremlin query: Query parsing failed at line 1, character position at 0, error message : mismatched input 'x' expecting {EmptyStringLiteral, 'g'}",
        "Exception-Class":
          "org.apache.tinkerpop.gremlin.language.grammar.GremlinParserException",
        exceptions: [
          "org.apache.tinkerpop.gremlin.language.grammar.GremlinParserException",
        ],
        stackTrace:
          "org.apache.tinkerpop.gremlin.language.grammar.GremlinParserException: Query parsing failed",
        requestId: "1e77a01f-a610-4205-b1a5-f2c1b16c7a6d",
      });

      expect(createDisplayError(error)).toStrictEqual({
        title: "Malformed Query",
        message:
          "Failed to interpret Gremlin query: Query parsing failed at line 1, character position at 0, error message : mismatched input 'x' expecting {EmptyStringLiteral, 'g'}. If this query uses Groovy, such as variables or closures, rewrite it as a single Gremlin traversal, since Graph Explorer 3.4 and later run traversals only.",
      });
    });

    it("Should show a Neptune parse failure's detailed message", () => {
      const error = new NetworkError("Network error", 400, {
        code: "MalformedQueryException",
        requestId: "55b17b55-e751-4b8d-8f92-8c3cee194955",
        detailedMessage:
          "Failed to interpret Gremlin query: Query parsing failed at line 1, character position at 0, error message : mismatched input 'x' expecting {EmptyStringLiteral, 'g'}",
        message: "Failed to interpret Gremlin query: Query parsing failed …",
      });

      expect(createDisplayError(error)).toStrictEqual({
        title: "Malformed Query",
        message:
          "Failed to interpret Gremlin query: Query parsing failed at line 1, character position at 0, error message : mismatched input 'x' expecting {EmptyStringLiteral, 'g'}",
      });
    });

    it("Should show where a typo in a plain Gremlin traversal failed, with the Groovy hint", () => {
      const error = new NetworkError("Network error", 500, {
        message:
          "Failed to interpret Gremlin query: Query parsing failed at line 1, character position at 13, error message : no viable alternative at input 'g.V().limit(1'",
      });

      expect(createDisplayError(error)).toStrictEqual({
        title: "Malformed Query",
        message:
          "Failed to interpret Gremlin query: Query parsing failed at line 1, character position at 13, error message : no viable alternative at input 'g.V().limit(1'. If this query uses Groovy, such as variables or closures, rewrite it as a single Gremlin traversal, since Graph Explorer 3.4 and later run traversals only.",
      });
    });

    it("Should not double the period before the Groovy hint", () => {
      const error = new NetworkError("Network error", 500, {
        message:
          "Failed to interpret Gremlin query: Query parsing failed at line 1, character position at 0, error message : missing 'g'.",
      });

      expect(createDisplayError(error)).toStrictEqual({
        title: "Malformed Query",
        message:
          "Failed to interpret Gremlin query: Query parsing failed at line 1, character position at 0, error message : missing 'g'. If this query uses Groovy, such as variables or closures, rewrite it as a single Gremlin traversal, since Graph Explorer 3.4 and later run traversals only.",
      });
    });

    it("Should not add the Groovy hint to a Neptune Gremlin parse failure", () => {
      const error = new NetworkError("Network error", 400, {
        code: "MalformedQueryException",
        message:
          "Failed to interpret Gremlin query: Query parsing failed at line 1, character position at 4, error message : token recognition error at: 'x'",
      });

      expect(createDisplayError(error)).toStrictEqual({
        title: "Malformed Query",
        message:
          "Failed to interpret Gremlin query: Query parsing failed at line 1, character position at 4, error message : token recognition error at: 'x'",
      });
    });

    it("Should not add the Groovy hint to a parse failure that does not name Gremlin", () => {
      const error = new NetworkError("Network error", 400, {
        message: "Query parsing failed at line 1",
      });

      expect(createDisplayError(error)).toStrictEqual({
        title: "Malformed Query",
        message: "Query parsing failed at line 1",
      });
    });

    it("Should not treat a non-network error mentioning a parse failure as malformed", () => {
      const result = createDisplayError(
        new Error("Query parsing failed at line 1"),
      );
      expect(result.title).not.toBe("Malformed Query");
    });

    it("Should handle a malformed query reported under cause", () => {
      const error = new NetworkError("Network error", 400, {
        message: "Invalid input 'RETURNN': expected 'RETURN'",
        cause: { code: "MalformedQueryException" },
      });

      expect(createDisplayError(error)).toStrictEqual({
        title: "Malformed Query",
        message: "Invalid input 'RETURNN': expected 'RETURN'",
      });
    });

    it("Should show a Neptune openCypher parse failure's detailed message", () => {
      const error = new NetworkError("Network error", 400, {
        code: "MalformedQueryException",
        detailedMessage: "Invalid input 'RETURNN': expected 'RETURN'",
      });

      expect(createDisplayError(error)).toStrictEqual({
        title: "Malformed Query",
        message: "Invalid input 'RETURNN': expected 'RETURN'",
      });
    });
  });

  it("Should handle FetchTimeoutError", () => {
    const result = createDisplayError(
      new FetchTimeoutError(240000, new Error("aborted")),
    );
    expect(result).toStrictEqual({
      title: "Fetch timeout exceeded",
      message:
        "The request did not finish within this connection's fetch timeout of 240,000 ms. Increase the Fetch Timeout in this connection's advanced options, or retry the request.",
    });
  });

  it("Should handle DatabaseTimeoutError", () => {
    const result = createDisplayError(
      new DatabaseTimeoutError(
        "A timeout occurred",
        500,
        { code: "TimeLimitExceededException" },
        "TimeLimitExceededException",
      ),
    );
    expect(result).toStrictEqual({
      title: "Database query timed out",
      message:
        "The database stopped the query because it ran longer than its query timeout. Increase the query timeout in the database configuration, such as the DB cluster parameter group for Neptune, or retry the request.",
    });
  });

  it("Should fall back to the generic network message for a plain NetworkError with a TimeLimitExceededException data code", () => {
    const error = new NetworkError("A timeout occurred", 500, {
      code: "TimeLimitExceededException",
      message: "A timeout occurred",
    });
    const result = createDisplayError(error);
    expect(result).toStrictEqual({
      title: "Network Response 500",
      message: "A timeout occurred",
    });
  });

  it("Should handle server connection error", () => {
    const result = createDisplayError(
      new ServerConnectionError(
        "http://localhost:8182/query",
        new TypeError("Failed to fetch"),
      ),
    );
    expect(result).toStrictEqual({
      title: "Connection Error",
      message:
        "The Graph Explorer server is not reachable from this page. It has usually stopped running, or this tab is stale. Reload the page and try again.",
    });
  });

  it("Should explain a direct connection the browser couldn't reach", () => {
    const result = createDisplayError(
      new DatabaseUnreachableError(
        "https://db.example.com:8182/gremlin",
        new TypeError("Failed to fetch"),
      ),
    );
    expect(result).toStrictEqual({
      title: "Database not reachable from the browser",
      message:
        'This connection sends requests directly from the browser, so the database must be running at the Database URL and allow cross-origin requests from this page. Check the URL and the database\'s CORS settings, or edit the connection and set Connection method to "Through the Graph Explorer server".',
    });
  });

  it("Should handle an invalid URL code", () => {
    const result = createDisplayError({ code: "ERR_INVALID_URL" });
    expect(result).toStrictEqual({
      title: "Invalid URL",
      message: "Please check the database URL in the connection and try again.",
    });
  });

  it("Should handle an invalid URL code as inner error", () => {
    const error = new NetworkError("Some error message string", 500, {
      cause: { code: "ERR_INVALID_URL" },
    });
    expect(createDisplayError(error)).toStrictEqual({
      title: "Invalid URL",
      message: "Please check the database URL in the connection and try again.",
    });
  });

  it("Should handle a direct connection whose database URL is not absolute", () => {
    const result = createDisplayError(
      new InvalidDatabaseUrlError("localhost:8182"),
    );
    expect(result).toStrictEqual({
      title: "Invalid URL",
      message: "Please check the database URL in the connection and try again.",
    });
  });

  it("Should handle a direct connection whose http database URL the https page would block", () => {
    const result = createDisplayError(
      new InsecureDatabaseUrlError(
        "http://db.example.com:8182",
        new TypeError("Failed to fetch"),
      ),
    );
    expect(result).toStrictEqual({
      title: "Insecure database URL",
      message:
        'This page uses HTTPS, so the browser likely blocked the request to this http:// database. Use an https:// Database URL, or edit the connection and set Connection method to "Through the Graph Explorer server". If your browser allows insecure content for this site, also check that the database is running and allows cross-origin requests from this page.',
    });
  });

  it("Should handle a Connection with no database URL", () => {
    const result = createDisplayError(new MissingDatabaseUrlError());
    expect(result).toStrictEqual({
      title: "Missing database URL",
      message:
        "This connection has no database URL. Edit the connection and enter the Database URL.",
    });
  });

  it("Should handle a reverse proxy that renamed away the /explorer mount segment", () => {
    const error = new ReverseProxyMisconfiguredError("/gx/");
    const result = createDisplayError(error);
    expect(result).toStrictEqual({
      title: "Reverse proxy misconfigured",
      message: error.message,
    });
  });

  it("Should handle 403 access denied error", () => {
    const result = createDisplayError(
      new NetworkError("Forbidden", 403, null),
    );
    expect(result).toStrictEqual({
      title: "Access denied",
      message:
        "The server refused this request. Check that your connection credentials and permissions are correct, then try again.",
    });
  });

  it("Should handle too many requests error", () => {
    const result = createDisplayError(
      new NetworkError("Network error", 429, null),
    );
    expect(result).toStrictEqual({
      title: "Too Many Requests",
      message:
        "Requests are currently being throttled. Please try again later.",
    });
  });

  it("Should explain a request the server rejected as too large", () => {
    const result = createDisplayError(
      new NetworkError("request entity too large", 413, {
        type: "entity.too.large",
        status: 413,
        message: "request entity too large",
      }),
    );
    expect(result).toStrictEqual({
      title: "Request Too Large",
      message:
        "The request was larger than the Graph Explorer server accepts. Try a smaller request.",
    });
  });

  it("Should not blame the server for a 413 from elsewhere", () => {
    const result = createDisplayError(
      new NetworkError("Payload Too Large", 413, {
        message: "Payload Too Large",
      }),
    );
    expect(result).toStrictEqual({
      title: "Network Response 413",
      message: "Payload Too Large",
    });
  });

  it("Should show the server's message for an unsupported request encoding", () => {
    const result = createDisplayError(
      new NetworkError("unsupported charset", 415, {
        type: "charset.unsupported",
        status: 415,
        message: 'unsupported charset "BOGUS"',
      }),
    );
    expect(result).toStrictEqual({
      title: "Network Response 415",
      message: 'unsupported charset "BOGUS"',
    });
  });

  it("Should handle network error", () => {
    const result = createDisplayError(
      new NetworkError("Network error", 500, { message: "Some error" }),
    );
    expect(result).toStrictEqual({
      title: "Network Response 500",
      message: "Some error",
    });
  });

  it("Should read no code from a plain-text network error body", () => {
    const result = createDisplayError(
      new NetworkError("Network error", 500, "ECONNREFUSED"),
    );
    expect(result).toStrictEqual({
      title: "Network Response 500",
      message: "ECONNREFUSED",
    });
  });

  it("Should read the code when the cause is not an object", () => {
    const result = createDisplayError({
      code: "ECONNREFUSED",
      cause: "not an object",
    });
    expect(result).toStrictEqual({
      title: "Connection refused",
      message:
        "The database host answered but refused the connection. Check that the port in the connection is correct and the database is running.",
    });
  });

  it("Should read no inner code when the cause is not an object", () => {
    const result = createDisplayError({ cause: "ECONNREFUSED" });
    expect(result).toStrictEqual({
      title: "Something went wrong",
      message: "An error occurred. Please try again.",
    });
  });

  it("Should handle network error with no data", () => {
    const result = createDisplayError(
      new NetworkError("Network error", 500, undefined),
    );
    expect(result).toStrictEqual({
      title: "Network Response 500",
      message: "An error occurred. Please try again.",
    });
  });

  it("Should surface a file envelope error message under an Invalid file title", () => {
    const result = createDisplayError(
      new FileEnvelopeError(
        'Expected a "styling-export" file, but got "connection-export"',
      ),
    );
    expect(result).toStrictEqual({
      title: "Invalid file",
      message: 'Expected a "styling-export" file, but got "connection-export"',
    });
  });

  it("Should explain a persisted state load failure in terms of the browser's saved data", () => {
    const result = createDisplayError(
      new PersistedStateLoadError(new DOMException("Blocked", "SecurityError")),
    );
    expect(result).toStrictEqual({
      title: "Unable to load saved data",
      message:
        "Graph Explorer can't read the connections and settings it saves in this browser. Private browsing or browser settings that block site storage can cause this. Reload to try again. If the problem continues, clear this site's data in your browser settings. This deletes your saved connections and settings.",
    });
  });

  it("Should handle zod validation errors", () => {
    const schema = z.object({ name: z.string(), age: z.number() });
    const result = createDisplayError(
      schema.safeParse({ nameWrong: "Bob", ageWrong: 42 }).error,
    );
    expect(result).toStrictEqual({
      title: "Unrecognized Result Format",
      message: "The data returned did not match the expected format.",
    });
  });
});

/** Stands in for a query value failure type that `createDisplayError` has no branch for. */
class UnrecognizedQueryValueError extends QueryValueError {
  readonly details = {};

  constructor() {
    super("UnrecognizedQueryValueError", "unrecognized");
  }
}
