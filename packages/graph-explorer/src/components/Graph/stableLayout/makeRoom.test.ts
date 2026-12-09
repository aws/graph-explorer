import { describe, expect, test } from "vite-plus/test";

import type { ExtentMap, Point, PositionMap } from "./geometry";

import { makeRoom } from "./makeRoom";

const EDGE_LENGTH = 100;
const GAP = 12;
/** The anchor's half size (20) plus one ring step: a 40 by 40 node's half sizes (40) plus two gaps. */
const INNER_RADIUS = 84;

/** An anchor at the origin whose old neighbors sit to its left. */
function drawing(extra: [string, Point][] = []) {
  const positions: PositionMap = new Map([
    ["anchor", { x: 0, y: 0 }],
    ["up-left", { x: -20, y: 100 }],
    ["left", { x: -100, y: 0 }],
    ["down-left", { x: -20, y: -100 }],
    ...extra,
  ]);
  return positions;
}

function groupOf(size: number) {
  return Array.from({ length: size }, (_, i) => `new-${i}`);
}

function extentsFor(ids: Iterable<string>): ExtentMap {
  return new Map([...ids].map(id => [id, { hw: 20, hh: 20 }]));
}

function run(positions: PositionMap, group: string[]) {
  return makeRoom({
    anchorId: "anchor",
    group,
    positions,
    extents: extentsFor([...positions.keys(), ...group]),
    anchorNeighbors: ["up-left", "left", "down-left"],
    edgeLength: EDGE_LENGTH,
    gap: GAP,
  });
}

function placedPoints(positions: PositionMap, group: string[]) {
  return group.map(id => positions.get(id) ?? { x: NaN, y: NaN });
}

function distinctRadii(points: Point[]) {
  return new Set(points.map(p => Math.hypot(p.x, p.y).toFixed(6))).size;
}

function polar(p: Point | undefined) {
  return p
    ? { angle: Math.atan2(p.y, p.x), radius: Math.hypot(p.x, p.y) }
    : { angle: NaN, radius: NaN };
}

describe("makeRoom", () => {
  test("fans a group into the open side of the anchor, in up to three rings", () => {
    const positions = drawing();
    const group = groupOf(6);

    run(positions, group);

    const points = placedPoints(positions, group);
    expect(points.every(p => p.x > 0)).toBe(true);
    expect(points.every(p => Math.hypot(p.x, p.y) >= INNER_RADIUS - 1e-9)).toBe(
      true,
    );
    expect(distinctRadii(points)).toBeLessThanOrEqual(3);
  });

  test("keeps a large group to three rings", () => {
    const positions = drawing();
    const group = groupOf(40);

    run(positions, group);

    expect(distinctRadii(placedPoints(positions, group))).toBeLessThanOrEqual(
      3,
    );
  });

  test("moves an old node inside the fan straight away from the anchor", () => {
    const positions = drawing([["inside", { x: 120, y: 0 }]]);
    const before = polar(positions.get("inside"));

    run(positions, groupOf(6));

    const after = polar(positions.get("inside"));
    expect(after.angle).toBeCloseTo(before.angle, 9);
    expect(after.radius).toBeGreaterThan(before.radius);
  });

  test("keeps the order of old nodes on the same ray", () => {
    const positions = drawing([
      ["near", { x: 100, y: 0 }],
      ["further", { x: 160, y: 0 }],
    ]);

    run(positions, groupOf(6));

    expect(polar(positions.get("near")).radius).toBeLessThan(
      polar(positions.get("further")).radius,
    );
  });

  test("leaves an old node far beyond the fan where it is", () => {
    const far = { x: 20 * EDGE_LENGTH, y: 0 };
    const positions = drawing([
      ["inside", { x: 120, y: 0 }],
      ["far", far],
    ]);

    run(positions, groupOf(6));

    expect(positions.get("far")).toStrictEqual(far);
  });
});
