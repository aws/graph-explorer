import type { NormalizedConnection } from "@/connections";
import type { FeatureFlags } from "@/core";

import { serverLogger } from "@/core/connector";
import { env, logger } from "@/utils";
import { DEFAULT_SERVICE_TYPE } from "@/utils/constants";

import type { Explorer, ExplorerRequestOptions } from "../useGEFetchTypes";
import type { GraphSummary } from "./types";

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

function _openCypherFetch(
  connection: NormalizedConnection,
  featureFlags: FeatureFlags,
  options?: ExplorerRequestOptions,
) {
  return async <TResult>(queryTemplate: string) => {
    logger.debug(queryTemplate);
    return fetchDatabaseRequest<TResult>(
      connection,
      featureFlags,
      "openCypher",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query: queryTemplate }),
        ...options,
      },
    );
  };
}

export function createOpenCypherExplorer(
  connection: NormalizedConnection,
  featureFlags: FeatureFlags,
): Explorer {
  const serviceType = connection.serviceType || DEFAULT_SERVICE_TYPE;
  return {
    connection,
    async fetchSchema(options) {
      serverLogger.info("[openCypher Explorer] Fetching schema...");
      const summary = await fetchSummary(
        serviceType,
        connection,
        featureFlags,
        options,
      );
      return fetchSchema(
        _openCypherFetch(connection, featureFlags, options),
        serverLogger,
        summary,
      );
    },
    async fetchVertexCountsByType(req, options) {
      serverLogger.info(
        "[openCypher Explorer] Fetching vertex counts by type...",
      );
      return fetchVertexTypeCounts(
        _openCypherFetch(connection, featureFlags, options),
        req,
      );
    },
    async fetchNeighbors(req, options) {
      serverLogger.info("[openCypher Explorer] Fetching neighbors...");
      return fetchNeighbors(
        _openCypherFetch(connection, featureFlags, options),
        req,
      );
    },
    async neighborCounts(req, options) {
      serverLogger.info("[openCypher Explorer] Fetching neighbors count...");
      return neighborCounts(
        _openCypherFetch(connection, featureFlags, options),
        req,
      );
    },
    async keywordSearch(req, options) {
      serverLogger.info("[openCypher Explorer] Fetching keyword search...");
      return keywordSearch(
        _openCypherFetch(connection, featureFlags, options),
        req,
      );
    },
    async vertexDetails(req, options) {
      serverLogger.info("[openCypher Explorer] Fetching vertex details...");
      return vertexDetails(
        _openCypherFetch(connection, featureFlags, options),
        req,
      );
    },
    async edgeDetails(req, options) {
      serverLogger.info("[openCypher Explorer] Fetching edge details...");
      return edgeDetails(
        _openCypherFetch(connection, featureFlags, options),
        req,
      );
    },
    async rawQuery(req, options) {
      serverLogger.info("[openCypher Explorer] Fetching raw query...");
      return rawQuery(_openCypherFetch(connection, featureFlags, options), req);
    },
    async fetchEdgeConnections(req, options) {
      serverLogger.info("[openCypher Explorer] Fetching edge connections...");
      return fetchEdgeConnections(
        _openCypherFetch(connection, featureFlags, options),
        req,
      );
    },
  } satisfies Explorer;
}

async function fetchSummary(
  serviceType: string,
  connection: NormalizedConnection,
  featureFlags: FeatureFlags,
  options?: RequestInit,
) {
  try {
    const endpoint =
      serviceType === DEFAULT_SERVICE_TYPE
        ? "pg/statistics/summary?mode=basic"
        : "summary?mode=basic";
    const response = await fetchDatabaseRequest<{
      payload?: { graphSummary: GraphSummary };
      graphSummary?: GraphSummary;
    }>(connection, featureFlags, endpoint, {
      method: "GET",
      ...options,
    });

    return (
      (response.payload
        ? response.payload.graphSummary
        : response.graphSummary) || undefined
    );
  } catch (e) {
    if (env.DEV) {
      logger.error("[Summary API]", e);
    }
  }
}
