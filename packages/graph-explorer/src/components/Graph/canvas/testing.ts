import cytoscape from "cytoscape";
import { onTestFinished, vi } from "vite-plus/test";

import { createRecordingCanvasContext } from "@/utils/testing";

import type { CytoscapeCanvas, CytoscapeType } from "../Graph.model";
import type { GraphEdge, GraphNode } from "../Graph.model";

import {
  type CanvasElements,
  type CanvasSnapshot,
  snapshotCanvas,
} from "./diffCanvas";

/** Canvas elements with nothing in them, apart from the given fields. */
export function elements(overrides: Partial<CanvasElements>): CanvasElements {
  return {
    nodes: [],
    edges: [],
    outOfFocusNodesIds: new Set(),
    outOfFocusEdgesIds: new Set(),
    ...overrides,
  };
}

/** A canvas snapshot of `elements(overrides)`. */
export function snapshot(overrides: Partial<CanvasElements>): CanvasSnapshot {
  return snapshotCanvas(elements(overrides));
}

/** A graph node with the given id and extra data fields. */
export function node(
  id: string,
  fields: Record<string, unknown> = {},
): GraphNode {
  return { data: { id, ...fields } };
}

/** A graph edge with the given id, endpoints, and extra data fields. */
export function edge(
  id: string,
  source: string,
  target: string,
  fields: Record<string, unknown> = {},
): GraphEdge {
  return { data: { id, source, target, ...fields } };
}

/** A headless Cytoscape instance with styles on, destroyed when the test ends. */
export function createGraph(): cytoscape.Core {
  const cy = cytoscape({ headless: true, styleEnabled: true });
  onTestFinished(() => cy.destroy());
  return cy;
}

/**
 * Records the id of each element Cytoscape restyles from now on.
 *
 * Cytoscape emits "style" on each element it marks for a restyle, once per element per batch, so these ids are the restyle work an update caused.
 */
export function recordRestyles(cy: cytoscape.Core): string[] {
  const restyled: string[] = [];
  cy.on("style", event => {
    const element: cytoscape.SingularElementArgument = event.target;
    restyled.push(element.id());
  });
  return restyled;
}

/**
 * Gives a headless `cy` a container, a viewport of 800 by 600, a zoom range that draws badges, and a stand-in for the `cytoscape-canvas` layer, which needs a real canvas.
 */
export function createBadgeLayer(cy: CytoscapeType) {
  const { context } = createRecordingCanvasContext();
  let clears = 0;
  let layers = 0;
  const canvas = { getContext: () => context } as unknown as HTMLCanvasElement;
  const layer: CytoscapeCanvas = {
    cyCanvas: () => layer,
    getCanvas: () => canvas,
    clear: () => {
      clears += 1;
    },
    resetTransform: () => {},
    setTransform: () => {},
  };
  cy.minZoom(0.01);
  cy.maxZoom(5);
  vi.spyOn(cy, "width").mockReturnValue(800);
  vi.spyOn(cy, "height").mockReturnValue(600);
  vi.spyOn(cy, "container").mockReturnValue(document.createElement("div"));
  cy.cyCanvas = () => {
    layers += 1;
    return layer;
  };
  return {
    /** Times the layer was cleared, once per draw. */
    clears: () => clears,
    /** Badge layers created on `cy`. */
    layers: () => layers,
  };
}
