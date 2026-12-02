import { describe, expect, test } from "vite-plus/test";

import {
  alignRigid,
  alignTranslate,
  type Extent,
  type ExtentMap,
  type Point,
  type PositionMap,
  separate,
} from "./geometry";

const BOX: Extent = { hw: 10, hh: 10 };

function extentsFor(ids: string[]): ExtentMap {
  return new Map(ids.map(id => [id, BOX]));
}

/** Pairs of ids whose boxes, grown by `margin`, still overlap. */
function overlappingPairs(
  positions: PositionMap,
  extents: ExtentMap,
  margin: number,
) {
  const ids = [...positions.keys()];
  const pairs: [string, string][] = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = positions.get(ids[i]);
      const b = positions.get(ids[j]);
      const ea = extents.get(ids[i]);
      const eb = extents.get(ids[j]);
      if (!a || !b || !ea || !eb) {
        continue;
      }
      const ox = ea.hw + eb.hw + margin - Math.abs(a.x - b.x);
      const oy = ea.hh + eb.hh + margin - Math.abs(a.y - b.y);
      if (ox > 1e-6 && oy > 1e-6) {
        pairs.push([ids[i], ids[j]]);
      }
    }
  }
  return pairs;
}

describe("separate", () => {
  test("clears every box by the margin and leaves fixed boxes where they are", () => {
    const positions: PositionMap = new Map([
      ["fixed", { x: 0, y: 0 }],
      ["a", { x: 5, y: 3 }],
      ["b", { x: 12, y: -4 }],
    ]);
    const extents = extentsFor(["fixed", "a", "b"]);

    separate(positions, extents, new Set(["a", "b"]), 12);

    expect(overlappingPairs(positions, extents, 12)).toStrictEqual([]);
    expect(positions.get("fixed")).toStrictEqual({ x: 0, y: 0 });
  });

  test("sends two movable boxes on the same point opposite ways", () => {
    const positions: PositionMap = new Map([
      ["a", { x: 50, y: 50 }],
      ["b", { x: 50, y: 50 }],
    ]);

    separate(positions, extentsFor(["a", "b"]), new Set(["a", "b"]), 12);

    const a = positions.get("a") ?? { x: 50, y: 50 };
    const b = positions.get("b") ?? { x: 50, y: 50 };
    const along = (a.x - 50) * (b.x - 50) + (a.y - 50) * (b.y - 50);
    expect(along).toBeLessThan(0);
  });

  test("clears movable boxes hemmed in by fixed boxes by moving the fixed ones", () => {
    const cage: PositionMap = new Map();
    // A tight cage of fixed boxes leaves room for one box in its middle.
    for (const x of [-32, 0, 32]) {
      for (const y of [-32, 0, 32]) {
        if (x !== 0 || y !== 0) {
          cage.set(`fixed-${x}-${y}`, { x, y });
        }
      }
    }
    const positions: PositionMap = new Map([
      ...cage,
      ["a", { x: 0, y: 0 }],
      ["b", { x: 0, y: 0 }],
    ]);
    const extents = extentsFor([...positions.keys()]);

    separate(positions, extents, new Set(["a", "b"]), 12);

    expect(overlappingPairs(positions, extents, 12)).toStrictEqual([]);
    const cageMoved = [...cage].some(
      ([id, p]) => positions.get(id)?.x !== p.x || positions.get(id)?.y !== p.y,
    );
    expect(cageMoved).toBe(true);
  });
});

describe("alignRigid", () => {
  test("maps a rotated, mirrored and shifted copy back onto the drawing", () => {
    const before: PositionMap = new Map([
      ["a", { x: 0, y: 0 }],
      ["b", { x: 120, y: 10 }],
      ["c", { x: 40, y: 90 }],
      ["d", { x: -70, y: 55 }],
    ]);
    const angle = 0.7;
    const after: PositionMap = new Map();
    for (const [id, p] of before) {
      const mirrored: Point = { x: p.x, y: -p.y };
      after.set(id, {
        x: mirrored.x * Math.cos(angle) - mirrored.y * Math.sin(angle) + 100,
        y: mirrored.x * Math.sin(angle) + mirrored.y * Math.cos(angle) - 50,
      });
    }

    alignRigid(after, before, [...before.keys()]);

    for (const [id, p] of before) {
      const q = after.get(id);
      expect(q?.x).toBeCloseTo(p.x, 6);
      expect(q?.y).toBeCloseTo(p.y, 6);
    }
  });
});

describe("alignTranslate", () => {
  test("moves the ids' centroid onto its old spot and shifts every entry by the same offset", () => {
    const before: PositionMap = new Map([
      ["a", { x: 0, y: 0 }],
      ["b", { x: 100, y: 40 }],
    ]);
    const after: PositionMap = new Map([
      ["a", { x: 210, y: 300 }],
      ["b", { x: 290, y: 320 }],
      ["new", { x: 250, y: 400 }],
    ]);

    alignTranslate(after, before, ["a", "b"]);

    expect(after).toStrictEqual(
      new Map([
        ["a", { x: 10, y: 10 }],
        ["b", { x: 90, y: 30 }],
        ["new", { x: 50, y: 110 }],
      ]),
    );
  });
});
