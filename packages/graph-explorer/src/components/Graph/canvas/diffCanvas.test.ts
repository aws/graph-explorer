import { describe, expect, test } from "vite-plus/test";

import {
  type CanvasDiff,
  type CanvasSnapshot,
  diffCanvas,
  EMPTY_CANVAS_SNAPSHOT,
} from "./diffCanvas";
import { edge, node, snapshot } from "./testing";

function expectedDiff(
  overrides: Omit<Partial<CanvasDiff>, "edges"> & {
    edges?: Partial<CanvasDiff["edges"]>;
  },
): CanvasDiff {
  return {
    nodes: { added: [], removed: [], changed: [] },
    focusChanges: [],
    structureChanged: false,
    ...overrides,
    edges: {
      added: [],
      removed: [],
      changed: [],
      moved: [],
      ...overrides.edges,
    },
  };
}

function populated() {
  return snapshot({
    nodes: [node("a", { label: "A", displayTypes: ["x", "y"] }), node("b")],
    edges: [edge("e", "a", "b")],
    outOfFocusNodesIds: new Set(["a"]),
    outOfFocusEdgesIds: new Set(["e"]),
  });
}

const twoNodes = [node("a"), node("b")];
const threeNodes = [node("a"), node("b"), node("c")];

type Row = {
  name: string;
  previous: CanvasSnapshot;
  next: CanvasSnapshot;
  expected: CanvasDiff;
};

const rows: Row[] = [
  {
    name: "equal snapshots built from new arrays, objects, and sets",
    previous: populated(),
    next: populated(),
    expected: expectedDiff({}),
  },
  {
    name: "empty to two nodes and an edge",
    previous: EMPTY_CANVAS_SNAPSHOT,
    next: snapshot({ nodes: twoNodes, edges: [edge("e", "a", "b")] }),
    expected: expectedDiff({
      nodes: {
        added: [
          { group: "nodes", data: { id: "a" }, classes: [] },
          { group: "nodes", data: { id: "b" }, classes: [] },
        ],
        removed: [],
        changed: [],
      },
      edges: {
        added: [
          {
            group: "edges",
            data: { id: "e", source: "a", target: "b" },
            classes: [],
          },
        ],
      },
      structureChanged: true,
    }),
  },
  {
    name: "two nodes and an edge to empty",
    previous: snapshot({ nodes: twoNodes, edges: [edge("e", "a", "b")] }),
    next: EMPTY_CANVAS_SNAPSHOT,
    expected: expectedDiff({
      nodes: { added: [], removed: ["a", "b"], changed: [] },
      edges: { removed: ["e"] },
      structureChanged: true,
    }),
  },
  {
    name: "a node added next to existing ones",
    previous: snapshot({ nodes: twoNodes }),
    next: snapshot({ nodes: threeNodes }),
    expected: expectedDiff({
      nodes: {
        added: [{ group: "nodes", data: { id: "c" }, classes: [] }],
        removed: [],
        changed: [],
      },
      structureChanged: true,
    }),
  },
  {
    name: "a node and its edge removed",
    previous: snapshot({ nodes: twoNodes, edges: [edge("e", "a", "b")] }),
    next: snapshot({ nodes: [node("a")] }),
    expected: expectedDiff({
      nodes: { added: [], removed: ["b"], changed: [] },
      edges: { removed: ["e"] },
      structureChanged: true,
    }),
  },
  {
    name: "one node field changed among several fields",
    previous: snapshot({ nodes: [node("a", { label: "A", count: 1 })] }),
    next: snapshot({ nodes: [node("a", { label: "A", count: 2 })] }),
    expected: expectedDiff({
      nodes: {
        added: [],
        removed: [],
        changed: [{ id: "a", data: { count: 2 } }],
      },
    }),
  },
  {
    name: "one edge field changed with the same endpoints",
    previous: snapshot({
      nodes: twoNodes,
      edges: [edge("e", "a", "b", { displayName: "A" })],
    }),
    next: snapshot({
      nodes: twoNodes,
      edges: [edge("e", "a", "b", { displayName: "B" })],
    }),
    expected: expectedDiff({
      edges: { changed: [{ id: "e", data: { displayName: "B" } }] },
    }),
  },
  {
    name: "an array field changed by one item",
    previous: snapshot({ nodes: [node("a", { displayTypes: ["x", "y"] })] }),
    next: snapshot({ nodes: [node("a", { displayTypes: ["x", "z"] })] }),
    expected: expectedDiff({
      nodes: {
        added: [],
        removed: [],
        changed: [{ id: "a", data: { displayTypes: ["x", "z"] } }],
      },
    }),
  },
  {
    name: "a field missing from the next data, left in place as the old cy.json merge did",
    previous: snapshot({ nodes: [node("a", { label: "A" })] }),
    next: snapshot({ nodes: [node("a")] }),
    expected: expectedDiff({}),
  },
  {
    name: "an edge's target changed",
    previous: snapshot({ nodes: threeNodes, edges: [edge("e", "a", "b")] }),
    next: snapshot({ nodes: threeNodes, edges: [edge("e", "a", "c")] }),
    expected: expectedDiff({
      edges: { moved: [{ id: "e", source: "a", target: "c" }] },
    }),
  },
  {
    name: "an edge's target and one of its fields changed",
    previous: snapshot({
      nodes: threeNodes,
      edges: [edge("e", "a", "b", { displayName: "A" })],
    }),
    next: snapshot({
      nodes: threeNodes,
      edges: [edge("e", "a", "c", { displayName: "B" })],
    }),
    expected: expectedDiff({
      edges: {
        changed: [{ id: "e", data: { displayName: "B" } }],
        moved: [{ id: "e", source: "a", target: "c" }],
      },
    }),
  },
  {
    name: "an edge moved onto an out-of-focus node",
    previous: snapshot({
      nodes: threeNodes,
      edges: [edge("e", "a", "b")],
      outOfFocusNodesIds: new Set(["c"]),
    }),
    next: snapshot({
      nodes: threeNodes,
      edges: [edge("e", "a", "c")],
      outOfFocusNodesIds: new Set(["c"]),
    }),
    expected: expectedDiff({
      edges: { moved: [{ id: "e", source: "a", target: "c" }] },
      focusChanges: [{ id: "e", outOfFocus: true }],
    }),
  },
  {
    name: "a node becoming out of focus with edges on both sides",
    previous: snapshot({
      nodes: threeNodes,
      edges: [edge("e1", "a", "b"), edge("e2", "c", "a"), edge("e3", "b", "c")],
    }),
    next: snapshot({
      nodes: threeNodes,
      edges: [edge("e1", "a", "b"), edge("e2", "c", "a"), edge("e3", "b", "c")],
      outOfFocusNodesIds: new Set(["a"]),
    }),
    expected: expectedDiff({
      focusChanges: [
        { id: "a", outOfFocus: true },
        { id: "e1", outOfFocus: true },
        { id: "e2", outOfFocus: true },
      ],
    }),
  },
  {
    name: "a node no longer out of focus",
    previous: snapshot({ nodes: twoNodes, outOfFocusNodesIds: new Set(["a"]) }),
    next: snapshot({ nodes: twoNodes }),
    expected: expectedDiff({
      focusChanges: [{ id: "a", outOfFocus: false }],
    }),
  },
  {
    name: "an edge out of focus by its own id",
    previous: snapshot({ nodes: twoNodes, edges: [edge("e", "a", "b")] }),
    next: snapshot({
      nodes: twoNodes,
      edges: [edge("e", "a", "b")],
      outOfFocusEdgesIds: new Set(["e"]),
    }),
    expected: expectedDiff({
      focusChanges: [{ id: "e", outOfFocus: true }],
    }),
  },
  {
    name: "an edge out of focus by its id whose endpoint becomes out of focus",
    previous: snapshot({
      nodes: twoNodes,
      edges: [edge("e", "a", "b")],
      outOfFocusEdgesIds: new Set(["e"]),
    }),
    next: snapshot({
      nodes: twoNodes,
      edges: [edge("e", "a", "b")],
      outOfFocusEdgesIds: new Set(["e"]),
      outOfFocusNodesIds: new Set(["a"]),
    }),
    expected: expectedDiff({
      focusChanges: [{ id: "a", outOfFocus: true }],
    }),
  },
  {
    name: "a new out-of-focus node",
    previous: EMPTY_CANVAS_SNAPSHOT,
    next: snapshot({
      nodes: [node("a")],
      outOfFocusNodesIds: new Set(["a"]),
    }),
    expected: expectedDiff({
      nodes: {
        added: [
          { group: "nodes", data: { id: "a" }, classes: ["out-of-focus"] },
        ],
        removed: [],
        changed: [],
      },
      structureChanged: true,
    }),
  },
  {
    name: "a new edge to an out-of-focus node",
    previous: snapshot({
      nodes: twoNodes,
      outOfFocusNodesIds: new Set(["a"]),
    }),
    next: snapshot({
      nodes: twoNodes,
      edges: [edge("e", "a", "b")],
      outOfFocusNodesIds: new Set(["a"]),
    }),
    expected: expectedDiff({
      edges: {
        added: [
          {
            group: "edges",
            data: { id: "e", source: "a", target: "b" },
            classes: ["out-of-focus"],
          },
        ],
      },
      structureChanged: true,
    }),
  },
];

describe("diffCanvas", () => {
  test.each(rows)("$name", ({ previous, next, expected }) => {
    expect(diffCanvas(previous, next)).toStrictEqual(expected);
  });

  test("copies the data of added elements", () => {
    const next = snapshot({ nodes: [node("a")] });

    const [added] = diffCanvas(EMPTY_CANVAS_SNAPSHOT, next).nodes.added;

    expect(added?.data).not.toBe(next.nodes.get("a")?.data);
  });
});

describe("snapshotCanvas", () => {
  test("keeps one element for a repeated id, so it is added once", () => {
    const next = snapshot({
      nodes: [node("a", { label: "first" }), node("a", { label: "last" })],
    });

    const { added } = diffCanvas(EMPTY_CANVAS_SNAPSHOT, next).nodes;

    expect(added.map(a => a.data)).toStrictEqual([{ id: "a", label: "last" }]);
  });
});
