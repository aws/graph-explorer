import { useEffect, useState } from "react";

import type {
  CytoscapeType,
  GraphEdge,
  GraphNode,
  Selection,
} from "../Graph.model";
import type { StyleSubscriber } from "../hooks/useManageStyles";
import type { BadgeRenderer } from "./canvasBadges";

import { type CanvasHandlers, GraphCanvas } from "./GraphCanvas";

export type UseGraphCanvasProps = CanvasHandlers &
  Pick<
    Selection,
    "selectedNodesIds" | "selectedEdgesIds" | "selectedGroupsIds"
  > & {
    cy?: CytoscapeType;
    nodes: GraphNode[];
    edges: GraphEdge[];
    outOfFocusNodesIds: Set<string>;
    outOfFocusEdgesIds: Set<string>;
    autounselectify?: boolean;
    disableSelectionEvents?: boolean;
    /** Lets function mappers in the styles signal that their values changed, so the canvas restyles in place. */
    subscribeStyles?: StyleSubscriber;
    /** Draws each node's badges on an overlay canvas. */
    getNodeBadges?: BadgeRenderer;
  };

const NO_IDS: string[] = [];

/** Keeps a `GraphCanvas` in line with the props and attached to `cy`, and returns it. */
export function useGraphCanvas({
  cy,
  nodes,
  edges,
  outOfFocusNodesIds,
  outOfFocusEdgesIds,
  selectedNodesIds = NO_IDS,
  selectedEdgesIds = NO_IDS,
  selectedGroupsIds = NO_IDS,
  autounselectify = false,
  disableSelectionEvents = false,
  subscribeStyles,
  getNodeBadges,
  ...handlers
}: UseGraphCanvasProps): GraphCanvas {
  const [canvas] = useState(() => new GraphCanvas());

  useEffect(() => {
    canvas.setHandlers(handlers);
  });

  useEffect(() => {
    canvas.update({ nodes, edges, outOfFocusNodesIds, outOfFocusEdgesIds });
  }, [canvas, nodes, edges, outOfFocusNodesIds, outOfFocusEdgesIds]);

  useEffect(() => {
    canvas.setSelectionOptions({ autounselectify, disableSelectionEvents });
  }, [canvas, autounselectify, disableSelectionEvents]);
  useEffect(() => {
    canvas.select("nodes", selectedNodesIds);
  }, [canvas, selectedNodesIds]);
  useEffect(() => {
    canvas.select("groups", selectedGroupsIds);
  }, [canvas, selectedGroupsIds]);
  useEffect(() => {
    canvas.select("edges", selectedEdgesIds);
  }, [canvas, selectedEdgesIds]);

  useEffect(() => {
    canvas.setStyleSubscriber(subscribeStyles);
  }, [canvas, subscribeStyles]);

  useEffect(() => {
    canvas.setBadgeRenderer(getNodeBadges);
  }, [canvas, getNodeBadges]);

  useEffect(() => {
    if (cy) {
      return canvas.attach(cy);
    }
  }, [canvas, cy]);

  return canvas;
}
