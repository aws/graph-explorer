import { v4 } from "uuid";

import type { NormalizedConnection } from "@/connections";
import type { FeatureFlags } from "@/core";

import { isDirectConnection } from "@/connections";
import { serverLogger } from "@/core/connector";
import { logger } from "@/utils";

import type { Explorer, ExplorerRequestOptions } from "../useGEFetchTypes";
import type { GraphSummary, GremlinFetch } from "./types";

import { fetchDatabaseRequest } from "../fetchDatabaseRequest";
import { edgeDetails } from "./edgeDetails";
import fetchEdgeConnections from "./fetchEdgeConnections";
import fetchNeighbors from "./fetchNeighbors";
import fetchSchema from "./fetchSchema";
import fetchVertexTypeCounts from "./fetchVertexTypeCounts";
import keywordSearch from "./keywordSearch";
import { neighborCounts } from "./neighborCounts";
import { rawQuery } from "./rawQuery";
import { vertexDetails } from "./vertexDetails";

// Gremlin Server rejects the CORS preflight a JSON content type triggers, but
// parses a text/plain body as JSON. The proxy doesn't parse text/plain bodies.
function gremlinContentType(connection: NormalizedConnection) {
  return isDirectConnection(connection) ? "text/plain" : "application/json";
}

function _gremlinFetch(
  connection: NormalizedConnection,
  featureFlags: FeatureFlags,
  options?: ExplorerRequestOptions,
): GremlinFetch {
  return async <TResult>(queryTemplate: string) => {
    logger.debug(queryTemplate);
    const body = JSON.stringify({
      gremlin: queryTemplate,
      // Gremlin Server 3.x runs a request that names no language on Groovy.
      language: "gremlin-lang",
    });
    return fetchDatabaseRequest<TResult>(connection, featureFlags, "gremlin", {
      method: "POST",
      headers: {
        "Content-Type": gremlinContentType(connection),
        Accept: "application/vnd.gremlin-v3.0+json",
      },
      body,
      ...options,
    });
  };
}

async function fetchSummary(
  connection: NormalizedConnection,
  featureFlags: FeatureFlags,
  options?: RequestInit,
) {
  try {
    const response = await fetchDatabaseRequest<{
      payload: { graphSummary: GraphSummary };
    }>(connection, featureFlags, "pg/statistics/summary?mode=basic", {
      method: "GET",
      ...options,
    });
    return response.payload.graphSummary;
  } catch (error) {
    logger.error(
      "[Gremlin Explorer] Failed to gather summary statistics",
      error,
    );
  }
}

export function createGremlinExplorer(
  connection: NormalizedConnection,
  featureFlags: FeatureFlags,
): Explorer {
  return {
    connection: connection,
    async fetchSchema(options) {
      serverLogger.info("[Gremlin Explorer] Fetching schema...");
      const summary = await fetchSummary(connection, featureFlags, options);
      return fetchSchema(
        _gremlinFetch(connection, featureFlags, options),
        serverLogger,
        summary,
      );
    },
    async fetchVertexCountsByType(req, options) {
      serverLogger.info("[Gremlin Explorer] Fetching vertex counts by type...");
      return fetchVertexTypeCounts(
        _gremlinFetch(connection, featureFlags, options),
        req,
      );
    },
    async fetchNeighbors(req, options) {
      serverLogger.info("[Gremlin Explorer] Fetching neighbors...");
      return fetchNeighbors(
        _gremlinFetch(connection, featureFlags, options),
        req,
      );
    },
    async neighborCounts(req, options) {
      serverLogger.info("[Gremlin Explorer] Fetching neighbors count...");
      return neighborCounts(
        _gremlinFetch(connection, featureFlags, options),
        req,
      );
    },
    async keywordSearch(req, options) {
      options ??= {};
      options.queryId = v4();

      serverLogger.info("[Gremlin Explorer] Fetching keyword search...");
      return keywordSearch(
        _gremlinFetch(connection, featureFlags, options),
        req,
      );
    },
    async vertexDetails(req, options) {
      options ??= {};
      options.queryId = v4();

      serverLogger.info("[Gremlin Explorer] Fetching vertex details...");
      const result = await vertexDetails(
        _gremlinFetch(connection, featureFlags, options),
        req,
      );
      return result;
    },
    async edgeDetails(req, options) {
      options ??= {};
      options.queryId = v4();

      serverLogger.info("[Gremlin Explorer] Fetching edge details...");
      const result = await edgeDetails(
        _gremlinFetch(connection, featureFlags, options),
        req,
      );
      return result;
    },
    async rawQuery(req, options) {
      options ??= {};
      options.queryId = v4();
      serverLogger.info("[Gremlin Explorer] Fetching raw query...");
      const result = await rawQuery(
        _gremlinFetch(connection, featureFlags, options),
        req,
      );
      return result;
    },
    async fetchEdgeConnections(req, options) {
      serverLogger.info("[Gremlin Explorer] Fetching edge connections...");
      return fetchEdgeConnections(
        _gremlinFetch(connection, featureFlags, options),
        req,
      );
    },
  } satisfies Explorer;
}
