import type { Extent, ExtentMap, Point, PositionMap } from "./geometry";

import { distance, median } from "./geometry";

const TAU = Math.PI * 2;
const MAX_RINGS = 3;
const DEFAULT_REACH = 20;

export type RoomInput = {
  anchorId: string;
  /** New nodes that hang off the anchor, in the order they should sit around it. */
  group: string[];
  /** Every node already on the canvas, old and earlier new ones. Old nodes in the way are moved in place. */
  positions: PositionMap;
  extents: ExtentMap;
  /** Old nodes the anchor connects to, so the fan avoids the directions its edges already take. */
  anchorNeighbors: string[];
  edgeLength: number;
  gap: number;
};

/**
 * Fans `group` out from the anchor into the widest empty sector around it, in up to three rings. Old nodes inside
 * the fan move straight away from the anchor, by an amount that fades with distance, so they keep their order and
 * far nodes stay put. Writes the new nodes, and the old nodes it moves, into `positions`.
 */
export function makeRoom({
  anchorId,
  group,
  positions,
  extents,
  anchorNeighbors,
  edgeLength,
  gap,
}: RoomInput) {
  const anchor = positions.get(anchorId);
  if (!anchor) {
    return;
  }
  const sizes = group.flatMap(id => {
    const extent = extents.get(id);
    return extent ? [extent.hw + extent.hh] : [];
  });
  const step = median(sizes) + gap * 2 || edgeLength * 0.5;
  const innerRadius = Math.max(
    edgeLength * 0.8,
    reach(extents.get(anchorId)) + step,
  );

  const { direction, width } = openSector(
    anchorId,
    anchor,
    positions,
    anchorNeighbors,
    innerRadius * 3,
  );

  let sweep = Math.min(TAU, Math.max(width * 0.8, Math.PI / 3));
  let rings = ringCounts(group.length, sweep, innerRadius, step);
  while (rings.length > MAX_RINGS && sweep < TAU) {
    sweep = Math.min(TAU, sweep * 1.25);
    rings = ringCounts(group.length, sweep, innerRadius, step);
  }

  const full = sweep >= TAU - 1e-6;
  let next = 0;
  rings.forEach((count, ring) => {
    const radius = innerRadius + ring * step;
    const ringSweep = full ? TAU : Math.min(sweep, (count * step) / radius);
    for (let t = 0; t < count; t++) {
      const angle = full
        ? direction + (TAU * (t + (ring % 2) * 0.5)) / count
        : direction - ringSweep / 2 + (ringSweep * (t + 0.5)) / count;
      positions.set(group[next++], {
        x: anchor.x + radius * Math.cos(angle),
        y: anchor.y + radius * Math.sin(angle),
      });
    }
  });
  const outerRadius = innerRadius + (rings.length - 1) * step + step / 2 + gap;

  pushOutward({
    anchorId,
    anchor,
    group: new Set(group),
    positions,
    extents,
    direction,
    sweep,
    outerRadius,
  });
}

/** How many nodes go on each ring, inner first. */
function ringCounts(total: number, sweep: number, inner: number, step: number) {
  const counts: number[] = [];
  let left = total;
  for (let ring = 0; left > 0; ring++) {
    const radius = inner + ring * step;
    const capacity =
      sweep >= TAU - 1e-6
        ? Math.max(1, Math.floor((TAU * radius) / step))
        : Math.max(1, Math.floor((sweep * radius) / step) + 1);
    const count = Math.min(left, capacity);
    counts.push(count);
    left -= count;
  }
  return counts;
}

/** The middle and width of the widest angular gap between nodes near the anchor and its edges. */
function openSector(
  anchorId: string,
  anchor: Point,
  positions: PositionMap,
  anchorNeighbors: string[],
  radius: number,
) {
  const angles: number[] = [];
  const neighborSet = new Set(anchorNeighbors);
  let sumX = 0;
  let sumY = 0;
  for (const [id, p] of positions) {
    if (id === anchorId) {
      continue;
    }
    sumX += p.x;
    sumY += p.y;
    if (neighborSet.has(id) || distance(p, anchor) <= radius) {
      angles.push(Math.atan2(p.y - anchor.y, p.x - anchor.x));
    }
  }
  if (angles.length === 0) {
    // Nothing nearby: open away from the rest of the drawing.
    const n = positions.size - 1;
    const direction = n
      ? Math.atan2(anchor.y - sumY / n, anchor.x - sumX / n)
      : 0;
    return { direction, width: TAU };
  }
  angles.sort((a, b) => a - b);
  let width = angles[0] + TAU - angles[angles.length - 1];
  let direction = angles[angles.length - 1] + width / 2;
  for (let i = 1; i < angles.length; i++) {
    const gap = angles[i] - angles[i - 1];
    if (gap > width) {
      width = gap;
      direction = angles[i - 1] + gap / 2;
    }
  }
  return { direction, width };
}

function pushOutward({
  anchorId,
  anchor,
  group,
  positions,
  extents,
  direction,
  sweep,
  outerRadius,
}: {
  anchorId: string;
  anchor: Point;
  group: Set<string>;
  positions: PositionMap;
  extents: ExtentMap;
  direction: number;
  sweep: number;
  outerRadius: number;
}) {
  const full = sweep >= TAU - 1e-6;
  const half = sweep / 2 + 0.35;
  const taper = Math.PI / 4;
  // Push falls off as exp(-(r/scale)^2). With the push capped below 1.1 * scale, no node passes another radially.
  const scale = outerRadius * 1.5;
  function falloff(r: number) {
    return Math.exp(-((r / scale) ** 2));
  }
  function angularWeight(angle: number) {
    if (full) {
      return 1;
    }
    const off = Math.abs(
      ((((angle - direction) % TAU) + TAU + Math.PI) % TAU) - Math.PI,
    );
    if (off <= half) {
      return 1;
    }
    if (off >= half + taper) {
      return 0;
    }
    return 0.5 * (1 + Math.cos((Math.PI * (off - half)) / taper));
  }

  let push = 0;
  for (const [id, p] of positions) {
    if (id === anchorId || group.has(id)) {
      continue;
    }
    const r = distance(p, anchor);
    const angle = Math.atan2(p.y - anchor.y, p.x - anchor.x);
    const needed = outerRadius + reach(extents.get(id)) - r;
    if (needed > 0 && angularWeight(angle) === 1) {
      push = Math.max(push, needed / falloff(r));
    }
  }
  push = Math.min(push, scale * 1.1);
  if (push === 0) {
    return;
  }

  for (const [id, p] of positions) {
    if (id === anchorId || group.has(id)) {
      continue;
    }
    const r = distance(p, anchor);
    if (r < 1e-6) {
      continue;
    }
    const angle = Math.atan2(p.y - anchor.y, p.x - anchor.x);
    const delta = push * falloff(r) * angularWeight(angle);
    if (delta > 0.5) {
      positions.set(id, {
        x: p.x + (delta * (p.x - anchor.x)) / r,
        y: p.y + (delta * (p.y - anchor.y)) / r,
      });
    }
  }
}

function reach(extent: Extent | undefined) {
  return extent ? Math.max(extent.hw, extent.hh) : DEFAULT_REACH;
}
