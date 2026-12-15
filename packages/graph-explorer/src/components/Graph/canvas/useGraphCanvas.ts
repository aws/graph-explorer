import { useEffect, useState, useSyncExternalStore } from "react";

import type { CytoscapeType, GraphEdge, GraphNode } from "../Graph.model";

import { GraphCanvas } from "./GraphCanvas";

export type UseGraphCanvasProps = {
  cy?: CytoscapeType;
  nodes: GraphNode[];
  edges: GraphEdge[];
  outOfFocusNodesIds: Set<string>;
  outOfFocusEdgesIds: Set<string>;
};

/** Keeps the Cytoscape elements and their out-of-focus state in line with the props, and returns a structure version that bumps when an element id is added or removed. */
export function useGraphCanvas({
  cy,
  nodes,
  edges,
  outOfFocusNodesIds,
  outOfFocusEdgesIds,
}: UseGraphCanvasProps): number {
  const [canvas] = useState(() => new GraphCanvas());

  useEffect(() => {
    if (cy) {
      canvas.update(cy, {
        nodes,
        edges,
        outOfFocusNodesIds,
        outOfFocusEdgesIds,
      });
    }
  }, [canvas, cy, nodes, edges, outOfFocusNodesIds, outOfFocusEdgesIds]);

  return useSyncExternalStore(canvas.subscribe, canvas.getStructureVersion);
}
