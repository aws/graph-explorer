export type Point = { x: number; y: number };
export type PositionMap = Map<string, Point>;
export type Box = { x1: number; y1: number; x2: number; y2: number };
/** Half the width and height of a node's box, label included. */
export type Extent = { hw: number; hh: number };
export type ExtentMap = Map<string, Extent>;

const GOLDEN_ANGLE = 2.39996;
const SEPARATE_PASSES = 100;
const SEPARATE_YIELD_AFTER = 20;

/** Slot `index` on a golden-angle sunflower around `center`. */
export function sunflowerSlot(
  center: Point,
  index: number,
  spacing: number,
): Point {
  const radius = spacing * Math.sqrt(index + 1);
  const angle = index * GOLDEN_ANGLE;
  return {
    x: center.x + radius * Math.cos(angle),
    y: center.y + radius * Math.sin(angle),
  };
}

export function centroid(points: Iterable<Point>): Point | undefined {
  let x = 0;
  let y = 0;
  let n = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
    n++;
  }
  return n ? { x: x / n, y: y / n } : undefined;
}

export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function median(values: number[]) {
  if (!values.length) {
    return 0;
  }
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function boxOf(points: Iterable<Point>, margin: number): Box {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const p of points) {
    x1 = Math.min(x1, p.x);
    y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x);
    y2 = Math.max(y2, p.y);
  }
  return { x1: x1 - margin, y1: y1 - margin, x2: x2 + margin, y2: y2 + margin };
}

/** Each id's position in `after` and in `before`, for the ids both have. */
function matchedPairs(after: PositionMap, before: PositionMap, ids: string[]) {
  return ids.flatMap(id => {
    const from = after.get(id);
    const to = before.get(id);
    return from && to ? [{ from, to }] : [];
  });
}

/** Moves every position in `after` by one offset so the `ids` centroid lands on its `before` centroid. */
export function alignTranslate(
  after: PositionMap,
  before: PositionMap,
  ids: string[],
) {
  const pairs = matchedPairs(after, before, ids);
  const from = centroid(pairs.map(pair => pair.from));
  const to = centroid(pairs.map(pair => pair.to));
  if (!from || !to) {
    return;
  }
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  for (const [id, p] of after) {
    after.set(id, { x: p.x + dx, y: p.y + dy });
  }
}

/**
 * Rotates, optionally mirrors, and moves `after` so the `ids` sit as near as they can to `before`
 * (2D orthogonal Procrustes, no scale).
 */
export function alignRigid(
  after: PositionMap,
  before: PositionMap,
  ids: string[],
) {
  const pairs = matchedPairs(after, before, ids);
  const from = centroid(pairs.map(pair => pair.from));
  const to = centroid(pairs.map(pair => pair.to));
  if (!from || !to) {
    return;
  }
  if (pairs.length < 2) {
    alignTranslate(after, before, ids);
    return;
  }

  const fit = (mirror: 1 | -1) => {
    let a = 0;
    let b = 0;
    for (const pair of pairs) {
      const px = pair.from.x - from.x;
      const py = (pair.from.y - from.y) * mirror;
      const qx = pair.to.x - to.x;
      const qy = pair.to.y - to.y;
      a += px * qx + py * qy;
      b += px * qy - py * qx;
    }
    return { angle: Math.atan2(b, a), score: Math.hypot(a, b), mirror };
  };

  const plain = fit(1);
  const mirrored = fit(-1);
  const best = mirrored.score > plain.score ? mirrored : plain;
  const cos = Math.cos(best.angle);
  const sin = Math.sin(best.angle);
  for (const [id, p] of after) {
    const px = p.x - from.x;
    const py = (p.y - from.y) * best.mirror;
    after.set(id, {
      x: to.x + px * cos - py * sin,
      y: to.y + px * sin + py * cos,
    });
  }
}

/** How far `a` must move to clear `b` (boxes plus `margin`), along the shorter axis; undefined when clear. */
function clearance(
  a: Point,
  ea: Extent,
  b: Point,
  eb: Extent,
  margin: number,
): Point | undefined {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const ox = ea.hw + eb.hw + margin - Math.abs(dx);
  const oy = ea.hh + eb.hh + margin - Math.abs(dy);
  if (ox <= 0 || oy <= 0) {
    return undefined;
  }
  if (ox < oy) {
    return { x: (dx < 0 ? -1 : 1) * ox, y: 0 };
  }
  return { x: 0, y: (dy < 0 ? -1 : 1) * oy };
}

type GridEntry = { id: string; p: Point; extent: Extent };

/** Boxes bucketed by a square cell at least as large as the largest box, for overlap lookups. */
export class BoxGrid {
  private cells = new Map<string, GridEntry[]>();
  private cell: number;
  private extents: ExtentMap;
  private margin: number;

  constructor(extents: ExtentMap, margin: number) {
    this.extents = extents;
    this.margin = margin;
    let largest = 1;
    for (const e of extents.values()) {
      largest = Math.max(largest, 2 * e.hw, 2 * e.hh);
    }
    this.cell = largest + margin;
  }

  private key(x: number, y: number) {
    return `${Math.floor(x / this.cell)}:${Math.floor(y / this.cell)}`;
  }

  /** Adds the box of `id` at `p`. An id with no extent has no box to overlap. */
  add(id: string, p: Point) {
    const extent = this.extents.get(id);
    if (!extent) {
      return;
    }
    const key = this.key(p.x, p.y);
    const entry = { id, p, extent };
    const bucket = this.cells.get(key);
    if (bucket) {
      bucket.push(entry);
    } else {
      this.cells.set(key, [entry]);
    }
  }

  /** The ids whose boxes overlap a box of `extent` at `p`, except `id`, with the push that clears each. */
  overlapping(p: Point, extent: Extent, id?: string) {
    const cx = Math.floor(p.x / this.cell);
    const cy = Math.floor(p.y / this.cell);
    const found: { id: string; push: Point }[] = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const other of this.cells.get(`${cx + dx}:${cy + dy}`) ?? []) {
          if (other.id === id) {
            continue;
          }
          const push = clearance(p, extent, other.p, other.extent, this.margin);
          if (push) {
            found.push({ id: other.id, push });
          }
        }
      }
    }
    return found;
  }
}

/**
 * Pushes the `movable` boxes in `positions` apart until none overlap. Other boxes stay fixed: a movable box that
 * overlaps a fixed one takes the whole push, two movable boxes split it. A crowd hemmed in by fixed boxes can't
 * settle that way, so after a number of passes a fixed box that still overlaps a movable one starts moving too.
 */
export function separate(
  positions: PositionMap,
  extents: ExtentMap,
  movable: Set<string>,
  margin: number,
) {
  const moving = new Set(movable);
  for (let pass = 0; pass < SEPARATE_PASSES; pass++) {
    const grid = new BoxGrid(extents, margin);
    for (const [id, p] of positions) {
      grid.add(id, p);
    }
    let moved = false;
    const yielding: string[] = [];
    for (const id of moving) {
      const p = positions.get(id);
      const extent = extents.get(id);
      if (!p || !extent) {
        continue;
      }
      let x = p.x;
      let y = p.y;
      for (const { id: other, push } of grid.overlapping(p, extent, id)) {
        const share = moving.has(other) ? 0.5 : 1;
        if (!moving.has(other) && pass >= SEPARATE_YIELD_AFTER) {
          yielding.push(other);
        }
        // Two boxes on the same point get the same push; send them opposite ways.
        const q = positions.get(other);
        const flip = q && q.x === p.x && q.y === p.y && id < other ? -1 : 1;
        x += push.x * share * flip;
        y += push.y * share * flip;
      }
      if (x !== p.x || y !== p.y) {
        positions.set(id, { x, y });
        moved = true;
      }
    }
    yielding.forEach(id => moving.add(id));
    if (!moved) {
      return;
    }
  }
}
