import type cytoscape from "cytoscape";

import type { CytoscapeType } from "../Graph.model";
import type { Flow } from "./ranks";

import {
  boxOf,
  BoxGrid,
  centroid,
  type ExtentMap,
  median,
  type Point,
  type PositionMap,
  sunflowerSlot,
} from "./geometry";
import { makeRoom } from "./makeRoom";
import { insertIntoRanks } from "./ranks";

/** Space kept between node boxes when seeding and separating. */
export const GAP = 12;
const SUNFLOWER_TRIES = 500;

/** Lays out a group of new nodes on its own and returns where each lands. */
export type GroupLayout = (nodes: cytoscape.NodeCollection) => PositionMap;

export type Placement = {
  /** Old nodes, some moved to make room. */
  positions: PositionMap;
  /** New nodes. */
  seeds: PositionMap;
  /** Where each new node glides out from. */
  entry: PositionMap;
};

function sunflowerSpacing(extents: ExtentMap, medianEdge: number) {
  const sizes = [...extents.values()].map(e => 2 * Math.max(e.hw, e.hh));
  return Math.max(medianEdge * 0.7, (median(sizes) || 30) + GAP);
}

function nodeType(node: cytoscape.NodeSingular) {
  return String(node.data("type") ?? "");
}

/**
 * Make room: each new node with one placed neighbor fans out from it (biggest fans first); the rest go beside their
 * placed neighbors on a sunflower.
 */
export function roomPlacement(
  cy: CytoscapeType,
  fresh: cytoscape.NodeSingular[],
  placed: PositionMap,
  extents: ExtentMap,
  medianEdge: number,
  layOutGroup: GroupLayout,
): Placement {
  const positions: PositionMap = new Map(placed);
  const groups = new Map<string, cytoscape.NodeSingular[]>();
  const rest: cytoscape.NodeSingular[] = [];
  for (const node of fresh) {
    const linked = node
      .neighborhood("node")
      .filter(neighbor => placed.has(neighbor.id()));
    if (linked.length === 1) {
      const id = linked[0].id();
      const group = groups.get(id);
      if (group) {
        group.push(node);
      } else {
        groups.set(id, [node]);
      }
    } else {
      rest.push(node);
    }
  }

  const entry: PositionMap = new Map();
  const ordered = [...groups].sort((a, b) => b[1].length - a[1].length);
  for (const [anchorId, members] of ordered) {
    const anchor = placed.get(anchorId);
    if (!anchor) {
      continue;
    }
    members.sort(
      (a, b) =>
        nodeType(a).localeCompare(nodeType(b)) || a.id().localeCompare(b.id()),
    );
    const anchorNeighbors = cy
      .getElementById(anchorId)
      .neighborhood("node")
      .map(neighbor => neighbor.id())
      .filter(id => positions.has(id));
    makeRoom({
      anchorId,
      group: members.map(node => node.id()),
      positions,
      extents,
      anchorNeighbors,
      edgeLength: medianEdge,
      gap: GAP,
    });
    for (const node of members) {
      entry.set(node.id(), anchor);
    }
  }

  const seeds: PositionMap = new Map();
  for (const node of fresh) {
    const p = positions.get(node.id());
    if (p) {
      seeds.set(node.id(), p);
      positions.delete(node.id());
    }
  }
  const others = seedNewNodes(
    rest,
    new Map([...positions, ...seeds]),
    sunflowerSpacing(extents, medianEdge),
    extents,
    layOutGroup,
  );
  for (const [id, p] of others.seeds) {
    seeds.set(id, p);
  }
  for (const [id, p] of others.entry) {
    entry.set(id, p);
  }
  return { positions, seeds, entry };
}

/** Hierarchical layouts: new nodes go into the rank past their placed neighbors; old nodes keep rank and order. */
export function rankPlacement(
  fresh: cytoscape.NodeSingular[],
  placed: PositionMap,
  extents: ExtentMap,
  flow: Flow,
  medianEdge: number,
  layOutGroup: GroupLayout,
): Placement {
  const positions: PositionMap = new Map(placed);
  const ids = (collection: cytoscape.NodeCollection) =>
    collection.map(node => node.id());
  const seeds = insertIntoRanks({
    fresh: fresh.map(node => ({
      id: node.id(),
      type: nodeType(node),
      preds: ids(node.incomers("node")),
      succs: ids(node.outgoers("node")),
    })),
    positions,
    extents,
    flow,
    edgeLength: medianEdge,
    gap: GAP,
  });
  const entry: PositionMap = new Map();
  const leftover: cytoscape.NodeSingular[] = [];
  for (const node of fresh) {
    const seed = seeds.get(node.id());
    if (!seed) {
      leftover.push(node);
      continue;
    }
    const from = node
      .neighborhood("node")
      .map(neighbor => placed.get(neighbor.id()))
      .find(p => p !== undefined);
    entry.set(node.id(), from ?? seed);
  }
  if (leftover.length) {
    placeBeside(
      leftover,
      new Map([...positions, ...seeds]),
      seeds,
      entry,
      medianEdge,
      layOutGroup,
    );
  }
  return { positions, seeds, entry };
}

/**
 * Places each new node on a sunflower around the centroid of its placed neighbors, in waves so a new node beside
 * only new nodes follows them. Returns the seeds and the point each new node glides out from.
 */
function seedNewNodes(
  fresh: cytoscape.NodeSingular[],
  placed: PositionMap,
  spacing: number,
  extents: ExtentMap,
  layOutGroup: GroupLayout,
) {
  const occupied = new BoxGrid(extents, GAP);
  for (const [id, p] of placed) {
    occupied.add(id, p);
  }
  const seeds: PositionMap = new Map();
  const entry: PositionMap = new Map();
  let pending = fresh;
  while (pending.length) {
    const next: cytoscape.NodeSingular[] = [];
    const wave: { node: cytoscape.NodeSingular; center: Point }[] = [];
    for (const node of pending) {
      const center = centroid(
        node
          .neighborhood("node")
          .map(
            neighbor => placed.get(neighbor.id()) ?? seeds.get(neighbor.id()),
          )
          .filter(p => p !== undefined),
      );
      if (center) {
        wave.push({ node, center });
      } else {
        next.push(node);
      }
    }
    if (!wave.length) {
      placeBeside(next, placed, seeds, entry, spacing, layOutGroup);
      break;
    }
    for (const { node, center } of wave) {
      // Skip slots that already hold a node, so a seed never lands on top of one.
      const extent = extents.get(node.id());
      let slot = sunflowerSlot(center, 0, spacing);
      for (
        let index = 1;
        extent &&
        index < SUNFLOWER_TRIES &&
        occupied.overlapping(slot, extent).length;
        index++
      ) {
        slot = sunflowerSlot(center, index, spacing);
      }
      seeds.set(node.id(), slot);
      occupied.add(node.id(), slot);
      entry.set(node.id(), center);
    }
    pending = next;
  }
  return { seeds, entry };
}

/**
 * Places new nodes with no placed neighbor to the right of the drawing: each linked group laid out on its own, then the
 * rest in a grid.
 */
function placeBeside(
  nodes: cytoscape.NodeSingular[],
  placed: PositionMap,
  seeds: PositionMap,
  entry: PositionMap,
  spacing: number,
  layOutGroup: GroupLayout,
) {
  const all = [...placed.values(), ...seeds.values()];
  const box = all.length ? boxOf(all, 0) : { x1: 0, y1: 0, x2: 0, y2: 0 };
  let left = box.x2 + spacing * 2;
  const singles: cytoscape.NodeSingular[] = [];
  for (const group of linkedGroups(nodes)) {
    if (group.length < 2) {
      singles.push(...group);
      continue;
    }
    const collection = group[0].cy().collection();
    for (const member of group) {
      collection.merge(member);
    }
    const laidOut = layOutGroup(collection);
    const groupBox = boxOf(laidOut.values(), 0);
    for (const [id, p] of laidOut) {
      const moved = {
        x: p.x - groupBox.x1 + left,
        y: p.y - groupBox.y1 + box.y1,
      };
      seeds.set(id, moved);
      entry.set(id, moved);
    }
    left += groupBox.x2 - groupBox.x1 + spacing * 2;
  }
  const columns = Math.ceil(Math.sqrt(singles.length));
  singles.forEach((node, i) => {
    const p = {
      x: left + (i % columns) * spacing,
      y: box.y1 + Math.floor(i / columns) * spacing,
    };
    seeds.set(node.id(), p);
    entry.set(node.id(), p);
  });
}

/** Splits `nodes` into groups linked among themselves, in first-seen order. */
function linkedGroups(nodes: cytoscape.NodeSingular[]) {
  const pending = new Set(nodes.map(node => node.id()));
  const groups: cytoscape.NodeSingular[][] = [];
  for (const node of nodes) {
    if (!pending.delete(node.id())) {
      continue;
    }
    const group = [node];
    for (let i = 0; i < group.length; i++) {
      group[i].neighborhood("node").forEach(neighbor => {
        if (pending.delete(neighbor.id())) {
          group.push(neighbor);
        }
      });
    }
    groups.push(group);
  }
  return groups;
}
