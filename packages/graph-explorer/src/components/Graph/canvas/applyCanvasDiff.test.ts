import type cytoscape from "cytoscape";

import { describe, expect, it } from "vite-plus/test";

import { applyCanvasDiff } from "./applyCanvasDiff";
import {
  type CanvasSnapshot,
  diffCanvas,
  EMPTY_CANVAS_SNAPSHOT,
} from "./diffCanvas";
import { createGraph, edge, node, recordRestyles, snapshot } from "./testing";

function apply(
  cy: cytoscape.Core,
  previous: CanvasSnapshot,
  next: CanvasSnapshot,
) {
  applyCanvasDiff(cy, diffCanvas(previous, next));
}

function populated() {
  return snapshot({
    nodes: [node("a", { label: "A" }), node("b"), node("c")],
    edges: [edge("e1", "a", "b"), edge("e2", "b", "c")],
    outOfFocusNodesIds: new Set(["c"]),
  });
}

describe("applyCanvasDiff", () => {
  it("fills an empty canvas with the snapshot's elements and their focus", () => {
    const cy = createGraph();

    apply(cy, EMPTY_CANVAS_SNAPSHOT, populated());

    expect({
      nodes: cy.nodes().map(n => ({
        data: n.data(),
        outOfFocus: n.hasClass("out-of-focus"),
      })),
      edges: cy.edges().map(e => ({
        data: e.data(),
        outOfFocus: e.hasClass("out-of-focus"),
      })),
    }).toStrictEqual({
      nodes: [
        { data: { id: "a", label: "A" }, outOfFocus: false },
        { data: { id: "b" }, outOfFocus: false },
        { data: { id: "c" }, outOfFocus: true },
      ],
      edges: [
        { data: { id: "e1", source: "a", target: "b" }, outOfFocus: false },
        { data: { id: "e2", source: "b", target: "c" }, outOfFocus: true },
      ],
    });
  });

  it("restyles nothing for an empty diff", () => {
    const cy = createGraph();
    apply(cy, EMPTY_CANVAS_SNAPSHOT, populated());
    const restyled = recordRestyles(cy);

    apply(cy, populated(), populated());

    expect(restyled).toStrictEqual([]);
  });

  it("leaves a data key the next data no longer has, as the old cy.json merge did", () => {
    const cy = createGraph();
    const previous = snapshot({ nodes: [node("a", { label: "A", stale: 1 })] });
    apply(cy, EMPTY_CANVAS_SNAPSHOT, previous);

    apply(cy, previous, snapshot({ nodes: [node("a", { label: "B" })] }));

    expect(cy.$id("a").data()).toStrictEqual({
      id: "a",
      label: "B",
      stale: 1,
    });
  });

  it("updates an edge's data and restyles only that edge", () => {
    const cy = createGraph();
    const nodes = [node("a"), node("b"), node("c")];
    const previous = snapshot({
      nodes,
      edges: [
        edge("e", "a", "b", { displayName: "A" }),
        edge("f", "b", "c", { displayName: "A" }),
      ],
    });
    apply(cy, EMPTY_CANVAS_SNAPSHOT, previous);
    const restyled = recordRestyles(cy);

    apply(
      cy,
      previous,
      snapshot({
        nodes,
        edges: [
          edge("e", "a", "b", { displayName: "B" }),
          edge("f", "b", "c", { displayName: "A" }),
        ],
      }),
    );

    expect({
      displayName: cy.$id("e").data("displayName"),
      restyled,
    }).toStrictEqual({ displayName: "B", restyled: ["e"] });
  });

  it("moves an edge to its new target in place", () => {
    const cy = createGraph();
    const nodes = [node("a"), node("b"), node("c")];
    const previous = snapshot({ nodes, edges: [edge("e", "a", "b")] });
    apply(cy, EMPTY_CANVAS_SNAPSHOT, previous);
    cy.$id("e").select().addClass("foreign");

    apply(cy, previous, snapshot({ nodes, edges: [edge("e", "a", "c")] }));

    const moved = cy.$id("e");
    expect({
      source: moved.source().id(),
      target: moved.target().id(),
      selected: moved.selected(),
      foreign: moved.hasClass("foreign"),
    }).toStrictEqual({
      source: "a",
      target: "c",
      selected: true,
      foreign: true,
    });
  });

  it("moves an edge off a node removed in the same update onto a new one", () => {
    const cy = createGraph();
    const previous = snapshot({
      nodes: [node("a"), node("b")],
      edges: [edge("e", "a", "b")],
    });
    apply(cy, EMPTY_CANVAS_SNAPSHOT, previous);
    cy.$id("e").addClass("foreign");

    apply(
      cy,
      previous,
      snapshot({
        nodes: [node("a"), node("c")],
        edges: [edge("e", "a", "c")],
      }),
    );

    const moved = cy.$id("e");
    expect({
      ids: cy
        .elements()
        .map(element => element.id())
        .toSorted(),
      target: moved.target().id(),
      foreign: moved.hasClass("foreign"),
    }).toStrictEqual({ ids: ["a", "c", "e"], target: "c", foreign: true });
  });

  it("clears out-of-focus from a node and its edges when focus clears", () => {
    const cy = createGraph();
    const nodes = [node("a"), node("b")];
    const edges = [edge("e", "a", "b")];
    const focused = snapshot({
      nodes,
      edges,
      outOfFocusNodesIds: new Set(["a"]),
    });
    apply(cy, EMPTY_CANVAS_SNAPSHOT, focused);

    apply(cy, focused, snapshot({ nodes, edges }));

    expect(
      cy.elements().map(element => element.hasClass("out-of-focus")),
    ).toStrictEqual([false, false, false]);
  });

  it("removes an edge before adding a node that takes its id", () => {
    const cy = createGraph();
    const previous = snapshot({
      nodes: [node("a"), node("b")],
      edges: [edge("x", "a", "b")],
    });
    apply(cy, EMPTY_CANVAS_SNAPSHOT, previous);

    apply(cy, previous, snapshot({ nodes: [node("a"), node("b"), node("x")] }));

    expect({
      ids: cy
        .elements()
        .map(element => element.id())
        .toSorted(),
      xIsNode: cy.$id("x").isNode(),
    }).toStrictEqual({ ids: ["a", "b", "x"], xIsNode: true });
  });

  it("removes a node and its edge", () => {
    const cy = createGraph();
    const previous = snapshot({
      nodes: [node("a"), node("b")],
      edges: [edge("e", "a", "b")],
    });
    apply(cy, EMPTY_CANVAS_SNAPSHOT, previous);

    apply(cy, previous, snapshot({ nodes: [node("a")] }));

    expect(cy.elements().map(element => element.id())).toStrictEqual(["a"]);
  });

  it("leaves positions and grabbability alone", () => {
    const cy = createGraph();
    const nodes = [node("a"), node("b"), node("c")];
    const previous = snapshot({ nodes, edges: [edge("e", "a", "b")] });
    apply(cy, EMPTY_CANVAS_SNAPSHOT, previous);
    cy.$id("a").position({ x: 10, y: 20 });
    cy.$id("b").ungrabify();

    apply(
      cy,
      previous,
      snapshot({
        nodes: [node("a", { label: "A" }), node("b"), node("c")],
        edges: [edge("e", "a", "c")],
        outOfFocusNodesIds: new Set(["b"]),
      }),
    );

    expect(
      cy
        .nodes()
        .map(n => ({ position: n.position(), grabbable: n.grabbable() })),
    ).toStrictEqual([
      { position: { x: 10, y: 20 }, grabbable: true },
      { position: { x: 0, y: 0 }, grabbable: false },
      { position: { x: 0, y: 0 }, grabbable: true },
    ]);
  });
});
