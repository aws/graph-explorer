import {
  type DefaultOptions,
  QueryCache,
  QueryClient,
} from "@tanstack/react-query";

import {
  DatabaseUrlError,
  logger,
  MissingDatabaseUrlError,
  NetworkError,
  ReverseProxyMisconfiguredError,
} from "@/utils";

import { getAppStore, type AppStore } from "./StateProvider/appStore";

function exponentialBackoff(attempt: number): number {
  return Math.min(attempt > 1 ? 2 ** attempt * 1000 : 1000, 30 * 1000);
}

const MAX_RETRIES = 3;
const HTTP_STATUS_TO_NOT_RETRY = [400, 401, 403, 404, 429];

/**
 * The query that loads the configured default connection. It is app-wide, not
 * per-connection, so resetting the session keeps it.
 */
export const DEFAULT_CONNECTION_QUERY_KEY = ["default-connection"] as const;

export interface GraphExplorerMeta extends Record<string, unknown> {
  store?: AppStore;
}

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: GraphExplorerMeta;
    mutationMeta: GraphExplorerMeta;
  }
}

/**
 * Creates a new query client.
 * @returns A new query client.
 */
export function createQueryClient() {
  const store = getAppStore();
  logger.debug("Creating new query client");
  return new QueryClient({
    defaultOptions: createDefaultOptions(store),
    queryCache: new QueryCache({
      onError(error, query) {
        logger.error("Query failed to execute:", query.queryKey, error);
      },
    }),
  });
}

/** Decides whether a failed query is worth another attempt. */
export function shouldRetryQuery(failureCount: number, error: Error): boolean {
  if (failureCount >= MAX_RETRIES) {
    return false;
  }
  if (
    error instanceof ReverseProxyMisconfiguredError ||
    error instanceof MissingDatabaseUrlError ||
    error instanceof DatabaseUrlError
  ) {
    return false;
  }
  if (
    error instanceof NetworkError &&
    HTTP_STATUS_TO_NOT_RETRY.includes(error.statusCode)
  ) {
    logger.debug("Aborting retry due to HTTP status code:", error.statusCode);
    return false;
  }
  return true;
}

/**
 * Creates the query client's default options with the Jotai store
 * injected in to the `meta` object.
 * @param store The Jotai store to use for the default options.
 * @returns The query client default options
 */
function createDefaultOptions(store: AppStore): DefaultOptions<Error> {
  const meta: GraphExplorerMeta = { store };
  return {
    queries: {
      meta,
      retry: shouldRetryQuery,
      retryDelay: exponentialBackoff,
      staleTime: 1000 * 60 * 5, // 5 minute cache
      refetchOnWindowFocus: false,
    },
    mutations: {
      meta,
    },
  };
}
