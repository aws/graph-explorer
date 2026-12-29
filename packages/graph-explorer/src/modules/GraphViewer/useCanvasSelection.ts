import { useStore } from "jotai";
import { useRef } from "react";

import type { SelectedElements } from "@/components/Graph";
import type { ElementEventCallback } from "@/components/Graph/canvas/canvasEvents";

import {
  createRenderedEdgeId,
  createRenderedVertexId,
  type EdgeId,
  edgesSelectedIdsAtom,
  getEdgeIdFromRenderedEdgeId,
  getVertexIdFromRenderedVertexId,
  nodesSelectedIdsAtom,
  type RenderedEdgeId,
  type RenderedVertex,
  type RenderedVertexId,
  useGraphViewSidebar,
  type VertexId,
} from "@/core";

import { type GraphSelection, useGraphSelection } from "./useGraphSelection";

type PendingClick = {
  vertexId: VertexId;
  previous: GraphSelection;
  selection?: { vertices: Set<VertexId>; edges: Set<EdgeId> };
};

/** Select on the first tap, but wait to open details until we know it isn't an expansion. */
export function useCanvasSelection(expand: (id: VertexId) => void) {
  const { graphSelection, replaceGraphSelection } = useGraphSelection();
  const { autoOpenDetails } = useGraphViewSidebar();
  const store = useStore();
  const pending = useRef<PendingClick | null>(null);

  function stillSelected(click: PendingClick) {
    return (
      click.selection &&
      store.get(nodesSelectedIdsAtom) === click.selection.vertices &&
      store.get(edgesSelectedIdsAtom) === click.selection.edges
    );
  }

  const onNodeClick: ElementEventCallback<RenderedVertex["data"]> = (
    _,
    { vertexId },
  ) => {
    // Both taps fire this callback. Keep the selection before the first.
    if (pending.current?.vertexId !== vertexId) {
      pending.current = { vertexId, previous: graphSelection };
    }
  };

  // An edge tap cancels the canvas's pending single-tap event even if
  // the preceding node tap made no change to the selection.
  function onEdgeClick() {
    pending.current = null;
  }

  function onNodeSingleClick() {
    const click = pending.current;
    pending.current = null;
    if (
      click?.selection &&
      stillSelected(click) &&
      click.selection.vertices.size + click.selection.edges.size === 1
    ) {
      autoOpenDetails();
    }
  }

  const onNodeDoubleClick: ElementEventCallback<RenderedVertex["data"]> = (
    _,
    { vertexId },
  ) => {
    const click = pending.current;
    pending.current = null;
    // Two fast taps can arrive before Cytoscape reports any change.
    if (click && (!click.selection || stillSelected(click))) {
      replaceGraphSelection({ ...click.previous, disableSideEffects: true });
    }
    expand(vertexId);
  };

  function onSelectedElementIdsChange({ nodeIds, edgeIds }: SelectedElements) {
    const vertices = Array.from(
      nodeIds as Set<RenderedVertexId>,
      getVertexIdFromRenderedVertexId,
    );
    const edges = Array.from(
      edgeIds as Set<RenderedEdgeId>,
      getEdgeIdFromRenderedEdgeId,
    );
    const click = pending.current;
    if (
      !click ||
      click.selection ||
      (!nodeIds.has(createRenderedVertexId(click.vertexId)) &&
        !click.previous.isVertexSelected(click.vertexId))
    ) {
      pending.current = null;
      replaceGraphSelection({ vertices, edges });
      return;
    }

    replaceGraphSelection({ vertices, edges, disableSideEffects: true });
    // Other views can replace the selection while the click is pending.
    click.selection = {
      vertices: store.get(nodesSelectedIdsAtom),
      edges: store.get(edgesSelectedIdsAtom),
    };
  }

  return {
    selectedNodesIds: graphSelection.vertices.map(createRenderedVertexId),
    selectedEdgesIds: graphSelection.edges.map(createRenderedEdgeId),
    onSelectedElementIdsChange,
    onEdgeClick,
    onNodeClick,
    onNodeSingleClick,
    onNodeDoubleClick,
  };
}
