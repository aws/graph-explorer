// @vitest-environment happy-dom
import cytoscape from "cytoscape";
import d3Force from "cytoscape-d3-force";
import dagre from "cytoscape-dagre";
import fcose from "cytoscape-fcose";
import { describe, expect, onTestFinished, test, vi } from "vite-plus/test";

import type { LayoutName } from "@/core/graphLayout";

import type { ExpandBehavior } from "../Graph.model";
import type { Point, PositionMap } from "./geometry";

import { REVEAL_PADDING } from "../expand/camera";
import { availableLayoutsConfig } from "../helpers/layoutConfig";
import { finishGlide } from "./motion";
import {
  placeAfterChange,
  relayoutAligned,
  rememberDraggedPositions,
  runFullLayout,
  settleMotion,
  stopFullLayout,
} from "./stableLayout";

cytoscape.use(dagre);
cytoscape.use(fcose);
cytoscape.use(d3Force);

type NodeSpec = { id: string; at?: Point };

function reduceMotion(reduce: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(query => ({
    matches: reduce,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function edge(source: string, target: string) {
  return { data: { id: `${source}->${target}`, source, target } };
}

function node({ id, at }: NodeSpec) {
  return { data: { id }, position: at ?? { x: 0, y: 0 } };
}

/** A headless canvas of 40 by 40 nodes on an 800 by 600 screen, with reduced motion unless a test says otherwise. */
function canvas(nodes: NodeSpec[], edges: [string, string][]) {
  reduceMotion(true);
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    layout: { name: "preset", fit: false },
    style: [{ selector: "node", style: { width: 40, height: 40 } }],
    elements: [...nodes.map(node), ...edges.map(([s, t]) => edge(s, t))],
  });
  onTestFinished(() => cy.destroy());
  vi.spyOn(cy, "width").mockReturnValue(800);
  vi.spyOn(cy, "height").mockReturnValue(600);
  return cy;
}

/** Adds nodes and edges the way a graph change does, then places them. */
function change(
  cy: cytoscape.Core,
  {
    layout = "F_COSE",
    nodes = [],
    edges = [],
    expandBehavior = {
      knownNodeIds: new Set(),
      positions: new Map(),
      highlight: true,
    },
  }: {
    layout?: LayoutName;
    nodes?: NodeSpec[];
    edges?: [string, string][];
    expandBehavior?: ExpandBehavior;
  },
) {
  const previousNodeIds = new Set(cy.nodes().map(n => n.id()));
  const previousEdgeIds = new Set(cy.edges().map(e => e.id()));
  cy.add([...nodes.map(node), ...edges.map(([s, t]) => edge(s, t))]);
  return placeAfterChange({
    cy,
    layout,
    previousNodeIds,
    previousEdgeIds,
    additionalLayoutsConfig: {},
    expandBehavior,
  });
}

function positionOf(cy: cytoscape.Core, id: string): Point {
  return { ...cy.getElementById(id).position() };
}

function snapshot(cy: cytoscape.Core): PositionMap {
  return new Map(cy.nodes().map(n => [n.id(), positionOf(cy, n.id())]));
}

function overlappingPairs(cy: cytoscape.Core) {
  // The ring does not count as part of the node. Cytoscape folds underlays into the overlay bounds.
  const boxes = cy.nodes().map(n => ({
    id: n.id(),
    box: n.boundingBox({ includeOverlays: false, includeUnderlays: false }),
  }));
  const pairs: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].box;
      const b = boxes[j].box;
      if (
        Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 1e-6 &&
        Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 1e-6
      ) {
        pairs.push(`${boxes[i].id}|${boxes[j].id}`);
      }
    }
  }
  return pairs;
}

function ringed(cy: cytoscape.Core) {
  return cy
    .nodes()
    .filter(n => Number(n.style("underlay-opacity")) === 0.5)
    .map(n => n.id())
    .toSorted();
}

const NEW_NODES = ["new-1", "new-2", "new-3", "new-4", "new-5"].map(id => ({
  id,
}));

/** An expanded node at the origin, its old neighbors to the left, and a node far off to the right. */
function expandDrawing() {
  return canvas(
    [
      { id: "anchor", at: { x: 0, y: 0 } },
      { id: "up-left", at: { x: -40, y: -150 } },
      { id: "left", at: { x: -150, y: 0 } },
      { id: "down-left", at: { x: -40, y: 150 } },
      { id: "far", at: { x: 3000, y: 0 } },
    ],
    [
      ["anchor", "up-left"],
      ["anchor", "left"],
      ["anchor", "down-left"],
    ],
  );
}

function expandAnchor(cy: cytoscape.Core, expandBehavior?: ExpandBehavior) {
  return change(cy, {
    nodes: NEW_NODES,
    edges: NEW_NODES.map(({ id }) => ["anchor", id]),
    expandBehavior,
  });
}

function twoNodes() {
  return canvas(
    [
      { id: "a", at: { x: 0, y: 0 } },
      { id: "b", at: { x: 100, y: 0 } },
    ],
    [["a", "b"]],
  );
}

function presetLayout(cy: cytoscape.Core, positions: Record<string, Point>) {
  return cy.layout({ name: "preset", positions, fit: false, animate: false });
}

/** Runs the full Layout as a preset layout that puts each node at `at`. */
function fullLayout(
  cy: cytoscape.Core,
  {
    at,
    animate = false,
    positions,
  }: {
    at: Record<string, Point>;
    animate?: boolean;
    positions: PositionMap;
  },
) {
  runFullLayout({
    cy,
    layout: "DAGRE_TB",
    additionalLayoutsConfig: { DAGRE_TB: { name: "preset", positions: at } },
    animate,
    positions,
  });
}

function fakeFrames() {
  vi.useFakeTimers({
    toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
  });
  onTestFinished(() => {
    vi.useRealTimers();
  });
}

const LAID_OUT = { a: { x: 10, y: 20 }, b: { x: 30, y: 40 } };

describe("runFullLayout", () => {
  test("remembers every node's position once the layout stops", () => {
    const cy = twoNodes();
    const positions: PositionMap = new Map();

    fullLayout(cy, { at: LAID_OUT, positions });

    expect(positions).toStrictEqual(
      new Map([
        ["a", { x: 10, y: 20 }],
        ["b", { x: 30, y: 40 }],
      ]),
    );
  });

  test("forgets nodes that are not on the canvas when the layout stops", () => {
    const cy = twoNodes();
    const positions: PositionMap = new Map([["hidden", { x: 500, y: 500 }]]);

    fullLayout(cy, { at: LAID_OUT, positions });

    expect([...positions.keys()]).toStrictEqual(["a", "b"]);
  });

  test("ignores a different layout stopping", async () => {
    fakeFrames();
    const cy = twoNodes();
    const positions: PositionMap = new Map();

    fullLayout(cy, { at: LAID_OUT, animate: true, positions });
    presetLayout(cy, { a: { x: 50, y: 60 } }).run();
    const beforeFrames = new Map(positions);
    await vi.advanceTimersByTimeAsync(1000);

    expect(beforeFrames).toStrictEqual(new Map());
    expect(positions).toStrictEqual(
      new Map([
        ["a", { x: 10, y: 20 }],
        ["b", { x: 30, y: 40 }],
      ]),
    );
  });

  test("keeps no positions from a full layout a later change stopped", async () => {
    fakeFrames();
    const cy = twoNodes();
    const positions: PositionMap = new Map();
    fullLayout(cy, { at: LAID_OUT, animate: true, positions });

    const stopped = stopFullLayout(cy);
    await vi.advanceTimersByTimeAsync(1000);

    expect(stopped).toBe(true);
    expect(positions).toStrictEqual(new Map());
  });
});

describe("rememberDraggedPositions", () => {
  test("writes a node's position when the user drops it", () => {
    const cy = twoNodes();
    const positions: PositionMap = new Map();
    rememberDraggedPositions(cy, positions);

    const dragged = cy.getElementById("a");
    dragged.position({ x: 70, y: 80 });
    dragged.emit("dragfree");

    expect(positions).toStrictEqual(new Map([["a", { x: 70, y: 80 }]]));
  });

  test("stops writing positions once cleaned up", () => {
    const cy = twoNodes();
    const positions: PositionMap = new Map();
    const cleanup = rememberDraggedPositions(cy, positions);

    cleanup();
    const dragged = cy.getElementById("a");
    dragged.position({ x: 70, y: 80 });
    dragged.emit("dragfree");

    expect(positions).toStrictEqual(new Map());
  });

  test("cleanup does not throw after the canvas is destroyed", () => {
    const cy = twoNodes();
    const cleanup = rememberDraggedPositions(cy, new Map());

    cy.destroy();

    expect(cleanup).not.toThrow();
  });
});

describe("placeAfterChange", () => {
  test("fans new nodes into the open side of the expanded node and leaves the rest of the drawing", () => {
    const cy = expandDrawing();

    const placed = expandAnchor(cy);

    expect(placed).toBe(true);
    expect(NEW_NODES.every(({ id }) => positionOf(cy, id).x > 0)).toBe(true);
    expect(positionOf(cy, "anchor")).toStrictEqual({ x: 0, y: 0 });
    expect(positionOf(cy, "far")).toStrictEqual({ x: 3000, y: 0 });
    expect(overlappingPairs(cy)).toStrictEqual([]);
  });

  test("keeps every old node's rank and puts new successors one rank down in a hierarchical layout", () => {
    const cy = canvas(
      [
        { id: "root", at: { x: 0, y: 0 } },
        { id: "left", at: { x: -100, y: 100 } },
        { id: "right", at: { x: 100, y: 100 } },
      ],
      [
        ["root", "left"],
        ["root", "right"],
      ],
    );

    change(cy, {
      layout: "DAGRE_TB",
      nodes: [{ id: "child-1" }, { id: "child-2" }],
      edges: [
        ["right", "child-1"],
        ["right", "child-2"],
      ],
    });

    expect(
      ["root", "left", "right"].map(id => positionOf(cy, id).y),
    ).toStrictEqual([0, 100, 100]);
    expect(
      ["child-1", "child-2"].map(id => positionOf(cy, id).y),
    ).toStrictEqual([200, 200]);
  });

  test("lays out an added chain with no edge to the drawing in ranks beside it", () => {
    const cy = canvas(
      [
        { id: "root", at: { x: 0, y: 0 } },
        { id: "left", at: { x: -100, y: 100 } },
        { id: "right", at: { x: 100, y: 100 } },
      ],
      [
        ["root", "left"],
        ["root", "right"],
      ],
    );

    change(cy, {
      layout: "DAGRE_TB",
      nodes: [{ id: "x" }, { id: "y" }, { id: "z" }],
      edges: [
        ["x", "y"],
        ["y", "z"],
      ],
    });

    const [x, y, z] = ["x", "y", "z"].map(id => positionOf(cy, id));
    expect(x.y).toBeLessThan(y.y);
    expect(y.y).toBeLessThan(z.y);
    expect([x, y, z].every(p => p.x > 100)).toBe(true);
    expect(overlappingPairs(cy)).toStrictEqual([]);
  });

  test("finishes laying out an added group before it returns when the layout is D3", async () => {
    const cy = twoNodes();
    const expandBehavior: ExpandBehavior = {
      knownNodeIds: new Set(["a", "b"]),
      positions: new Map(),
      highlight: true,
    };

    change(cy, {
      layout: "D3",
      nodes: [{ id: "x" }, { id: "y" }, { id: "z" }],
      edges: [
        ["x", "y"],
        ["y", "z"],
      ],
      expandBehavior,
    });
    // D3's simulation runs on real animation frames, so fake timers cannot drive it.
    await new Promise(resolve => setTimeout(resolve, 500));

    const group = ["x", "y", "z"];
    expect(new Map(group.map(id => [id, positionOf(cy, id)]))).toStrictEqual(
      new Map(group.map(id => [id, expandBehavior.positions.get(id)])),
    );
  });

  test("asks for the full layout when nothing gives a place to start", () => {
    const cy = canvas([], []);

    const placed = change(cy, {
      nodes: [
        { id: "a", at: { x: 5, y: 5 } },
        { id: "b", at: { x: 9, y: 9 } },
      ],
      edges: [["a", "b"]],
    });

    expect(placed).toBe(false);
    expect([positionOf(cy, "a"), positionOf(cy, "b")]).toStrictEqual([
      { x: 5, y: 5 },
      { x: 9, y: 9 },
    ]);
  });

  test("returns a node that comes back to its last spot", () => {
    const cy = canvas(
      [
        { id: "a", at: { x: 0, y: 0 } },
        { id: "b", at: { x: 300, y: 50 } },
      ],
      [["a", "b"]],
    );
    const expandBehavior: ExpandBehavior = {
      knownNodeIds: new Set(["a", "b"]),
      positions: new Map(),
      highlight: true,
    };
    change(cy, { nodes: [{ id: "c" }], edges: [["a", "c"]], expandBehavior });

    cy.getElementById("b").remove();
    change(cy, { expandBehavior });
    change(cy, { nodes: [{ id: "b" }], edges: [["a", "b"]], expandBehavior });

    expect(positionOf(cy, "b")).toStrictEqual({ x: 300, y: 50 });
  });

  test("puts remembered nodes back and fits the camera when the canvas starts empty", () => {
    const cy = canvas([], []);
    const positions: PositionMap = new Map([
      ["a", { x: -2000, y: 0 }],
      ["b", { x: 2000, y: 0 }],
    ]);

    change(cy, {
      nodes: [{ id: "a" }, { id: "b" }],
      edges: [["a", "b"]],
      expandBehavior: {
        knownNodeIds: new Set(["a", "b"]),
        positions,
        highlight: true,
      },
    });

    expect([positionOf(cy, "a"), positionOf(cy, "b")]).toStrictEqual([
      { x: -2000, y: 0 },
      { x: 2000, y: 0 },
    ]);
    const onScreen = ["a", "b"].every(id => {
      const p = cy.getElementById(id).renderedPosition();
      return p.x >= 0 && p.x <= 800 && p.y >= 0 && p.y <= 600;
    });
    expect(onScreen).toBe(true);
  });

  test("rings the new nodes and the old nodes that gained an edge, but not the expanded node", () => {
    const cy = canvas(
      [
        { id: "anchor", at: { x: 0, y: 0 } },
        { id: "linked", at: { x: -150, y: 0 } },
        { id: "untouched", at: { x: -150, y: 150 } },
      ],
      [
        ["anchor", "linked"],
        ["linked", "untouched"],
      ],
    );

    change(cy, {
      nodes: [{ id: "new-1" }, { id: "new-2" }],
      edges: [
        ["anchor", "new-1"],
        ["anchor", "new-2"],
        ["linked", "new-1"],
      ],
    });

    expect(ringed(cy)).toStrictEqual(["linked", "new-1", "new-2"]);
  });

  test("rings nothing when highlight on expand is off", () => {
    const cy = expandDrawing();

    expandAnchor(cy, {
      knownNodeIds: new Set(),
      positions: new Map(),
      highlight: false,
    });

    expect(ringed(cy)).toStrictEqual([]);
  });

  test("rings both ends of an added edge between nodes on the canvas, without moving the camera", () => {
    const cy = canvas(
      [
        { id: "a", at: { x: 0, y: 0 } },
        { id: "b", at: { x: 300, y: 0 } },
      ],
      [],
    );
    cy.viewport({ zoom: 1, pan: { x: -5000, y: -5000 } });

    change(cy, { edges: [["a", "b"]] });

    expect(ringed(cy)).toStrictEqual(["a", "b"]);
    expect({ zoom: cy.zoom(), pan: cy.pan() }).toStrictEqual({
      zoom: 1,
      pan: { x: -5000, y: -5000 },
    });
  });

  test("starts new nodes on the expanded node when motion is allowed", () => {
    const cy = expandDrawing();
    reduceMotion(false);

    expandAnchor(cy);

    expect(NEW_NODES.map(({ id }) => positionOf(cy, id))).toStrictEqual(
      NEW_NODES.map(() => ({ x: 0, y: 0 })),
    );
  });

  test("glides new nodes to where an expand without motion puts them", () => {
    const reference = expandDrawing();
    expandAnchor(reference);
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
    });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const cy = expandDrawing();
    reduceMotion(false);

    expandAnchor(cy);
    vi.advanceTimersByTime(1000);

    expect(snapshot(cy)).toStrictEqual(snapshot(reference));
  });

  test("leaves a node moved after the glide ends where it was put", () => {
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
    });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const cy = expandDrawing();
    reduceMotion(false);
    expandAnchor(cy);
    vi.advanceTimersByTime(1000);

    cy.getElementById("new-1").position({ x: 900, y: 900 });
    finishGlide(cy);

    expect(positionOf(cy, "new-1")).toStrictEqual({ x: 900, y: 900 });
  });

  test("places a second expand against where the first expand's glide ends", () => {
    const cy = expandDrawing();
    reduceMotion(false);

    expandAnchor(cy);
    change(cy, {
      nodes: [{ id: "next-1" }, { id: "next-2" }],
      edges: [
        ["anchor", "next-1"],
        ["anchor", "next-2"],
      ],
    });
    finishGlide(cy);

    expect(overlappingPairs(cy)).toStrictEqual([]);
  });

  test("keeps the camera still when the new nodes land on screen", () => {
    const cy = expandDrawing();
    cy.viewport({ zoom: 1, pan: { x: 400, y: 300 } });

    expandAnchor(cy);

    expect({ zoom: cy.zoom(), pan: cy.pan() }).toStrictEqual({
      zoom: 1,
      pan: { x: 400, y: 300 },
    });
  });

  test("pans to bring new nodes past the screen edge into view, without zooming", () => {
    const cy = expandDrawing();
    // The expanded node sits 40 px from the right edge, so its new nodes land off screen.
    cy.viewport({ zoom: 1, pan: { x: 760, y: 300 } });

    expandAnchor(cy);

    const inside = NEW_NODES.every(({ id }) => {
      const p = cy.getElementById(id).renderedPosition();
      return (
        p.x >= REVEAL_PADDING &&
        p.x <= 800 - REVEAL_PADDING &&
        p.y >= REVEAL_PADDING &&
        p.y <= 600 - REVEAL_PADDING
      );
    });
    expect(inside).toBe(true);
    expect(cy.zoom()).toBe(1);
  });

  test("rings no node and keeps the camera still when a filter shows remembered nodes again", () => {
    const cy = canvas(
      [
        { id: "a", at: { x: 0, y: 0 } },
        { id: "b", at: { x: 300, y: 50 } },
      ],
      [["a", "b"]],
    );
    const expandBehavior: ExpandBehavior = {
      knownNodeIds: new Set(["a", "b"]),
      positions: new Map([["b", { x: 300, y: 50 }]]),
      highlight: true,
    };
    cy.getElementById("b").remove();
    change(cy, { expandBehavior });
    cy.viewport({ zoom: 1, pan: { x: -5000, y: -5000 } });

    change(cy, { nodes: [{ id: "b" }], edges: [["a", "b"]], expandBehavior });

    expect(ringed(cy)).toStrictEqual([]);
    expect({ zoom: cy.zoom(), pan: cy.pan() }).toStrictEqual({
      zoom: 1,
      pan: { x: -5000, y: -5000 },
    });
  });

  test("puts nodes a re-run layout forgot beside their neighbors, apart, with no ring and no camera move", () => {
    const cy = canvas(
      [
        { id: "a", at: { x: 2000, y: 2000 } },
        { id: "b", at: { x: 3000, y: 3000 } },
        { id: "c", at: { x: 1000, y: 3000 } },
      ],
      [
        ["a", "b"],
        ["a", "c"],
      ],
    );
    const expandBehavior: ExpandBehavior = {
      knownNodeIds: new Set(["a", "b", "c"]),
      positions: snapshot(cy),
      highlight: true,
    };
    cy.remove("#b, #c");
    change(cy, { layout: "CONCENTRIC", expandBehavior });
    relayoutAligned({
      cy,
      layout: "CONCENTRIC",
      additionalLayoutsConfig: {},
      positions: expandBehavior.positions,
    });
    cy.viewport({ zoom: 1, pan: { x: -5000, y: -5000 } });

    change(cy, {
      layout: "CONCENTRIC",
      nodes: [{ id: "b" }, { id: "c" }],
      edges: [
        ["a", "b"],
        ["a", "c"],
      ],
      expandBehavior,
    });

    const a = positionOf(cy, "a");
    const distances = ["b", "c"].map(id => {
      const p = positionOf(cy, id);
      return Math.hypot(p.x - a.x, p.y - a.y);
    });
    expect(distances.every(d => d < 300)).toBe(true);
    expect(overlappingPairs(cy)).toStrictEqual([]);
    expect(ringed(cy)).toStrictEqual([]);
    expect({ zoom: cy.zoom(), pan: cy.pan() }).toStrictEqual({
      zoom: 1,
      pan: { x: -5000, y: -5000 },
    });
  });
});

describe("settleMotion", () => {
  test("lets a layout run next keep its positions instead of the glide's", () => {
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
    });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const cy = expandDrawing();
    reduceMotion(false);
    expandAnchor(cy);
    const laidOut = Object.fromEntries(
      cy.nodes().map((node, i) => [node.id(), { x: i * 100, y: 1000 }]),
    );

    settleMotion(cy);
    presetLayout(cy, laidOut).run();
    vi.advanceTimersByTime(1000);

    expect(Object.fromEntries(snapshot(cy))).toStrictEqual(laidOut);
  });
});

/** A hub at (2000, 2000) with six leaves around it at uneven angles. */
function starDrawing() {
  const leaves = [0.3, 1.1, 2.2, 3.0, 4.4, 5.5].map((angle, i) => ({
    id: `leaf-${i}`,
    at: {
      x: 2000 + 150 * Math.cos(angle),
      y: 2000 + 150 * Math.sin(angle),
    },
  }));
  return canvas(
    [{ id: "hub", at: { x: 2000, y: 2000 } }, ...leaves],
    leaves.map(({ id }) => ["hub", id]),
  );
}

function summedDistance(a: PositionMap, b: PositionMap) {
  let sum = 0;
  for (const [id, p] of a) {
    const q = b.get(id);
    sum += q ? Math.hypot(p.x - q.x, p.y - q.y) : Infinity;
  }
  return sum;
}

describe("relayoutAligned", () => {
  test("turns and mirrors the full layout onto the drawing on screen without moving the camera", () => {
    const raw = starDrawing();
    const rawOptions = {
      ...availableLayoutsConfig.CONCENTRIC,
      animate: false,
      fit: false,
    };
    raw.layout(rawOptions).run();
    // The drawing on screen is the full layout mirrored, turned a quarter and moved.
    const start: PositionMap = new Map(
      raw.nodes().map(n => {
        const p = n.position();
        return [n.id(), { x: p.y + 700, y: p.x - 250 }];
      }),
    );
    const cy = starDrawing();
    for (const [id, p] of start) {
      cy.getElementById(id).position(p);
    }

    relayoutAligned({
      cy,
      layout: "CONCENTRIC",
      additionalLayoutsConfig: {},
      positions: new Map(),
    });

    expect(summedDistance(snapshot(cy), start)).toBeLessThan(1e-6);
    expect({ zoom: cy.zoom(), pan: cy.pan() }).toStrictEqual({
      zoom: 1,
      pan: { x: 0, y: 0 },
    });
  });

  test("only moves a hierarchical layout onto the drawing's centroid, keeping its ranks level, and remembers the result", () => {
    const cy = canvas(
      [
        { id: "root", at: { x: 500, y: -300 } },
        { id: "a", at: { x: 420, y: -100 } },
        { id: "b", at: { x: 640, y: -120 } },
        { id: "c", at: { x: 380, y: 90 } },
      ],
      [
        ["root", "a"],
        ["root", "b"],
        ["a", "c"],
      ],
    );
    const centroidOf = (positions: PositionMap) => {
      const points = [...positions.values()];
      return {
        x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
        y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
      };
    };
    const startCentroid = centroidOf(snapshot(cy));
    const positions: PositionMap = new Map();

    relayoutAligned({
      cy,
      layout: "DAGRE_TB",
      additionalLayoutsConfig: {},
      positions,
    });

    const endCentroid = centroidOf(snapshot(cy));
    expect(endCentroid.x).toBeCloseTo(startCentroid.x, 6);
    expect(endCentroid.y).toBeCloseTo(startCentroid.y, 6);
    expect(positionOf(cy, "a").y).toBe(positionOf(cy, "b").y);
    expect(positions).toStrictEqual(snapshot(cy));
  });

  test("forgets nodes that are not on the canvas", () => {
    const cy = starDrawing();
    const positions: PositionMap = new Map([["hidden", { x: 0, y: 0 }]]);

    relayoutAligned({
      cy,
      layout: "CONCENTRIC",
      additionalLayoutsConfig: {},
      positions,
    });

    expect(positions.has("hidden")).toBe(false);
    expect(positions).toStrictEqual(snapshot(cy));
  });
});
