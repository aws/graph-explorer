import { atom, useAtomValue } from "jotai";

import type { Branded } from "@/utils";

import {
  type DisplayEdge,
  displayEdgeSelector,
  type DisplayVertex,
  displayVertexSelector,
  type Edge,
  edgesAtom,
  edgesFilteredIdsAtom,
  edgesTypesFilteredAtom,
  type EntityRawId,
  nodesAtom,
  nodesFilteredIdsAtom,
  nodesTypesFilteredAtom,
  useAllNeighbors,
  type Vertex,
  type VertexId,
} from "@/core";

import type { EdgeId } from "../entities/edge";

/** A vertex ID as a Cytoscape element id, made by `createRenderedVertexId`. */
export type RenderedVertexId = Branded<string, "RenderedVertexId">;

/** An edge ID as a Cytoscape element id, made by `createRenderedEdgeId`. */
export type RenderedEdgeId = Branded<string, "RenderedEdgeId">;

/** A representation of a vertex that Cytoscape can use. */
export type RenderedVertex = ReturnType<typeof createRenderedVertex>;

/** A representation of an edge that Cytoscape can use. */
export type RenderedEdge = ReturnType<typeof createRenderedEdge>;

/** The canvas vertices not hidden by id or by any of their types. Reads raw vertices, so a style edit does not re-run the filter. */
const visibleCanvasVerticesAtom = atom(get => {
  const filteredIds = get(nodesFilteredIdsAtom);
  const filteredTypes = get(nodesTypesFilteredAtom);
  const result: Vertex[] = [];
  for (const vertex of get(nodesAtom).values()) {
    // Filters the nodes added to the graph by:
    // - Individual nodes hidden using the table view
    // - Vertex types unselected in the filter sidebar
    if (filteredIds.has(vertex.id)) continue;
    if (
      filteredTypes.has(vertex.type) ||
      vertex.types.some(type => filteredTypes.has(type))
    ) {
      continue;
    }
    result.push(vertex);
  }
  return result;
});

/** The canvas edges not hidden by id or type, with both endpoints visible. */
const visibleCanvasEdgesAtom = atom(get => {
  const filteredIds = get(edgesFilteredIdsAtom);
  const filteredTypes = get(edgesTypesFilteredAtom);
  const visibleVertexIds = new Set(
    get(visibleCanvasVerticesAtom).map(vertex => vertex.id),
  );
  const result: Edge[] = [];
  for (const edge of get(edgesAtom).values()) {
    // Filters the edges added to the graph by:
    // - Edge types unselected in the filter sidebar
    // - Individual edges hidden using the table view
    // - Missing source or target vertex
    if (filteredTypes.has(edge.type)) continue;
    if (filteredIds.has(edge.id)) continue;
    if (!visibleVertexIds.has(edge.sourceId)) continue;
    if (!visibleVertexIds.has(edge.targetId)) continue;
    result.push(edge);
  }
  return result;
});

const visibleDisplayVerticesAtom = atom(get =>
  get(visibleCanvasVerticesAtom).flatMap(
    vertex => get(displayVertexSelector(vertex.id)) ?? [],
  ),
);

const visibleDisplayEdgesAtom = atom(get =>
  get(visibleCanvasEdgesAtom).flatMap(
    edge => get(displayEdgeSelector(edge.id)) ?? [],
  ),
);

/** Returns the vertices and edges Graph View draws, as Cytoscape elements. */
export function useRenderedEntities() {
  const neighborCounts = useAllNeighbors();
  const vertices = useAtomValue(visibleDisplayVerticesAtom).map(vertex =>
    createRenderedVertex(vertex, neighborCounts.get(vertex.id)?.unfetched ?? 0),
  );
  const edges = useAtomValue(visibleDisplayEdgesAtom).map(edge =>
    createRenderedEdge(edge),
  );
  return { vertices, edges };
}

/**
 * Maps a VertexId to a Cytoscape element id. Cytoscape needs ids that are strings and unique across nodes and edges, so
 * the id starts with `v` for vertex, then `n` or `s` for a number or string id, then `:` and the id.
 */
export function createRenderedVertexId(id: VertexId): RenderedVertexId {
  return encodeId("v", id) as RenderedVertexId;
}

/** Maps an EdgeId to a Cytoscape element id, as `createRenderedVertexId` does with `e` for edge. */
export function createRenderedEdgeId(id: EdgeId): RenderedEdgeId {
  return encodeId("e", id) as RenderedEdgeId;
}

/** Returns the VertexId that `createRenderedVertexId` encoded. */
export function getVertexIdFromRenderedVertexId(
  id: RenderedVertexId,
): VertexId {
  return decodeId(id) as VertexId;
}

/** Returns the EdgeId that `createRenderedEdgeId` encoded. */
export function getEdgeIdFromRenderedEdgeId(id: RenderedEdgeId): EdgeId {
  return decodeId(id) as EdgeId;
}

function encodeId(kind: "v" | "e", id: EntityRawId): string {
  return typeof id === "number" ? `${kind}n:${id}` : `${kind}s:${id}`;
}

function decodeId(id: string): EntityRawId {
  const value = id.slice(3);
  return id[1] === "n" ? Number(value) : value;
}

/**
 * Creates a representation of a vertex that Cytoscape can use.
 *
 * Cytoscape expects a few things:
 * - The `id` property is a string
 * - There exists a `data` property where any custom data is stored
 */
function createRenderedVertex(vertex: DisplayVertex, neighborCount: number) {
  return {
    data: {
      id: createRenderedVertexId(vertex.id),
      type: vertex.primaryType,
      vertexId: vertex.id,
      displayName: vertex.displayName,
      displayTypes: vertex.displayTypes,
      isHighlighted: vertex.isHighlighted,
      neighborCount,
    },
  };
}

/**
 * Creates a representation of an edge that Cytoscape can use.
 *
 * Cytoscape expects a few things:
 * - The `id` property is a string
 * - The `source` and `target` properties are strings
 * - There exists a `data` property where any custom data is stored
 */
function createRenderedEdge(edge: DisplayEdge) {
  return {
    data: {
      id: createRenderedEdgeId(edge.id),
      source: createRenderedVertexId(edge.sourceId),
      target: createRenderedVertexId(edge.targetId),
      edgeId: edge.id,
      type: edge.type,
      displayName: edge.displayName,
    },
  };
}
