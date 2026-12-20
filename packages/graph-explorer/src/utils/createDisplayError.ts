import { z, ZodError } from "zod";

import {
  EmptyIdentifierError,
  QueryValueError,
  UnsupportedValueTypeError,
} from "@/connector/queryValueError";
import { FileEnvelopeError } from "@/core/fileEnvelope";
import { PersistedStateLoadError } from "@/core/StateProvider/PersistedStateLoadError";

import { LABELS } from "./constants";
import { DatabaseTimeoutError } from "./DatabaseTimeoutError";
import { DatabaseUnreachableError } from "./DatabaseUnreachableError";
import { extractErrorMessage } from "./extractErrorMessage";
import { FetchTimeoutError } from "./FetchTimeoutError";
import { InsecureDatabaseUrlError } from "./InsecureDatabaseUrlError";
import { InvalidDatabaseUrlError } from "./InvalidDatabaseUrlError";
import { isCancellationError } from "./isCancellationError";
import { MissingDatabaseUrlError } from "./MissingDatabaseUrlError";
import { NetworkError } from "./NetworkError";
import { ReverseProxyMisconfiguredError } from "./ReverseProxyMisconfiguredError";
import { ServerConnectionError } from "./ServerConnectionError";

export type DisplayError = {
  title: string;
  message: string;
};

const invalidUrlDisplayError: DisplayError = {
  title: "Invalid URL",
  message: "Please check the database URL in the connection and try again.",
};

const defaultDisplayError: DisplayError = {
  title: "Something went wrong",
  message: "An error occurred. Please try again.",
};

// Graph Explorer 3.4 sends Gremlin Server queries to gremlin-lang, which
// rejects Groovy that earlier versions ran.
const groovyQueryHint =
  "If this query uses Groovy, such as variables or closures, rewrite it as a single Gremlin traversal, since Graph Explorer 3.4 and later run traversals only.";

/**
 * Errno codes that mean DNS never produced an address: no such host, or a
 * temporary resolver failure. They share one message because both point at the
 * hostname.
 */
const UNREACHABLE_HOST_CODES: ReadonlySet<unknown> = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
]);

/** The errno-style codes an error body, or the error it wraps, carries. */
type ErrorCodes = { code: string | undefined; causeCode: string | undefined };

const CodeSchema = z.object({ code: z.string() });
const CauseCodeSchema = z.object({ cause: CodeSchema });

/**
 * Reads `code` and `cause.code` from an error body of any shape. Each is read
 * on its own, so a malformed `cause` still leaves `code` readable.
 */
function errorCodesOf(data: unknown): ErrorCodes {
  const code = CodeSchema.safeParse(data);
  const cause = CauseCodeSchema.safeParse(data);
  return {
    code: code.success ? code.data.code : undefined,
    causeCode: cause.success ? cause.data.cause.code : undefined,
  };
}

function hasCode({ code, causeCode }: ErrorCodes, expected: string): boolean {
  return code === expected || causeCode === expected;
}

/**
 * Returns the display error for a parse failure reported with no code, adding
 * the Groovy hint when the message names Gremlin, or `undefined` when the error
 * is not a parse failure. Gremlin Server reports a parse failure with no code,
 * so its message is the only signal.
 */
function uncodedParseFailure(
  error: unknown,
  data: unknown,
): DisplayError | undefined {
  if (!(error instanceof NetworkError)) {
    return undefined;
  }
  const message = extractErrorMessage(data);
  if (!message?.includes("Query parsing failed")) {
    return undefined;
  }
  return {
    title: "Malformed Query",
    message: /gremlin/i.test(message)
      ? `${asSentence(message)} ${groovyQueryHint}`
      : message,
  };
}

/** Ends the text with a period unless it already ends a sentence. */
function asSentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/**
 * Attempts to convert the technicality of errors in to humane
 * friendly errors that are suitable for display.
 *
 * @param error Any thrown error or error response.
 * @returns A `DisplayError` that contains a title and message.
 */
export function createDisplayError(error: any): DisplayError {
  const data: unknown =
    error instanceof NetworkError
      ? error.data
      : typeof error === "object"
        ? error
        : null;
  if (data != null) {
    const codes = errorCodesOf(data);
    // Bad connection configuration
    if (hasCode(codes, "ECONNREFUSED")) {
      return {
        title: "Connection refused",
        message:
          "The database host answered but refused the connection. Check that the port in the connection is correct and the database is running.",
      };
    }
    if (hasCode(codes, "ECONNRESET")) {
      return {
        title: "Connection reset",
        message: "Please check your connection and try again.",
      };
    }
    if (
      UNREACHABLE_HOST_CODES.has(codes.code) ||
      UNREACHABLE_HOST_CODES.has(codes.causeCode)
    ) {
      return {
        title: "Database unreachable",
        message:
          "The database hostname could not be resolved. Check the hostname in the connection and try again.",
      };
    }
    // The hostname is the one thing already proven correct, so this cannot
    // reuse the message above.
    if (hasCode(codes, "ETIMEDOUT")) {
      return {
        title: "Database connection timed out",
        message:
          "The database hostname resolved, but nothing answered at that address. Check that a security group or firewall permits the Graph Explorer server, and that the port in the connection is correct.",
      };
    }
    if (hasCode(codes, "ERR_INVALID_URL")) {
      return invalidUrlDisplayError;
    }
    if (hasCode(codes, "MalformedQueryException")) {
      return {
        title: "Malformed Query",
        // The database's message names the line and position that failed.
        message:
          extractErrorMessage(data) ??
          "The executed query was rejected by the database. It is possible the query structure is not supported by your database.",
      };
    }
    const parseFailure = uncodedParseFailure(error, data);
    if (parseFailure != null) {
      return parseFailure;
    }
  }

  if (error instanceof FetchTimeoutError) {
    return {
      title: "Fetch timeout exceeded",
      message: `The request did not finish within this connection's fetch timeout of ${error.timeoutMs.toLocaleString()} ms. Increase the Fetch Timeout in this connection's advanced options, or retry the request.`,
    };
  }

  if (error instanceof DatabaseTimeoutError) {
    return {
      title: "Database query timed out",
      message:
        "The database stopped the query because it ran longer than its query timeout. Increase the query timeout in the database configuration, such as the DB cluster parameter group for Neptune, or retry the request.",
    };
  }

  // Cancellation errors
  if (isCancellationError(error)) {
    return {
      title: "Request cancelled",
      message: "The request was cancelled.",
    };
  }

  if (error instanceof ServerConnectionError) {
    return {
      title: "Connection Error",
      message:
        "The Graph Explorer server is not reachable from this page. It has usually stopped running, or this tab is stale. Reload the page and try again.",
    };
  }

  if (error instanceof DatabaseUnreachableError) {
    return {
      title: "Database not reachable from the browser",
      message:
        'This connection sends requests directly from the browser, so the database must be running at the Database URL and allow cross-origin requests from this page. Check the URL and the database\'s CORS settings, or edit the connection and set Connection method to "Through the Graph Explorer server".',
    };
  }

  if (error instanceof MissingDatabaseUrlError) {
    return {
      title: "Missing database URL",
      message:
        "This connection has no database URL. Edit the connection and enter the Database URL.",
    };
  }

  if (error instanceof InvalidDatabaseUrlError) {
    return invalidUrlDisplayError;
  }

  if (error instanceof InsecureDatabaseUrlError) {
    return {
      title: "Insecure database URL",
      message:
        'This page uses HTTPS, so the browser likely blocked the request to this http:// database. Use an https:// Database URL, or edit the connection and set Connection method to "Through the Graph Explorer server". If your browser allows insecure content for this site, also check that the database is running and allows cross-origin requests from this page.',
    };
  }

  if (error instanceof ReverseProxyMisconfiguredError) {
    // The message is already written for the operator who deployed this,
    // naming the missing path segment and the fix.
    return { title: "Reverse proxy misconfigured", message: error.message };
  }

  if (error instanceof NetworkError) {
    if (error.statusCode === 400) {
      return {
        title: "Bad Request",
        message: extractErrorMessage(error.data) ?? defaultDisplayError.message,
      };
    }

    if (error.statusCode === 403) {
      return {
        title: "Access denied",
        message:
          "The server refused this request. Check that your connection credentials and permissions are correct, then try again.",
      };
    }

    if (
      error.statusCode === 413 &&
      (error.data as { type?: unknown } | null)?.type === "entity.too.large"
    ) {
      return {
        title: "Request Too Large",
        message:
          "The request was larger than the Graph Explorer server accepts. Try a smaller request.",
      };
    }

    if (error.statusCode === 429) {
      return {
        title: "Too Many Requests",
        message:
          "Requests are currently being throttled. Please try again later.",
      };
    }

    return {
      title: `Network Response ${error.statusCode}`,
      message: extractErrorMessage(error.data) ?? defaultDisplayError.message,
    };
  }

  if (error instanceof FileEnvelopeError) {
    // The message is already written for humans (wrong kind, too new, not JSON).
    return { title: "Invalid file", message: error.message };
  }

  if (error instanceof PersistedStateLoadError) {
    return {
      title: "Unable to load saved data",
      message: `${LABELS.APP_NAME} can't read the connections and settings it saves in this browser. Private browsing or browser settings that block site storage can cause this. Reload to try again. If the problem continues, clear this site's data in your browser settings. This deletes your saved connections and settings.`,
    };
  }

  if (error instanceof ZodError) {
    return {
      title: "Unrecognized Result Format",
      message: "The data returned did not match the expected format.",
    };
  }

  // Name the offending value in end-user terms; the technical language and
  // position are in the error details dialog.
  if (error instanceof UnsupportedValueTypeError) {
    return {
      title: "This value cannot be used",
      message: `The value "${String(error.value)}" cannot be used in a query against this database.`,
    };
  }

  if (error instanceof EmptyIdentifierError) {
    return {
      title: "This identifier cannot be used",
      message: "An empty identifier cannot be used in a query.",
    };
  }

  // A new failure type degrades to correct-but-generic wording rather than
  // falling through to the misleading "Something went wrong".
  if (error instanceof QueryValueError) {
    return {
      title: "This value cannot be used",
      message: "This value cannot be used in a query against this database.",
    };
  }

  return defaultDisplayError;
}
