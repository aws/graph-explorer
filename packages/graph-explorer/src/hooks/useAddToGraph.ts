import { useMutation } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import { useAtomCallback } from "jotai/utils";
import { useCallback } from "react";
import { toast } from "sonner";

import {
  activeSchemaSelector,
  createVertexTypeLookup,
  type Edge,
  edgesAtom,
  type Entities,
  nodesAtom,
  toEdgeMap,
  toNodeMap,
  updateSchemaFromEntities,
  type Vertex,
} from "@/core";
import { useUpdateGraphSession } from "@/core/StateProvider/graphSession/useUpdateGraphSession";
import { logger } from "@/utils";
import { createDisplayError } from "@/utils/createDisplayError";

/** Returns a callback that adds an array of nodes and edges to the graph. */
export function useAddToGraph() {
  const setVertices = useSetAtom(nodesAtom);
  const setEdges = useSetAtom(edgesAtom);
  const setActiveSchema = useSetAtom(activeSchemaSelector);
  const updateGraphStorage = useUpdateGraphSession();

  const getCanvasVertices = useAtomCallback(
    useCallback(get => get(nodesAtom), []),
  );

  // oxlint-disable-next-line @typescript-eslint/require-await -- callers await the result, and useAddToGraphMutation passes it to useMutation, which expects a Promise
  return async (entities: Partial<Entities>) => {
    const newVerticesMap = toNodeMap(entities.vertices ?? []);
    const newEdgesMap = toEdgeMap(entities.edges ?? []);

    // Ensure there is something to add
    if (newVerticesMap.size === 0 && newEdgesMap.size === 0) {
      return;
    }

    // Build vertex lookup from batch + canvas before modifying state
    // Batch vertices take priority over canvas vertices
    const vertexLookup = createVertexTypeLookup(
      newVerticesMap,
      getCanvasVertices(),
    );

    // Add new vertices to the graph
    if (newVerticesMap.size > 0) {
      logger.debug("Adding vertices to graph", newVerticesMap);
      setVertices(prev => new Map([...prev, ...newVerticesMap]));
    }

    // Add new edges to the graph
    if (newEdgesMap.size > 0) {
      logger.debug("Adding edges to graph", newEdgesMap);
      setEdges(prev => new Map([...prev, ...newEdgesMap]));
    }

    // Update the schema with any new vertex or edge types or attributes
    setActiveSchema(prev => {
      if (!prev) {
        return prev;
      }
      return updateSchemaFromEntities(
        {
          vertices: Array.from(newVerticesMap.values()),
          edges: Array.from(newEdgesMap.values()),
        },
        prev,
        vertexLookup,
      );
    });

    updateGraphStorage();
  };
}

/** Returns a callback that adds the given vertex to the graph. */
export function useAddVertexToGraph(vertex: Vertex) {
  const callback = useAddToGraph();
  return () => callback({ vertices: [vertex] });
}

/** Returns a callback that adds the given edge to the graph. */
export function useAddEdgeToGraph(edge: Edge) {
  const callback = useAddToGraph();
  return () => callback({ edges: [edge] });
}

/**
 * Wraps sendToGraph in a mutation which allows monitoring progress and error state.
 *
 * On error, a toast notification will be shown.
 */
export function useAddToGraphMutation() {
  const sendToGraph = useAddToGraph();
  return useMutation({
    mutationFn: sendToGraph,
    onError: error => {
      const displayError = createDisplayError(error);
      toast.error(displayError.message);
      logger.error("Failed to add all to graph", error);
    },
  });
}
