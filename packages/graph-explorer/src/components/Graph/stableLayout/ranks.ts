// Rank-keeping placement for the hierarchical layouts (Dagre, Subway, Klay): old nodes keep their rank and their
// order within it. "Flow" is the rank axis, "cross" the axis along a rank.

import type { LayoutName } from "@/core/graphLayout";

import type { Extent, ExtentMap, Point, PositionMap } from "./geometry";

import { median } from "./geometry";

export type Flow = { axis: "x" | "y"; sign: 1 | -1 };

const ROW_TOLERANCE = 10;
const SINGLE_ROW_LIMIT = 12;
const DEFAULT_EXTENT: Extent = { hw: 20, hh: 20 };

/** The rank axis and direction of a hierarchical layout, or undefined for a layout without ranks. */
export function flowOf(layout: LayoutName): Flow | undefined {
  switch (layout) {
    case "DAGRE_TB":
    case "SUBWAY_TB":
    case "KLAY_TB":
      return { axis: "y", sign: 1 };
    case "DAGRE_BT":
    case "SUBWAY_BT":
      return { axis: "y", sign: -1 };
    case "DAGRE_LR":
    case "SUBWAY_LR":
    case "KLAY_LR":
      return { axis: "x", sign: 1 };
    case "DAGRE_RL":
    case "SUBWAY_RL":
      return { axis: "x", sign: -1 };
    case "CONCENTRIC":
    case "F_COSE":
    case "D3":
      return undefined;
  }
}

function toFlow(p: Point, flow: Flow) {
  return flow.axis === "y"
    ? { f: flow.sign * p.y, c: p.x }
    : { f: flow.sign * p.x, c: p.y };
}

function fromFlow(f: number, c: number, flow: Flow): Point {
  return flow.axis === "y"
    ? { x: c, y: flow.sign * f }
    : { x: flow.sign * f, y: c };
}

/** Half-sizes along flow and cross. */
function flowExtent(e: Extent | undefined, flow: Flow) {
  const extent = e ?? DEFAULT_EXTENT;
  return flow.axis === "y"
    ? { f: extent.hh, c: extent.hw }
    : { f: extent.hw, c: extent.hh };
}

type Row = { f: number; ids: string[] };

function rowsOf(positions: PositionMap, flow: Flow) {
  const sorted = [...positions]
    .map(([id, p]) => ({ id, f: toFlow(p, flow).f }))
    .sort((a, b) => a.f - b.f);
  const rows: Row[] = [];
  for (const { id, f } of sorted) {
    const last = rows.at(-1);
    if (last && f - last.f <= ROW_TOLERANCE) {
      last.ids.push(id);
    } else {
      rows.push({ f, ids: [id] });
    }
  }
  return rows;
}

function rankStepOf(rows: Row[], fallback: number) {
  const steps: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    steps.push(rows[i].f - rows[i - 1].f);
  }
  return median(steps) || fallback;
}

/** A node new to the canvas, with the ids of the nodes its edges come from and go to. */
export type RankedNewNode = {
  id: string;
  type: string;
  preds: string[];
  succs: string[];
};

export type InsertInput = {
  fresh: RankedNewNode[];
  /** Old nodes; corridors move them in place. */
  positions: PositionMap;
  extents: ExtentMap;
  flow: Flow;
  edgeLength: number;
  gap: number;
};

type BlockItem = { id: string; type: string; f: number; c: number };

/**
 * Puts each new node one rank past its placed predecessors (or before its successors), as near the middle of its
 * placed neighbors as there is room. A rank with no room opens a corridor: nodes on either side of it slide apart,
 * fully in the ranks the new nodes need and less in each rank beyond. Many new nodes in one rank wrap into a block.
 * Moves old nodes in `positions` and returns the new nodes' positions.
 */
export function insertIntoRanks({
  fresh,
  positions,
  extents,
  flow,
  edgeLength,
  gap,
}: InsertInput) {
  const rows = rowsOf(positions, flow);
  const rankStep = rankStepOf(rows, edgeLength);
  const seeds: PositionMap = new Map();

  function placedAt(id: string) {
    return seeds.get(id) ?? positions.get(id);
  }

  /** Every placed node, old and new. Old and new ids never overlap. */
  function allPlaced() {
    return [...positions, ...seeds];
  }

  let pending = fresh;
  while (pending.length) {
    const wave: BlockItem[] = [];
    const next: RankedNewNode[] = [];
    for (const node of pending) {
      const preds = node.preds.flatMap(id => placedFlow(id));
      const succs = node.succs.flatMap(id => placedFlow(id));
      if (!preds.length && !succs.length) {
        next.push(node);
        continue;
      }
      const neighbors = [...preds, ...succs];
      const c = neighbors.reduce((sum, p) => sum + p.c, 0) / neighbors.length;
      const f = preds.length
        ? nextRow(Math.max(...preds.map(p => p.f)), 1)
        : nextRow(Math.min(...succs.map(p => p.f)), -1);
      wave.push({ id: node.id, type: node.type, f, c });
    }
    if (!wave.length) {
      break;
    }

    const byRow = new Map<number, BlockItem[]>();
    for (const item of wave) {
      const key = Math.round(item.f);
      const row = byRow.get(key);
      if (row) {
        row.push(item);
      } else {
        byRow.set(key, [item]);
      }
    }
    for (const items of byRow.values()) {
      items.sort((a, b) => a.type.localeCompare(b.type) || a.c - b.c);
      placeBlock(items);
    }
    pending = next;
  }

  function placedFlow(id: string) {
    const p = placedAt(id);
    return p ? [toFlow(p, flow)] : [];
  }

  function nextRow(from: number, direction: 1 | -1) {
    const candidate = rows
      .map(row => row.f)
      .filter(f =>
        direction === 1
          ? f > from + ROW_TOLERANCE && f - from <= rankStep * 1.5
          : f < from - ROW_TOLERANCE && from - f <= rankStep * 1.5,
      )
      .sort((a, b) => direction * (a - b))[0];
    return candidate ?? from + direction * rankStep;
  }

  function placeBlock(items: BlockItem[]) {
    const perRow =
      items.length <= SINGLE_ROW_LIMIT
        ? items.length
        : Math.ceil(Math.sqrt(items.length * 3));
    const subRows: BlockItem[][] = [];
    for (let i = 0; i < items.length; i += perRow) {
      subRows.push(items.slice(i, i + perRow));
    }
    const sizes = items.map(item => flowExtent(extents.get(item.id), flow));
    const crossStep = Math.max(...sizes.map(s => s.c * 2)) + gap * 2;
    const flowStep = Math.max(...sizes.map(s => s.f * 2)) + gap * 2;
    const width = perRow * crossStep;
    const f0 = items[0].f;
    const spanLo = f0 - flowStep / 2;
    const spanHi = f0 + (subRows.length - 1) * flowStep + flowStep / 2;
    const center = items.reduce((sum, item) => sum + item.c, 0) / items.length;

    const inSpan = allPlaced().filter(([id, p]) => {
      const q = toFlow(p, flow);
      const e = flowExtent(extents.get(id), flow);
      return q.f + e.f > spanLo && q.f - e.f < spanHi;
    });
    const c = slideOrOpen(inSpan, center, width);

    subRows.forEach((row, r) => {
      const rowWidth = row.length * crossStep;
      row.forEach((item, i) => {
        seeds.set(
          item.id,
          fromFlow(
            f0 + r * flowStep,
            c - rowWidth / 2 + crossStep * (i + 0.5),
            flow,
          ),
        );
      });
    });

    function slideOrOpen(blockers: [string, Point][], want: number, w: number) {
      const spans = blockers
        .map(([id, p]) => {
          const q = toFlow(p, flow);
          const e = flowExtent(extents.get(id), flow);
          return { lo: q.c - e.c - gap, hi: q.c + e.c + gap, c: q.c };
        })
        .sort((a, b) => a.lo - b.lo);

      // The nearest free interval wide enough, if it is close.
      let best: number | undefined;
      let edge = -Infinity;
      const intervals: [number, number][] = [];
      for (const span of spans) {
        if (span.lo > edge) {
          intervals.push([edge, span.lo]);
        }
        edge = Math.max(edge, span.hi);
      }
      intervals.push([edge, Infinity]);
      for (const [lo, hi] of intervals) {
        if (hi - lo < w) {
          continue;
        }
        const at = Math.min(Math.max(want, lo + w / 2), hi - w / 2);
        if (best === undefined || Math.abs(at - want) < Math.abs(best - want)) {
          best = at;
        }
      }
      const maxSlide = Math.max(edgeLength * 2, w / 2);
      if (best !== undefined && Math.abs(best - want) <= maxSlide) {
        return best;
      }

      // Open a corridor at `want`.
      const lo = want - w / 2;
      const hi = want + w / 2;
      let right = 0;
      let left = 0;
      for (const span of spans) {
        if (span.c >= want) {
          right = Math.max(right, hi - span.lo);
        } else {
          left = Math.max(left, span.hi - lo);
        }
      }
      for (const [id, p] of allPlaced()) {
        const q = toFlow(p, flow);
        const outside =
          q.f < spanLo ? spanLo - q.f : q.f > spanHi ? q.f - spanHi : 0;
        const weight = 0.5 ** Math.ceil(outside / rankStep);
        const shift = (q.c >= want ? right : -left) * weight;
        if (Math.abs(shift) > 0.5) {
          const target = fromFlow(q.f, q.c + shift, flow);
          if (seeds.has(id)) {
            seeds.set(id, target);
          } else {
            positions.set(id, target);
          }
        }
      }
      return want;
    }
  }

  return seeds;
}
