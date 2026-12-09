import { describe, expect, test } from "vite-plus/test";

import { type LayoutName, layoutNames } from "@/core/graphLayout";

import type { ExtentMap, Point, PositionMap } from "./geometry";

import {
  type Flow,
  flowOf,
  insertIntoRanks,
  type RankedNewNode,
} from "./ranks";

const EDGE_LENGTH = 100;
const GAP = 12;
const TOP_TO_BOTTOM: Flow = { axis: "y", sign: 1 };

function extentsFor(ids: Iterable<string>): ExtentMap {
  return new Map([...ids].map(id => [id, { hw: 20, hh: 20 }]));
}

function successorsOf(pred: string, count: number): RankedNewNode[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `new-${i}`,
    type: "Person",
    preds: [pred],
    succs: [],
  }));
}

function insert(positions: PositionMap, fresh: RankedNewNode[], flow: Flow) {
  return insertIntoRanks({
    fresh,
    positions,
    extents: extentsFor([...positions.keys(), ...fresh.map(node => node.id)]),
    flow,
    edgeLength: EDGE_LENGTH,
    gap: GAP,
  });
}

/** Whether the 40 by 40 box at `p` clears every box in `positions` by the gap. */
function clearOfAll(p: Point | undefined, positions: PositionMap) {
  return [...positions.values()].every(
    q =>
      p !== undefined &&
      (Math.abs(p.x - q.x) >= 40 + GAP || Math.abs(p.y - q.y) >= 40 + GAP),
  );
}

/** The ids at flow coordinate `y`, ordered along the rank. */
function rankOrder(positions: PositionMap, y: number) {
  return [...positions]
    .filter(([, p]) => p.y === y)
    .toSorted((a, b) => a[1].x - b[1].x)
    .map(([id]) => id);
}

describe("flowOf", () => {
  const expected: Record<LayoutName, Flow | undefined> = {
    CONCENTRIC: undefined,
    D3: undefined,
    F_COSE: undefined,
    DAGRE_TB: { axis: "y", sign: 1 },
    SUBWAY_TB: { axis: "y", sign: 1 },
    KLAY_TB: { axis: "y", sign: 1 },
    DAGRE_BT: { axis: "y", sign: -1 },
    SUBWAY_BT: { axis: "y", sign: -1 },
    DAGRE_LR: { axis: "x", sign: 1 },
    SUBWAY_LR: { axis: "x", sign: 1 },
    KLAY_LR: { axis: "x", sign: 1 },
    DAGRE_RL: { axis: "x", sign: -1 },
    SUBWAY_RL: { axis: "x", sign: -1 },
  };

  test.each(layoutNames)("gives the rank axis of %s", layout => {
    expect(flowOf(layout)).toStrictEqual(expected[layout]);
  });
});

describe("insertIntoRanks", () => {
  test("puts a new successor one rank down near its predecessor, and old nodes keep rank and order", () => {
    const positions: PositionMap = new Map([
      ["root", { x: 0, y: 0 }],
      ["left", { x: -100, y: 100 }],
      ["right", { x: 100, y: 100 }],
      ["left-child", { x: -100, y: 200 }],
      ["right-child", { x: 100, y: 200 }],
    ]);
    const ranksBefore = [0, 100, 200].map(y => rankOrder(positions, y));

    const seeds = insert(positions, successorsOf("right", 1), TOP_TO_BOTTOM);

    const seed = seeds.get("new-0");
    expect(seed?.y).toBe(200);
    expect(Math.abs((seed?.x ?? Infinity) - 100)).toBeLessThanOrEqual(
      EDGE_LENGTH,
    );
    expect([0, 100, 200].map(y => rankOrder(positions, y))).toStrictEqual(
      ranksBefore,
    );
  });

  test("opens a corridor in a full rank, half as wide in the ranks beyond", () => {
    const positions: PositionMap = new Map([
      ["pred", { x: 10, y: 0 }],
      ["far-left", { x: -200, y: 200 }],
    ]);
    // A rank of touching boxes, too long to slide around.
    for (let x = -320; x <= 320; x += 64) {
      positions.set(`rank-${x}`, { x, y: 100 });
    }

    const seeds = insert(positions, successorsOf("pred", 1), TOP_TO_BOTTOM);

    expect(positions.get("rank-0")).toStrictEqual({ x: -54, y: 100 });
    expect(positions.get("rank--64")).toStrictEqual({ x: -118, y: 100 });
    expect(positions.get("rank-64")).toStrictEqual({ x: 74, y: 100 });
    expect(positions.get("far-left")).toStrictEqual({ x: -227, y: 200 });
    expect(seeds.get("new-0")).toStrictEqual({ x: 10, y: 100 });
    expect(clearOfAll(seeds.get("new-0"), positions)).toBe(true);
  });

  test("wraps more than 12 new nodes in one rank into a block", () => {
    function rowsFor(count: number) {
      const positions: PositionMap = new Map([["pred", { x: 0, y: 0 }]]);
      const seeds = insert(
        positions,
        successorsOf("pred", count),
        TOP_TO_BOTTOM,
      );
      return new Set([...seeds.values()].map(p => p.y)).size;
    }

    expect(rowsFor(12)).toBe(1);
    expect(rowsFor(13)).toBeGreaterThan(1);
  });

  test("places along x in a left-to-right flow", () => {
    const positions: PositionMap = new Map([
      ["pred", { x: 0, y: 0 }],
      ["other", { x: 100, y: 200 }],
    ]);

    const seeds = insert(positions, successorsOf("pred", 1), {
      axis: "x",
      sign: 1,
    });

    expect(seeds).toStrictEqual(new Map([["new-0", { x: 100, y: 0 }]]));
  });
});
