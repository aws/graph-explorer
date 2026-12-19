import type cytoscape from "cytoscape";

import { describe, expect, test, vi } from "vite-plus/test";

import type { CanvasHandlers } from "./GraphCanvas";

import { GraphCanvas } from "./GraphCanvas";
import { createGraph, edge, elements, node } from "./testing";

/** A canvas attached to a graph of nodes a, b, c and edges ab, bc. */
function attachedCanvas(handlers: CanvasHandlers = {}) {
  const cy = createGraph();
  const canvas = new GraphCanvas();
  canvas.setHandlers(handlers);
  canvas.update(
    elements({
      nodes: [node("a"), node("b"), node("c")],
      edges: [edge("ab", "a", "b"), edge("bc", "b", "c")],
    }),
  );
  canvas.attach(cy);
  return { cy, canvas };
}

function selectedIds(cy: cytoscape.Core) {
  return cy
    .$(":selected")
    .map(element => element.id())
    .toSorted();
}

/** Lets the debounced selection handlers run. */
function settle() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

describe("GraphCanvas selection", () => {
  test("selects exactly the ids it's given for each kind", () => {
    const { cy, canvas } = attachedCanvas();
    canvas.select("nodes", ["a", "b"]);
    canvas.select("edges", new Set(["bc"]));

    canvas.select("nodes", ["b"]);

    expect(selectedIds(cy)).toStrictEqual(["b", "bc"]);
  });

  test("writes the selection it was given before it attached", () => {
    const cy = createGraph();
    const canvas = new GraphCanvas();
    canvas.update(elements({ nodes: [node("a"), node("b")] }));
    canvas.select("nodes", ["b"]);

    canvas.attach(cy);

    expect(selectedIds(cy)).toStrictEqual(["b"]);
  });

  test("reports a selection made on the canvas", async () => {
    const onSelectedNodesIdsChange = vi.fn();
    const onSelectedElementIdsChange = vi.fn();
    const { cy } = attachedCanvas({
      onSelectedNodesIdsChange,
      onSelectedElementIdsChange,
    });

    cy.$id("a").select();
    cy.$id("c").select();
    await settle();

    expect({
      nodes: onSelectedNodesIdsChange.mock.calls,
      elements: onSelectedElementIdsChange.mock.calls,
    }).toStrictEqual({
      nodes: [[["a", "c"]]],
      elements: [
        [
          {
            nodeIds: new Set(["a", "c"]),
            edgeIds: new Set(),
            groupIds: new Set(),
          },
        ],
      ],
    });
  });

  test("doesn't report a selection it was given", async () => {
    const onSelectedNodesIdsChange = vi.fn();
    const onSelectedElementIdsChange = vi.fn();
    const { canvas } = attachedCanvas({
      onSelectedNodesIdsChange,
      onSelectedElementIdsChange,
    });

    canvas.select("nodes", ["a"]);
    await settle();

    expect({
      nodes: onSelectedNodesIdsChange.mock.calls,
      elements: onSelectedElementIdsChange.mock.calls,
    }).toStrictEqual({ nodes: [], elements: [] });
  });

  test("reports an unselect made on the canvas", async () => {
    const onSelectedEdgesIdsChange = vi.fn();
    const { cy, canvas } = attachedCanvas({ onSelectedEdgesIdsChange });
    canvas.select("edges", ["ab", "bc"]);

    cy.$id("ab").unselect();
    await settle();

    expect(onSelectedEdgesIdsChange.mock.calls).toStrictEqual([[["bc"]]]);
  });

  test("keeps the selection when the selected node's data changes", () => {
    const { cy, canvas } = attachedCanvas();
    canvas.select("nodes", ["a"]);

    canvas.update(
      elements({ nodes: [node("a", { label: "A" }), node("b"), node("c")] }),
    );

    expect(selectedIds(cy)).toStrictEqual(["a"]);
  });

  test("keeps the user from selecting when selection events are off", () => {
    const { cy, canvas } = attachedCanvas();
    cy.autounselectify(true);
    canvas.setSelectionOptions({
      autounselectify: false,
      disableSelectionEvents: true,
    });

    canvas.select("nodes", ["a"]);

    expect({
      selected: selectedIds(cy),
      autounselectify: cy.autounselectify(),
    }).toStrictEqual({ selected: ["a"], autounselectify: true });
  });

  test("lets the user select once selection events are on", () => {
    const { cy, canvas } = attachedCanvas();
    cy.autounselectify(true);

    canvas.setSelectionOptions({
      autounselectify: false,
      disableSelectionEvents: false,
    });

    expect(cy.autounselectify()).toBe(false);
  });

  test("stops reporting once detached", async () => {
    const onSelectedNodesIdsChange = vi.fn();
    const cy = createGraph();
    const canvas = new GraphCanvas();
    canvas.setHandlers({ onSelectedNodesIdsChange });
    canvas.update(elements({ nodes: [node("a")] }));
    canvas.attach(cy)();

    cy.$id("a").select();
    await settle();

    expect(onSelectedNodesIdsChange).not.toHaveBeenCalled();
  });
});
