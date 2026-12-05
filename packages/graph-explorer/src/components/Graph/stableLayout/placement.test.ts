import cytoscape from "cytoscape";
import { describe, expect, onTestFinished, test } from "vite-plus/test";

import type { ExtentMap, Point, PositionMap } from "./geometry";

import { GAP, rankPlacement, roomPlacement } from "./placement";

const EDGE_LENGTH = 100;

type NodeSpec = { id: string; type?: string };

function graph(nodes: NodeSpec[], edges: [string, string][]) {
  const cy = cytoscape({
    headless: true,
    elements: [
      ...nodes.map(({ id, type }) => ({ data: { id, type } })),
      ...edges.map(([source, target]) => ({
        data: { id: `${source}->${target}`, source, target },
      })),
    ],
  });
  onTestFinished(() => cy.destroy());
  return cy;
}

function extentsFor(cy: cytoscape.Core): ExtentMap {
  return new Map(cy.nodes().map(node => [node.id(), { hw: 20, hh: 20 }]));
}

function freshNodes(cy: cytoscape.Core, placed: PositionMap) {
  return cy
    .nodes()
    .toArray()
    .filter(node => !placed.has(node.id()));
}

function clearOfAll(p: Point | undefined, positions: PositionMap) {
  return [...positions.values()].every(
    q =>
      p !== undefined &&
      (Math.abs(p.x - q.x) >= 40 + GAP || Math.abs(p.y - q.y) >= 40 + GAP),
  );
}

describe("roomPlacement", () => {
  test("orders a group around its anchor by type, then id, entering from the anchor", () => {
    const cy = graph(
      [
        { id: "anchor", type: "Hub" },
        { id: "b2", type: "B" },
        { id: "a1", type: "A" },
        { id: "b1", type: "B" },
        { id: "a2", type: "A" },
      ],
      [
        ["anchor", "b2"],
        ["anchor", "a1"],
        ["anchor", "b1"],
        ["anchor", "a2"],
      ],
    );
    const placed: PositionMap = new Map([["anchor", { x: 0, y: 0 }]]);

    const { seeds, entry } = roomPlacement(
      cy,
      freshNodes(cy, placed),
      placed,
      extentsFor(cy),
      EDGE_LENGTH,
    );

    const byAngle = [...seeds]
      .toSorted(
        (a, b) => Math.atan2(a[1].y, a[1].x) - Math.atan2(b[1].y, b[1].x),
      )
      .map(([id]) => id);
    expect(byAngle).toStrictEqual(["a1", "a2", "b1", "b2"]);
    expect(entry).toStrictEqual(
      new Map(["a1", "a2", "b1", "b2"].map(id => [id, { x: 0, y: 0 }])),
    );
  });

  test("puts a node linked to two placed nodes near their middle, clear of every box", () => {
    const cy = graph(
      [{ id: "left" }, { id: "right" }, { id: "between" }],
      [
        ["left", "between"],
        ["right", "between"],
      ],
    );
    const placed: PositionMap = new Map([
      ["left", { x: 0, y: 0 }],
      ["right", { x: 200, y: 0 }],
    ]);

    const { seeds } = roomPlacement(
      cy,
      freshNodes(cy, placed),
      placed,
      extentsFor(cy),
      EDGE_LENGTH,
    );

    const seed = seeds.get("between");
    const fromMiddle = seed ? Math.hypot(seed.x - 100, seed.y) : Infinity;
    expect(fromMiddle).toBeLessThanOrEqual(EDGE_LENGTH * 1.5);
    expect(clearOfAll(seed, placed)).toBe(true);
  });

  test("puts a node with no placed neighbor right of the drawing", () => {
    const cy = graph([{ id: "left" }, { id: "right" }, { id: "alone" }], []);
    const placed: PositionMap = new Map([
      ["left", { x: 0, y: 0 }],
      ["right", { x: 200, y: 0 }],
    ]);

    const { seeds } = roomPlacement(
      cy,
      freshNodes(cy, placed),
      placed,
      extentsFor(cy),
      EDGE_LENGTH,
    );

    expect(seeds.get("alone")?.x).toBeGreaterThan(200);
  });
});

describe("rankPlacement", () => {
  test("puts a new successor one rank down, entering from its predecessor", () => {
    const cy = graph([{ id: "pred" }, { id: "succ" }], [["pred", "succ"]]);
    const placed: PositionMap = new Map([["pred", { x: 0, y: 0 }]]);

    const { seeds, entry } = rankPlacement(
      freshNodes(cy, placed),
      placed,
      extentsFor(cy),
      { axis: "y", sign: 1 },
      EDGE_LENGTH,
    );

    expect(seeds).toStrictEqual(new Map([["succ", { x: 0, y: EDGE_LENGTH }]]));
    expect(entry).toStrictEqual(new Map([["succ", { x: 0, y: 0 }]]));
  });
});
