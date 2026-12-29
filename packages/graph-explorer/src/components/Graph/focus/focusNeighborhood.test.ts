import { describe, expect, it } from "vite-plus/test";

import type { FocusDepth } from "@/core/focusMode";

import { edge, node } from "../canvas/testing";
import {
  type FocusCanvas,
  type FocusTarget,
  focusNeighborhood,
} from "./focusNeighborhood";

/**
 * a → b → c → d → e, plus a → x and b → x, so a's neighbors b and x share an
 * edge. z has no edges.
 */
const canvas: FocusCanvas = {
  nodes: ["a", "b", "c", "d", "e", "x", "z"].map(id => node(id)),
  edges: [
    edge("ab", "a", "b"),
    edge("ax", "a", "x"),
    edge("bx", "b", "x"),
    edge("bc", "b", "c"),
    edge("cd", "c", "d"),
    edge("de", "d", "e"),
  ],
};

function target({
  vertexIds = [],
  edgeIds = [],
}: Partial<FocusTarget>): FocusTarget {
  return { vertexIds, edgeIds };
}

function focused(nodeIds: string[], edgeIds: string[]) {
  return { nodeIds: new Set(nodeIds), edgeIds: new Set(edgeIds) };
}

/** The focused ids, sorted so the walk order doesn't matter. */
function walk(on: FocusCanvas, focusTarget: FocusTarget, depth: FocusDepth) {
  const result = focusNeighborhood(on, focusTarget, depth);
  return result
    ? focused(
        Array.from(result.nodeIds).toSorted(),
        Array.from(result.edgeIds).toSorted(),
      )
    : null;
}

describe("focusNeighborhood", () => {
  describe("a vertex target", () => {
    it("keeps the vertex, its edges, and its neighbors at depth 1, but not an edge between two neighbors", () => {
      expect(walk(canvas, target({ vertexIds: ["a"] }), 1)).toStrictEqual(
        focused(["a", "b", "x"], ["ab", "ax"]),
      );
    });

    it("keeps the neighbors' edges and neighbors at depth 2", () => {
      expect(walk(canvas, target({ vertexIds: ["a"] }), 2)).toStrictEqual(
        focused(["a", "b", "c", "x"], ["ab", "ax", "bc", "bx"]),
      );
    });

    it("keeps one more hop at depth 3", () => {
      expect(walk(canvas, target({ vertexIds: ["a"] }), 3)).toStrictEqual(
        focused(["a", "b", "c", "d", "x"], ["ab", "ax", "bc", "bx", "cd"]),
      );
    });

    it("follows edges in both directions", () => {
      expect(walk(canvas, target({ vertexIds: ["c"] }), 1)).toStrictEqual(
        focused(["b", "c", "d"], ["bc", "cd"]),
      );
    });

    it("keeps only an isolated vertex itself", () => {
      expect(walk(canvas, target({ vertexIds: ["z"] }), 3)).toStrictEqual(
        focused(["z"], []),
      );
    });
  });

  describe("an edge target", () => {
    it("keeps only the edge and its two ends at depth 1", () => {
      expect(walk(canvas, target({ edgeIds: ["bc"] }), 1)).toStrictEqual(
        focused(["b", "c"], ["bc"]),
      );
    });

    it("keeps the neighborhoods of both ends at depth 2", () => {
      expect(walk(canvas, target({ edgeIds: ["bc"] }), 2)).toStrictEqual(
        focused(["a", "b", "c", "d", "x"], ["ab", "bc", "bx", "cd"]),
      );
    });

    it("keeps one more hop from both ends at depth 3", () => {
      expect(walk(canvas, target({ edgeIds: ["bc"] }), 3)).toStrictEqual(
        focused(
          ["a", "b", "c", "d", "e", "x"],
          ["ab", "ax", "bc", "bx", "cd", "de"],
        ),
      );
    });
  });

  describe("a target with several ids", () => {
    it("keeps the union of each vertex's neighborhood", () => {
      expect(walk(canvas, target({ vertexIds: ["a", "e"] }), 1)).toStrictEqual(
        focused(["a", "b", "d", "e", "x"], ["ab", "ax", "de"]),
      );
    });

    it("keeps the union of vertex and edge neighborhoods", () => {
      expect(
        walk(canvas, target({ vertexIds: ["a"], edgeIds: ["de"] }), 1),
      ).toStrictEqual(focused(["a", "b", "d", "e", "x"], ["ab", "ax", "de"]));
    });

    it("keeps the union at depth 2 where two neighborhoods meet", () => {
      // c is 2 hops from a and 1 hop from the end d of the target edge.
      expect(
        walk(canvas, target({ vertexIds: ["a"], edgeIds: ["de"] }), 2),
      ).toStrictEqual(
        focused(
          ["a", "b", "c", "d", "e", "x"],
          ["ab", "ax", "bc", "bx", "cd", "de"],
        ),
      );
    });

    it("keeps a target vertex's full depth when it is also an end of a target edge", () => {
      expect(
        walk(canvas, target({ vertexIds: ["b"], edgeIds: ["bc"] }), 1),
      ).toStrictEqual(focused(["a", "b", "c", "x"], ["ab", "bc", "bx"]));
    });
  });

  describe("self-loops and parallel edges", () => {
    const loops: FocusCanvas = {
      nodes: ["a", "b", "c"].map(id => node(id)),
      edges: [
        edge("aa", "a", "a"),
        edge("ab1", "a", "b"),
        edge("ab2", "a", "b"),
        edge("ba", "b", "a"),
        edge("bc", "b", "c"),
      ],
    };

    it("keeps a vertex's self-loop and every parallel edge", () => {
      expect(walk(loops, target({ vertexIds: ["a"] }), 1)).toStrictEqual(
        focused(["a", "b"], ["aa", "ab1", "ab2", "ba"]),
      );
    });

    it("keeps only a self-loop target and its vertex at depth 1", () => {
      expect(walk(loops, target({ edgeIds: ["aa"] }), 1)).toStrictEqual(
        focused(["a"], ["aa"]),
      );
    });

    it("keeps only the target edge of a parallel pair at depth 1", () => {
      expect(walk(loops, target({ edgeIds: ["ab1"] }), 1)).toStrictEqual(
        focused(["a", "b"], ["ab1"]),
      );
    });

    it("keeps the other parallel edges from an edge target at depth 2", () => {
      expect(walk(loops, target({ edgeIds: ["ab1"] }), 2)).toStrictEqual(
        focused(["a", "b", "c"], ["aa", "ab1", "ab2", "ba", "bc"]),
      );
    });
  });

  describe("ids not on the canvas", () => {
    it("ignores them beside ids on the canvas", () => {
      expect(
        walk(
          canvas,
          target({ vertexIds: ["missing", "z"], edgeIds: ["gone"] }),
          2,
        ),
      ).toStrictEqual(focused(["z"], []));
    });

    it("returns null when no target id is on the canvas", () => {
      expect(
        focusNeighborhood(
          canvas,
          target({ vertexIds: ["missing"], edgeIds: ["gone"] }),
          1,
        ),
      ).toBeNull();
    });

    it("returns null for an empty target", () => {
      expect(focusNeighborhood(canvas, target({}), 1)).toBeNull();
    });

    it("returns null on an empty canvas", () => {
      expect(
        focusNeighborhood(
          { nodes: [], edges: [] },
          target({ vertexIds: ["a"] }),
          1,
        ),
      ).toBeNull();
    });
  });
});
