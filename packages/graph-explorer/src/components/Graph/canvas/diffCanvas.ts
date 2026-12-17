import type cytoscape from "cytoscape";

import type { GraphEdge, GraphNode } from "../Graph.model";

export type ElementData = Readonly<Record<string, unknown>>;

/** The elements and out-of-focus ids the canvas should show. */
export type CanvasElements = {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  outOfFocusNodesIds: ReadonlySet<string>;
  outOfFocusEdgesIds: ReadonlySet<string>;
};

/** Canvas elements indexed by id, so the next update can diff against them without rebuilding the index. */
export type CanvasSnapshot = {
  nodes: ReadonlyMap<string, GraphNode>;
  edges: ReadonlyMap<string, GraphEdge>;
  outOfFocusNodesIds: ReadonlySet<string>;
  outOfFocusEdgesIds: ReadonlySet<string>;
};

export const EMPTY_CANVAS_SNAPSHOT: CanvasSnapshot = {
  nodes: new Map(),
  edges: new Map(),
  outOfFocusNodesIds: new Set(),
  outOfFocusEdgesIds: new Set(),
};

/** Indexes canvas elements by id. A repeated id keeps its last element. */
export function snapshotCanvas(elements: CanvasElements): CanvasSnapshot {
  return {
    nodes: indexById(elements.nodes),
    edges: indexById(elements.edges),
    outOfFocusNodesIds: elements.outOfFocusNodesIds,
    outOfFocusEdgesIds: elements.outOfFocusEdgesIds,
  };
}

function indexById<T extends GraphNode | GraphEdge>(
  elements: readonly T[],
): Map<string, T> {
  const index = new Map<string, T>();
  for (const element of elements) {
    index.set(element.data.id, element);
  }
  return index;
}

export type DataPatch = { id: string; data: ElementData };

export type EdgeMove = { id: string; source: string; target: string };

export type FocusChange = { id: string; outOfFocus: boolean };

/** An element to add, whose id is always set. */
export type AddedElement = cytoscape.ElementDefinition & {
  data: { id: string };
};

export type ElementsDiff = {
  added: AddedElement[];
  removed: string[];
  changed: DataPatch[];
};

export type CanvasDiff = {
  nodes: ElementsDiff;
  edges: ElementsDiff & { moved: EdgeMove[] };
  focusChanges: FocusChange[];
  structureChanged: boolean;
};

/** Compares two canvas snapshots and returns only the writes that bring Cytoscape from the first to the second. */
export function diffCanvas(
  previous: CanvasSnapshot,
  next: CanvasSnapshot,
): CanvasDiff {
  const diff: CanvasDiff = {
    nodes: { added: [], removed: [], changed: [] },
    edges: { added: [], removed: [], changed: [], moved: [] },
    focusChanges: [],
    structureChanged: false,
  };

  for (const [id, node] of next.nodes) {
    const previousNode = previous.nodes.get(id);
    if (!previousNode) {
      diff.nodes.added.push({
        group: "nodes",
        // Cytoscape keeps the data object it is given and writes into it.
        data: { ...node.data },
        classes: focusClasses(next.outOfFocusNodesIds.has(id)),
      });
      diff.structureChanged = true;
      continue;
    }

    pushDataPatch(diff.nodes.changed, id, previousNode.data, node.data);
    pushFocusChange(
      diff.focusChanges,
      id,
      previous.outOfFocusNodesIds.has(id),
      next.outOfFocusNodesIds.has(id),
    );
  }
  for (const id of previous.nodes.keys()) {
    if (!next.nodes.has(id)) {
      diff.nodes.removed.push(id);
      diff.structureChanged = true;
    }
  }

  for (const [id, edge] of next.edges) {
    const { source, target } = edge.data;
    const previousEdge = previous.edges.get(id);
    if (!previousEdge) {
      diff.edges.added.push({
        group: "edges",
        // Cytoscape keeps the data object it is given and writes into it.
        data: { ...edge.data },
        classes: focusClasses(isEdgeOutOfFocus(next, edge)),
      });
      diff.structureChanged = true;
      continue;
    }

    if (
      previousEdge.data.source !== source ||
      previousEdge.data.target !== target
    ) {
      diff.edges.moved.push({ id, source, target });
    }
    pushDataPatch(diff.edges.changed, id, previousEdge.data, edge.data);
    pushFocusChange(
      diff.focusChanges,
      id,
      isEdgeOutOfFocus(previous, previousEdge),
      isEdgeOutOfFocus(next, edge),
    );
  }
  for (const id of previous.edges.keys()) {
    if (!next.edges.has(id)) {
      diff.edges.removed.push(id);
      diff.structureChanged = true;
    }
  }

  return diff;
}

function pushDataPatch(
  patches: DataPatch[],
  id: string,
  previous: ElementData,
  next: ElementData,
) {
  const data = changedFields(previous, next);
  if (data) {
    patches.push({ id, data });
  }
}

function pushFocusChange(
  changes: FocusChange[],
  id: string,
  wasOutOfFocus: boolean,
  outOfFocus: boolean,
) {
  if (wasOutOfFocus !== outOfFocus) {
    changes.push({ id, outOfFocus });
  }
}

// Cytoscape's data setter ignores these keys; endpoints change through a move.
const IMMUTABLE_KEYS: ReadonlySet<string> = new Set([
  "id",
  "source",
  "target",
  "parent",
]);

function changedFields(
  previous: ElementData,
  next: ElementData,
): ElementData | null {
  let changed: Record<string, unknown> | null = null;
  for (const key in next) {
    const value = next[key];
    if (!IMMUTABLE_KEYS.has(key) && !valuesEqual(previous[key], value)) {
      changed ??= {};
      changed[key] = value;
    }
  }
  return changed;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((item, index) => Object.is(item, b[index]))
  );
}

function isEdgeOutOfFocus(snapshot: CanvasSnapshot, edge: GraphEdge): boolean {
  return (
    snapshot.outOfFocusEdgesIds.has(edge.data.id) ||
    snapshot.outOfFocusNodesIds.has(edge.data.source) ||
    snapshot.outOfFocusNodesIds.has(edge.data.target)
  );
}

function focusClasses(outOfFocus: boolean): string[] {
  return outOfFocus ? ["out-of-focus"] : [];
}
