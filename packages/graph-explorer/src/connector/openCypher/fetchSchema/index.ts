import { chunk } from "lodash";

import type { LoggerConnector } from "@/connector/LoggerConnector";
import type { SchemaResponse } from "@/connector/useGEFetchTypes";

import {
  createEdge,
  createVertex,
  mapEdgeToTypeConfig,
  mapVertexToTypeConfigs,
} from "@/core";
import {
  mapWithConcurrency,
  DEFAULT_BATCH_REQUEST_SIZE,
  DEFAULT_CONCURRENT_REQUESTS_LIMIT,
} from "@/utils";

import type { OCEdge, OCVertex } from "../types";
import type { GraphSummary, OpenCypherFetch } from "../types";

import mapApiEdge from "../mappers/mapApiEdge";
import mapApiVertex from "../mappers/mapApiVertex";
import edgeLabelsTemplate from "./edgeLabelsTemplate";
import edgesSchemaTemplate from "./edgesSchemaTemplate";
import vertexLabelsTemplate from "./vertexLabelsTemplate";
import verticesSchemaTemplate from "./verticesSchemaTemplate";

// Response types for raw data returned by OpenCypher queries
type RawVertexLabelsResponse = {
  results: [
    {
      label: Array<string> | string;
      count: number;
    },
  ];
};

type RawEdgeLabelsResponse = {
  results: [
    {
      label: Array<string> | string;
      count: number;
    },
  ];
};

type RawVerticesSchemaResponse = {
  results?: Array<{ object: OCVertex }>;
};

type RawEdgesSchemaResponse = {
  results?: Array<{ object: OCEdge }>;
};

// Fetches all vertex labels and their counts
const fetchVertexLabels = async (
  openCypherFetch: OpenCypherFetch,
  remoteLogger: LoggerConnector,
): Promise<{ total: number; byLabel: Record<string, number> }> => {
  const labelsTemplate = vertexLabelsTemplate();
  remoteLogger.info(
    "[openCypher Explorer] Fetching vertex labels with counts...",
  );
  const data = await openCypherFetch<RawVertexLabelsResponse>(labelsTemplate);

  // Each row is a distinct set of labels, so a label can span many rows
  const values = data.results || [];
  const labelsWithCounts = new Map<string, number>();
  let total = 0;
  for (let i = 0; i < values.length; i += 1) {
    const vertex = values[i];
    if (!vertex) {
      continue;
    }

    const labels = [vertex.label].flat().filter(Boolean);

    if (labels.length === 0) {
      continue;
    }

    total += vertex.count;
    for (const label of labels) {
      const previous = labelsWithCounts.get(label) ?? 0;
      labelsWithCounts.set(label, previous + vertex.count);
    }
  }

  remoteLogger.info(
    `[openCypher Explorer] Found ${labelsWithCounts.size} vertex labels.`,
  );

  return { total, byLabel: Object.fromEntries(labelsWithCounts) };
};

// Fetches attributes for all vertices with the given labels
const fetchVerticesAttributes = async (
  openCypherFetch: OpenCypherFetch,
  remoteLogger: LoggerConnector,
  labels: Array<string>,
  countsByLabel: Record<string, number>,
): Promise<SchemaResponse["vertices"]> => {
  if (labels.length === 0) {
    return [];
  }

  remoteLogger.info("[openCypher Explorer] Fetching vertices attributes...");
  const batches = chunk(labels, DEFAULT_BATCH_REQUEST_SIZE);
  const batchResults = await mapWithConcurrency(
    batches,
    DEFAULT_CONCURRENT_REQUESTS_LIMIT,
    async batch => {
      const response = await openCypherFetch<RawVerticesSchemaResponse>(
        verticesSchemaTemplate({ types: batch }),
      );

      return (response.results ?? []).flatMap(({ object: ocVertex }) => {
        // verify response has the info we need
        if (!ocVertex || !ocVertex["~labels"]) {
          return [];
        }

        const vertex = createVertex(mapApiVertex(ocVertex));
        return mapVertexToTypeConfigs(vertex).map(vertexTypeConfig => ({
          ...vertexTypeConfig,
          total: countsByLabel[vertexTypeConfig.type],
        }));
      });
    },
  );
  const vertices = batchResults.flat();

  remoteLogger.info(
    `[openCypher Explorer] Found ${vertices.flatMap(v => v.attributes).length} vertex attributes across ${vertices.length} vertex types.`,
  );

  return vertices;
};

// Fetches schema for all vertices
const fetchVerticesSchema = async (
  openCypherFetch: OpenCypherFetch,
  remoteLogger: LoggerConnector,
): Promise<Pick<SchemaResponse, "vertices" | "totalVertices">> => {
  const counts = await fetchVertexLabels(openCypherFetch, remoteLogger);
  const labels = Object.keys(counts.byLabel);

  const vertices = await fetchVerticesAttributes(
    openCypherFetch,
    remoteLogger,
    labels,
    counts.byLabel,
  );

  return { vertices, totalVertices: counts.total };
};

// Fetches all edge labels and their counts
const fetchEdgeLabels = async (
  openCypherFetch: OpenCypherFetch,
  remoteLogger: LoggerConnector,
): Promise<Record<string, number>> => {
  const labelsTemplate = edgeLabelsTemplate();
  remoteLogger.info(
    "[openCypher Explorer] Fetching edge labels with counts...",
  );
  const data = await openCypherFetch<RawEdgeLabelsResponse>(labelsTemplate);

  const values = data.results;
  const labelsWithCounts: Record<string, number> = {};

  if (!values) {
    return labelsWithCounts;
  }

  for (let i = 0; i < values.length; i += 1) {
    const edge = values[i];
    if (!edge) {
      continue;
    }

    const label = Array.isArray(edge.label) ? edge.label[0] : edge.label;

    if (!label) {
      continue;
    }

    labelsWithCounts[label] = edge.count;
  }

  remoteLogger.info(
    `[openCypher Explorer] Found ${Object.keys(labelsWithCounts).length} edge labels.`,
  );

  return labelsWithCounts;
};

// Fetches attributes for all edges with the given labels
const fetchEdgesAttributes = async (
  openCypherFetch: OpenCypherFetch,
  remoteLogger: LoggerConnector,
  labels: Array<string>,
  countsByLabel: Record<string, number>,
): Promise<SchemaResponse["edges"]> => {
  if (labels.length === 0) {
    return [];
  }

  remoteLogger.info("[openCypher Explorer] Fetching edges attributes...");
  const batches = chunk(labels, DEFAULT_BATCH_REQUEST_SIZE);
  const batchResults = await mapWithConcurrency(
    batches,
    DEFAULT_CONCURRENT_REQUESTS_LIMIT,
    async batch => {
      const response = await openCypherFetch<RawEdgesSchemaResponse>(
        edgesSchemaTemplate({ types: batch }),
      );

      return (response.results ?? []).flatMap(({ object: ocEdge }) => {
        // verify response has the info we need
        if (!ocEdge || !ocEdge["~entityType"] || !ocEdge["~type"]) {
          return [];
        }

        const edge = createEdge(mapApiEdge(ocEdge));
        const edgeTypeConfig = mapEdgeToTypeConfig(edge);
        return [
          { ...edgeTypeConfig, total: countsByLabel[edgeTypeConfig.type] },
        ];
      });
    },
  );
  const edges = batchResults.flat();

  remoteLogger.info(
    `[openCypher Explorer] Found ${edges.flatMap(e => e.attributes).length} edge attributes across ${edges.length} edge types.`,
  );

  return edges;
};

// Fetches schema for all edges
const fetchEdgesSchema = async (
  openCypherFetch: OpenCypherFetch,
  remoteLogger: LoggerConnector,
): Promise<SchemaResponse["edges"]> => {
  const countsByLabel = await fetchEdgeLabels(openCypherFetch, remoteLogger);
  const labels = Object.keys(countsByLabel);

  return fetchEdgesAttributes(
    openCypherFetch,
    remoteLogger,
    labels,
    countsByLabel,
  );
};

/**
 * Fetches the database schema.
 * It follows this process:
 * 1. Fetch all node labels and their counts
 * 2. Fetch one node of each node type to extract all properties
 * 3. Fetch all edge labels and their counts
 * 4. Fetch one edge of each edge type to extract all properties
 *
 * This is an optimistic schema because it does not guarantee that all
 * nodes/edges with the same label contains an exact set of attributes.
 *
 * @param openCypherFetch - Function to fetch data from the database
 * @param summary - Optional summary of the graph to fetch schema for
 * @returns The schema of the database
 */
const fetchSchema = async (
  openCypherFetch: OpenCypherFetch,
  remoteLogger: LoggerConnector,
  summary?: GraphSummary,
): Promise<SchemaResponse> => {
  if (!summary) {
    remoteLogger.info("[openCypher Explorer] No summary statistics");

    const { vertices, totalVertices } = await fetchVerticesSchema(
      openCypherFetch,
      remoteLogger,
    );

    const edges = (await fetchEdgesSchema(openCypherFetch, remoteLogger)) || [];
    const totalEdges = edges.reduce((total, edge) => {
      return total + (edge.total ?? 0);
    }, 0);

    remoteLogger.info(
      `[openCypher Explorer] Schema sync successful (${totalVertices} vertices; ${totalEdges} edges; ${vertices.length} vertex types; ${edges.length} edge types)`,
    );

    return {
      totalVertices,
      vertices,
      totalEdges,
      edges,
    };
  }

  remoteLogger.info("[openCypher Explorer] Using summary statistics");

  const vertices =
    (await fetchVerticesAttributes(
      openCypherFetch,
      remoteLogger,
      summary.nodeLabels,
      {},
    )) || [];
  const edges =
    (await fetchEdgesAttributes(
      openCypherFetch,
      remoteLogger,
      summary.edgeLabels,
      {},
    )) || [];

  remoteLogger.info(
    `[openCypher Explorer] Schema sync successful (${summary.numNodes} vertices; ${summary.numEdges} edges; ${vertices.length} vertex types; ${edges.length} edge types)`,
  );

  return {
    totalVertices: summary.numNodes,
    vertices,
    totalEdges: summary.numEdges,
    edges,
  };
};

export default fetchSchema;
