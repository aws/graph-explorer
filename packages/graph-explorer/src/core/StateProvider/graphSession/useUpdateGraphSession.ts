import { useAtomCallback } from "jotai/utils";
import { useCallback } from "react";

import type { EdgeId, VertexId } from "@/core";

import { logger, setUnion } from "@/utils";

import { edgesAtom } from "../edges";
import { nodesAtom } from "../nodes";
import { graphViewLayoutAlgorithmAtom } from "./graphViewLayoutAlgorithm";
import {
  activeGraphSessionAtom,
  type GraphSessionStorageModel,
  restoreSessionStateAtom,
} from "./storage";

/**
 * Returns a callback that can be used to trigger an update of the graph
 * session storage for the active connection.
 */
export function useUpdateGraphSession() {
  return useAtomCallback(
    useCallback((get, set) => {
      // Get the latest graph data from the atoms
      const nodesInGraph = get(nodesAtom);
      const edgesInGraph = get(edgesAtom);

      // Get the entity IDs, ignoring blank nodes
      const vertices = new Set<VertexId>();
      for (const [key, node] of nodesInGraph) {
        if (!node.isBlankNode) {
          vertices.add(key);
        }
      }
      const edges = new Set<EdgeId>();
      for (const [key, edge] of edgesInGraph) {
        const source = nodesInGraph.get(edge.sourceId);
        const target = nodesInGraph.get(edge.targetId);
        if (!source?.isBlankNode && !target?.isBlankNode) {
          edges.add(key);
        }
      }

      // While a restore is in flight, keep the Session it restores, so a
      // failed restore loses none of it
      const restoreState = get(restoreSessionStateAtom);
      const graphSession: GraphSessionStorageModel =
        restoreState.status === "restoring"
          ? {
              vertices: setUnion(restoreState.session.vertices, vertices),
              edges: setUnion(restoreState.session.edges, edges),
              layout: restoreState.session.layout,
            }
          : { vertices, edges, layout: get(graphViewLayoutAlgorithmAtom) };

      logger.debug("Updating graph session", graphSession);
      set(activeGraphSessionAtom, graphSession);
      if (restoreState.status === "offered") {
        set(restoreSessionStateAtom, { status: "settled" });
      }
    }, []),
  );
}
