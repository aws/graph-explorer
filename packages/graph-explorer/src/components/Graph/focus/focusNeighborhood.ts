import type { FocusDepth } from "@/core/focusMode";

import type { GraphEdge, GraphNode } from "../Graph.model";

/** The nodes and edges on a canvas, as `Graph` takes them. */
export type FocusCanvas = {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
};

/** The vertices and edges a focus starts from, by canvas element id. */
export type FocusTarget = {
  vertexIds: Iterable<string>;
  edgeIds: Iterable<string>;
};

/** The canvas element ids that stay at full strength. */
export type FocusedIds = {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
};

/**
 * The neighborhood of `target` on the canvas, `depth` hops deep, or null when
 * none of the target's ids is on the canvas.
 *
 * A target vertex keeps every edge that touches it and the vertex at the other
 * end, and each hop past the first does the same from those vertices. A
 * target edge keeps itself and both its ends, and spends the first hop on
 * them, so at depth 1 it keeps only the edge and its two ends. A target with
 * several vertices or edges keeps the union of their neighborhoods. The walk
 * reads only the canvas.
 */
export function focusNeighborhood(
  canvas: FocusCanvas,
  target: FocusTarget,
  depth: FocusDepth,
): FocusedIds | null {
  const nodeIds = new Set(canvas.nodes.map(node => node.data.id));
  const edgesById = new Map(canvas.edges.map(edge => [edge.data.id, edge]));

  const focused: FocusedIds = { nodeIds: new Set(), edgeIds: new Set() };
  /** The most hops each reached vertex still has to spend. */
  const budgets = new Map<string, number>();
  /** The vertices to walk from, by the hops they have left. */
  const pending: string[][] = Array.from({ length: depth + 1 }, () => []);

  function reach(vertexId: string, budget: number) {
    if ((budgets.get(vertexId) ?? -1) >= budget) {
      return;
    }
    budgets.set(vertexId, budget);
    focused.nodeIds.add(vertexId);
    pending[budget].push(vertexId);
  }

  for (const vertexId of target.vertexIds) {
    if (nodeIds.has(vertexId)) {
      reach(vertexId, depth);
    }
  }
  for (const edgeId of target.edgeIds) {
    const edge = edgesById.get(edgeId);
    if (edge) {
      focused.edgeIds.add(edgeId);
      reach(edge.data.source, depth - 1);
      reach(edge.data.target, depth - 1);
    }
  }

  if (focused.nodeIds.size === 0) {
    return null;
  }

  const edgesByVertex = indexEdgesByVertex(canvas.edges);
  // A vertex only ever passes on fewer hops than it has, and a target vertex
  // starts with more than a target edge's ends, so by the time the walk
  // reaches a budget, every vertex in it already has its highest budget.
  for (let budget = depth; budget > 0; budget--) {
    for (const vertexId of pending[budget]) {
      for (const edge of edgesByVertex.get(vertexId) ?? []) {
        focused.edgeIds.add(edge.data.id);
        reach(
          edge.data.source === vertexId ? edge.data.target : edge.data.source,
          budget - 1,
        );
      }
    }
  }

  return focused;
}

function indexEdgesByVertex(
  edges: readonly GraphEdge[],
): Map<string, GraphEdge[]> {
  const index = new Map<string, GraphEdge[]>();
  function add(vertexId: string, edge: GraphEdge) {
    const list = index.get(vertexId);
    if (list) {
      list.push(edge);
    } else {
      index.set(vertexId, [edge]);
    }
  }
  for (const edge of edges) {
    add(edge.data.source, edge);
    if (edge.data.target !== edge.data.source) {
      add(edge.data.target, edge);
    }
  }
  return index;
}
