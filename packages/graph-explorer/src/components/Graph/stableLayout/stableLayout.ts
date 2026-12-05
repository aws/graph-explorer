import type cytoscape from "cytoscape";

import type { LayoutName } from "@/core/graphLayout";

import type { CytoscapeType, ExpandBehavior } from "../Graph.model";

import { REVEAL_PADDING } from "../expand/camera";
import { readGraphChange } from "../expand/graphChange";
import { highlight } from "../expand/highlight";
import { createLayout, type LayoutsConfig } from "../helpers/layout";
import {
  alignRigid,
  alignTranslate,
  distance,
  type ExtentMap,
  median,
  type PositionMap,
  separate,
} from "./geometry";
import { finishGlide, moveNodesAndCamera, setPositions } from "./motion";
import {
  GAP,
  type GroupLayout,
  rankPlacement,
  roomPlacement,
} from "./placement";
import { flowOf } from "./ranks";

const FALLBACK_EDGE_LENGTH = 100;

/** The relayout still running on each canvas, so the next change can stop it. */
const runningLayouts = new WeakMap<CytoscapeType, cytoscape.Layouts>();
/** The full Layout still running on each canvas, so a change can stop it. */
const fullLayouts = new WeakMap<CytoscapeType, cytoscape.Layouts>();

/**
 * Places the nodes a graph change added without running the Layout. Returns false when no node on the canvas or in
 * memory gives a place to start, so the caller runs the full Layout.
 */
export function placeAfterChange({
  cy,
  layout,
  previousNodeIds,
  previousEdgeIds,
  additionalLayoutsConfig,
  expandBehavior,
}: {
  cy: CytoscapeType;
  layout: LayoutName;
  previousNodeIds: Set<string>;
  previousEdgeIds: Set<string>;
  additionalLayoutsConfig: LayoutsConfig;
  expandBehavior: ExpandBehavior;
}): boolean {
  settleMotion(cy);

  const { knownNodeIds, positions } = expandBehavior;
  const { freshIds, anchorId, linkedIds } = readGraphChange({
    cy,
    previousNodeIds,
    previousEdgeIds,
    isKnown: id => knownNodeIds.has(id),
  });

  const before: PositionMap = new Map();
  const added: cytoscape.NodeSingular[] = [];
  cy.nodes().forEach(node => {
    if (previousNodeIds.has(node.id())) {
      before.set(node.id(), { ...node.position() });
    } else {
      added.push(node);
    }
  });
  // A removal or an edge-only change leaves every node where it is.
  if (!added.length) {
    if (expandBehavior.highlight && linkedIds.length) {
      highlight(cy, linkedIds);
    }
    return true;
  }

  const placed: PositionMap = new Map(before);
  for (const node of added) {
    const remembered = positions.get(node.id());
    if (remembered) {
      placed.set(node.id(), remembered);
    }
  }
  if (!placed.size) {
    return false;
  }
  // A node shown before but with no remembered spot is placed like a new one.
  const unplaced = added.filter(node => !placed.has(node.id()));

  const extents = nodeExtents(cy);
  const medianEdge = medianEdgeLength(cy, placed);
  const flow = flowOf(layout);
  const layOutGroup = groupLayout(cy, layout, additionalLayoutsConfig);
  const placement = flow
    ? rankPlacement(unplaced, placed, extents, flow, medianEdge, layOutGroup)
    : roomPlacement(cy, unplaced, placed, extents, medianEdge, layOutGroup);

  const after: PositionMap = new Map([
    ...placement.positions,
    ...placement.seeds,
  ]);
  // Old nodes glide from where they are, new nodes from the node they came from.
  const start: PositionMap = new Map([...placed, ...placement.entry]);
  // Push new nodes, and old nodes something already moved, off any node they land on. Untouched old nodes stay.
  const movable = new Set(added.map(node => node.id()));
  for (const [id, p] of placed) {
    const q = after.get(id);
    if (q && distance(p, q) > 0.5) {
      movable.add(id);
    }
  }
  separate(after, extents, movable, GAP);

  if (!before.size) {
    setPositions(cy, after);
    cy.fit(undefined, REVEAL_PADDING);
  } else {
    moveNodesAndCamera(cy, {
      start,
      after,
      revealIds:
        freshIds.length && anchorId ? [...freshIds, anchorId] : freshIds,
      highlightIds: expandBehavior.highlight ? [...freshIds, ...linkedIds] : [],
    });
  }

  for (const [id, p] of after) {
    positions.set(id, p);
  }
  return true;
}

/** Runs the full Layout, then moves its result onto the drawing on screen and glides the nodes there. */
export function relayoutAligned({
  cy,
  layout,
  additionalLayoutsConfig,
  positions,
}: {
  cy: CytoscapeType;
  layout: LayoutName;
  additionalLayoutsConfig: LayoutsConfig;
  positions: PositionMap;
}) {
  settleMotion(cy);
  if (cy.nodes().empty()) {
    return;
  }
  const before = snapshot(cy);
  const ids = [...before.keys()];
  const run = createLayout(cy, layout, additionalLayoutsConfig, {
    animate: false,
    fit: false,
  });
  runningLayouts.set(cy, run);
  // Runs in the layout's own task, so the page never paints the unaligned result.
  run.one("layoutstop", () => {
    if (runningLayouts.get(cy) !== run) {
      return;
    }
    runningLayouts.delete(cy);
    const after = snapshot(cy);
    if (flowOf(layout)) {
      alignTranslate(after, before, ids);
    } else {
      alignRigid(after, before, ids);
    }
    separate(after, nodeExtents(cy), new Set(ids), GAP);
    moveNodesAndCamera(cy, {
      start: before,
      after,
      revealIds: [],
      highlightIds: [],
    });
    replaceMemory(positions, after);
  });
  run.run();
}

/** Runs the full Layout and fits the camera, and once it stops makes its result the memory. */
export function runFullLayout({
  cy,
  layout,
  additionalLayoutsConfig,
  animate,
  positions,
}: {
  cy: CytoscapeType;
  layout: LayoutName;
  additionalLayoutsConfig: LayoutsConfig;
  animate: boolean;
  positions: PositionMap;
}) {
  settleMotion(cy);
  const run = createLayout(cy, layout, additionalLayoutsConfig, {
    animate,
    fit: true,
  });
  fullLayouts.set(cy, run);
  run.one("layoutstop", () => {
    // A layout a later change stopped never finished; its positions are not the drawing.
    if (fullLayouts.get(cy) !== run) {
      return;
    }
    fullLayouts.delete(cy);
    replaceMemory(positions, snapshot(cy));
  });
  run.run();
}

/** Stops the full Layout still running on this canvas. Returns whether one was. */
export function stopFullLayout(cy: CytoscapeType): boolean {
  const run = fullLayouts.get(cy);
  if (!run) {
    return false;
  }
  // `stop()` emits `layoutstop` at once, so the entry goes first.
  fullLayouts.delete(cy);
  run.stop();
  return true;
}

/** Writes a node's position into `positions` when the user drops it. Returns the cleanup. */
export function rememberDraggedPositions(
  cy: CytoscapeType,
  positions: PositionMap,
) {
  function onDragFree(event: cytoscape.EventObject) {
    const node: cytoscape.NodeSingular = event.target;
    positions.set(node.id(), { ...node.position() });
  }
  cy.on("dragfree", "node", onDragFree);
  return () => {
    // The canvas may be destroyed before this cleanup runs.
    if (!cy.destroyed()) {
      cy.off("dragfree", "node", onDragFree);
    }
  };
}

/** Stops anything still moving, so the drawing on screen is final before the next change reads it or a layout runs. */
export function settleMotion(cy: CytoscapeType) {
  // A layout's own stop halts its animations without the next-frame jump that `stop(true, true)` makes.
  stopFullLayout(cy);
  finishGlide(cy);
  cy.nodes().stop(true, true);
  cy.stop(true, true);
  const running = runningLayouts.get(cy);
  runningLayouts.delete(cy);
  running?.stop();
}

/** Makes `drawing` the whole position memory, so nodes off the canvas come back beside their neighbors. */
function replaceMemory(positions: PositionMap, drawing: PositionMap) {
  positions.clear();
  for (const [id, p] of drawing) {
    positions.set(id, p);
  }
}

function snapshot(cy: CytoscapeType): PositionMap {
  const positions: PositionMap = new Map();
  cy.nodes().forEach(node => {
    positions.set(node.id(), { ...node.position() });
  });
  return positions;
}

/**
 * Lays out a group with the current Layout, or fCoSE in place of D3, whose simulation runs on a timer and would finish
 * after placement returns.
 */
function groupLayout(
  cy: CytoscapeType,
  layout: LayoutName,
  additionalLayoutsConfig: LayoutsConfig,
): GroupLayout {
  return nodes => {
    createLayout(
      cy,
      layout === "D3" ? "F_COSE" : layout,
      additionalLayoutsConfig,
      { animate: false, fit: false, eles: nodes.union(nodes.edgesWith(nodes)) },
    ).run();
    return new Map(nodes.map(node => [node.id(), { ...node.position() }]));
  };
}

/** Each node's half width and height, label included, so a label counts as part of the node. */
function nodeExtents(cy: CytoscapeType): ExtentMap {
  const extents: ExtentMap = new Map();
  cy.nodes().forEach(node => {
    const box = node.boundingBox({
      includeLabels: true,
      includeOverlays: false,
      includeUnderlays: false,
    });
    extents.set(node.id(), { hw: box.w / 2, hh: box.h / 2 });
  });
  return extents;
}

function medianEdgeLength(cy: CytoscapeType, positions: PositionMap) {
  const lengths: number[] = [];
  cy.edges().forEach(edge => {
    const a = positions.get(edge.source().id());
    const b = positions.get(edge.target().id());
    if (a && b) {
      lengths.push(distance(a, b));
    }
  });
  return median(lengths) || FALLBACK_EDGE_LENGTH;
}
