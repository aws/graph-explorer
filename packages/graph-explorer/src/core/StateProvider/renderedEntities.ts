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

/** A string representation of a vertex ID that encodes the original type. Cytoscape requires IDs to be strings. */
export type RenderedVertexId = Branded<string, "RenderedVertexId">;

/** A string representation of an edge ID that encodes the original type. Cytoscape requires IDs to be strings. */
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

/** Maps a VertexId to a string with the original type prefixed. */
export function createRenderedVertexId(id: VertexId): RenderedVertexId {
  return prefixIdWithType(id) as RenderedVertexId;
}

/** Maps an EdgeId to a string with the original type prefixed. */
export function createRenderedEdgeId(id: EdgeId): RenderedEdgeId {
  return prefixIdWithType(id) as RenderedEdgeId;
}

/** Strips the ID type prefix from the given ID and returns the value as a VertexId. */
export function getVertexIdFromRenderedVertexId(
  id: RenderedVertexId,
): VertexId {
  if (isIdNumber(id)) {
    return parseInt(stripIdTypePrefix(id)) as VertexId;
  }
  if (isIdString(id)) {
    return stripIdTypePrefix(id) as VertexId;
  }
  return String(id) as VertexId;
}

/** Strips the ID type prefix from the given ID and returns the value as an EdgeId. */
export function getEdgeIdFromRenderedEdgeId(id: RenderedEdgeId): EdgeId {
  if (isIdNumber(id)) {
    return parseInt(stripIdTypePrefix(id)) as EdgeId;
  }
  if (isIdString(id)) {
    return stripIdTypePrefix(id) as EdgeId;
  }
  return String(id) as EdgeId;
}

const ID_TYPE_NUM_PREFIX = "(num)";
const ID_TYPE_STR_PREFIX = "(str)";

function prefixIdWithType(id: EntityRawId): string {
  if (typeof id === "number") {
    return `${ID_TYPE_NUM_PREFIX}${id}`;
  }

  return `${ID_TYPE_STR_PREFIX}${id}`;
}

function isIdNumber(id: string): boolean {
  return id.startsWith(ID_TYPE_NUM_PREFIX);
}

function isIdString(id: string): boolean {
  return id.startsWith(ID_TYPE_STR_PREFIX);
}

function stripIdTypePrefix(id: string): string {
  if (isIdNumber(id)) {
    return id.slice(ID_TYPE_NUM_PREFIX.length);
  }
  if (isIdString(id)) {
    return id.slice(ID_TYPE_STR_PREFIX.length);
  }
  return id;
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
