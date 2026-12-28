import { useAtomValue, useSetAtom } from "jotai";
import { RESET, useAtomCallback } from "jotai/utils";
import { useCallback } from "react";

import {
  activeGraphSessionAtom,
  type EdgeId,
  edgesAtom,
  edgesFilteredIdsAtom,
  edgesOutOfFocusIdsAtom,
  edgesSelectedIdsAtom,
  nodesAtom,
  nodesFilteredIdsAtom,
  nodesOutOfFocusIdsAtom,
  nodesSelectedIdsAtom,
  restoreSessionStateAtom,
  useUpdateGraphSession,
  type VertexId,
} from "@/core";
import { logger, setDifference, setUnion } from "@/utils";

export function useRemoveFromGraph() {
  const setVertices = useSetAtom(nodesAtom);
  const setEdges = useSetAtom(edgesAtom);
  const setSelectedVertices = useSetAtom(nodesSelectedIdsAtom);
  const setSelectedEdges = useSetAtom(edgesSelectedIdsAtom);
  const setOutOfFocusVertices = useSetAtom(nodesOutOfFocusIdsAtom);
  const setOutOfFocusEdges = useSetAtom(edgesOutOfFocusIdsAtom);
  const setFilteredVertices = useSetAtom(nodesFilteredIdsAtom);
  const setFilteredEdges = useSetAtom(edgesFilteredIdsAtom);

  const allEdges = useAtomValue(edgesAtom);

  const updateGraphStorage = useUpdateGraphSession();

  return (entities: { vertices?: VertexId[]; edges?: EdgeId[] }) => {
    const vertices = new Set(entities.vertices ?? []);
    const edges = new Set(entities.edges ?? []);

    // Ensure there is something to remove
    if (vertices.size === 0 && edges.size === 0) {
      return;
    }

    // Find associated edges for removed vertices
    const associatedEdges = new Set<EdgeId>();
    for (const [id, edge] of allEdges) {
      if (vertices.has(edge.sourceId) || vertices.has(edge.targetId)) {
        associatedEdges.add(id);
      }
    }
    const edgesToRemove = setUnion(edges, associatedEdges);

    // Remove vertices
    if (vertices.size > 0) {
      setVertices(prev => deleteFromMap(prev, vertices));
      setSelectedVertices(prev => setDifference(prev, vertices));
      setOutOfFocusVertices(prev => setDifference(prev, vertices));
      setFilteredVertices(prev => setDifference(prev, vertices));
    }

    // Remove edges
    if (edgesToRemove.size > 0) {
      setEdges(prev => deleteFromMap(prev, edgesToRemove));
      setSelectedEdges(prev => setDifference(prev, edgesToRemove));
      setOutOfFocusEdges(prev => setDifference(prev, edgesToRemove));
      setFilteredEdges(prev => setDifference(prev, edgesToRemove));
    }

    updateGraphStorage();
  };
}

function deleteFromMap<Key, Value>(map: Map<Key, Value>, keys: Set<Key>) {
  const copiedMap = new Map(map);
  keys.forEach(id => {
    copiedMap.delete(id);
  });
  return copiedMap;
}

export function useRemoveNodeFromGraph(nodeId: VertexId) {
  const removeFromGraph = useRemoveFromGraph();

  return () => removeFromGraph({ vertices: [nodeId] });
}

export function useRemoveEdgeFromGraph(edgeId: EdgeId) {
  const removeFromGraph = useRemoveFromGraph();

  return () => removeFromGraph({ edges: [edgeId] });
}

export function useClearGraph() {
  return useAtomCallback(
    useCallback((_get, set) => {
      logger.log("Clearing graph state...");
      set(nodesAtom, RESET);
      set(edgesAtom, RESET);
      set(nodesSelectedIdsAtom, RESET);
      set(edgesSelectedIdsAtom, RESET);
      set(nodesOutOfFocusIdsAtom, RESET);
      set(edgesOutOfFocusIdsAtom, RESET);
      set(nodesFilteredIdsAtom, RESET);
      set(edgesFilteredIdsAtom, RESET);
      set(activeGraphSessionAtom, RESET);
      // Clearing dismisses the offer and cancels a restore in flight
      set(restoreSessionStateAtom, { status: "settled" });
    }, []),
  );
}
