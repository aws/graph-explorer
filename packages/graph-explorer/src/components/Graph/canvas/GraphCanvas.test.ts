import { describe, expect, it, vi } from "vite-plus/test";

import { createVertexType } from "@/core";

import type { GraphEdge, GraphNode } from "../Graph.model";
import type { CanvasElements } from "./diffCanvas";
import type { StaleTypes } from "./restyleTypes";

import { GraphCanvas, type StructureChange } from "./GraphCanvas";
import { createGraph, edge, elements, node, recordRestyles } from "./testing";

function createNodes(neighborCounts: Record<string, number> = {}): GraphNode[] {
  return Array.from({ length: 20 }, (_, i) => ({
    data: { id: `n${i}`, neighborCount: neighborCounts[`n${i}`] ?? 3 },
  }));
}

function createEdges(count: number, prefix = "e"): GraphEdge[] {
  return Array.from({ length: count }, (_, i) => ({
    data: {
      id: `${prefix}${i}`,
      source: `n${i % 20}`,
      target: `n${(i * 7 + 3) % 20}`,
    },
  }));
}

function graph(overrides: Partial<CanvasElements> = {}): CanvasElements {
  return elements({
    nodes: createNodes(),
    edges: createEdges(30),
    ...overrides,
  });
}

function edgeIdsTouching(snapshot: CanvasElements, nodeId: string) {
  return snapshot.edges
    .filter(e => e.data.source === nodeId || e.data.target === nodeId)
    .map(e => e.data.id);
}

/** A canvas attached to `cy`, and the structure changes it reports. */
function attachedCanvas(cy = createGraph()) {
  const canvas = new GraphCanvas();
  const changes: StructureChange[] = [];
  canvas.onStructureChange(change => changes.push(change));
  const detach = canvas.attach(cy);
  return { cy, canvas, changes, detach };
}

function addedOnly(nodeIds: string[], edgeIds: string[]): StructureChange {
  return { addedNodeIds: nodeIds, addedEdgeIds: edgeIds, removedIds: [] };
}

const ALL_NODES = createNodes().map(n => n.data.id);
const ALL_EDGES = createEdges(30).map(e => e.data.id);

describe("GraphCanvas", () => {
  it("adds every element on the first update", () => {
    const { cy, canvas, changes } = attachedCanvas();

    canvas.update(graph());

    expect({
      changes,
      nodes: cy.nodes().length,
      edges: cy.edges().length,
    }).toStrictEqual({
      changes: [addedOnly(ALL_NODES, ALL_EDGES)],
      nodes: 20,
      edges: 30,
    });
  });

  it("fills the instance it attaches to with the latest update", () => {
    const cy = createGraph();
    const canvas = new GraphCanvas();
    const changes: StructureChange[] = [];
    canvas.onStructureChange(change => changes.push(change));

    canvas.update(graph());
    canvas.attach(cy);

    expect({ changes, nodes: cy.nodes().length }).toStrictEqual({
      changes: [addedOnly(ALL_NODES, ALL_EDGES)],
      nodes: 20,
    });
  });

  it("restyles nothing for an equal snapshot", () => {
    const { cy, canvas, changes } = attachedCanvas();
    canvas.update(graph());
    const restyled = recordRestyles(cy);

    canvas.update(graph());

    expect({ changes: changes.length, restyled }).toStrictEqual({
      changes: 1,
      restyled: [],
    });
  });

  it("restyles only the 10 edges an update adds", () => {
    const { cy, canvas, changes } = attachedCanvas();
    canvas.update(graph());
    const restyled = recordRestyles(cy);
    const added = createEdges(10, "x");
    const addedIds = added.map(e => e.data.id);

    canvas.update(graph({ edges: [...createEdges(30), ...added] }));

    expect({
      change: changes.at(-1),
      restyled: restyled.toSorted(),
    }).toStrictEqual({
      change: addedOnly([], addedIds),
      restyled: addedIds.toSorted(),
    });
  });

  it("restyles only the node whose data changed", () => {
    const { cy, canvas, changes } = attachedCanvas();
    canvas.update(graph());
    const restyled = recordRestyles(cy);

    canvas.update(graph({ nodes: createNodes({ n4: 9 }) }));

    expect({ changes: changes.length, restyled }).toStrictEqual({
      changes: 1,
      restyled: ["n4"],
    });
  });

  it("restyles an out-of-focus node and the edges touching it", () => {
    const { cy, canvas } = attachedCanvas();
    const previous = graph();
    canvas.update(previous);
    const restyled = recordRestyles(cy);

    canvas.update(graph({ outOfFocusNodesIds: new Set(["n3"]) }));

    expect(restyled.toSorted()).toStrictEqual(
      ["n3", ...edgeIdsTouching(previous, "n3")].toSorted(),
    );
  });

  it("reports no structure change when an edge moves to another node", () => {
    const { cy, canvas, changes } = attachedCanvas();
    canvas.update(graph());
    const edges = createEdges(30).map(e =>
      e.data.id === "e0" ? { data: { ...e.data, target: "n19" } } : e,
    );

    canvas.update(graph({ edges }));

    expect({
      changes: changes.length,
      target: cy.$id("e0").target().id(),
    }).toStrictEqual({ changes: 1, target: "n19" });
  });

  it("reports the node and edge ids an update removes", () => {
    const { canvas, changes } = attachedCanvas();
    canvas.update(graph());
    const nodes = createNodes().filter(n => n.data.id !== "n0");
    const edges = createEdges(30).filter(
      e => e.data.source !== "n0" && e.data.target !== "n0",
    );
    const removedEdgeIds = ALL_EDGES.filter(
      id => !edges.some(e => e.data.id === id),
    );

    canvas.update(graph({ nodes, edges }));

    expect(changes.at(-1)).toStrictEqual({
      addedNodeIds: [],
      addedEdgeIds: [],
      removedIds: ["n0", ...removedEdgeIds],
    });
  });

  it("reports the ids an update adds and removes together", () => {
    const { canvas, changes } = attachedCanvas();
    canvas.update(graph());

    canvas.update(
      graph({
        nodes: [...createNodes(), { data: { id: "n20" } }],
        edges: [
          ...createEdges(29),
          { data: { id: "x0", source: "n20", target: "n0" } },
        ],
      }),
    );

    expect(changes.at(-1)).toStrictEqual({
      addedNodeIds: ["n20"],
      addedEdgeIds: ["x0"],
      removedIds: ["e29"],
    });
  });

  it("fills a new Cytoscape instance from scratch", () => {
    const { canvas, changes, detach } = attachedCanvas();
    canvas.update(graph());
    detach();
    const next = createGraph();

    canvas.attach(next);

    expect({
      changes: changes.length,
      last: changes.at(-1),
      nodes: next.nodes().length,
    }).toStrictEqual({
      changes: 2,
      last: addedOnly(ALL_NODES, ALL_EDGES),
      nodes: 20,
    });
  });

  it("writes nothing when it attaches again to the instance it filled", () => {
    const cy = createGraph();
    const canvas = new GraphCanvas();
    const changes: StructureChange[] = [];
    canvas.onStructureChange(change => changes.push(change));
    const detach = canvas.attach(cy);
    canvas.update(graph());
    detach();
    const restyled = recordRestyles(cy);

    canvas.attach(cy);

    expect({ changes: changes.length, restyled }).toStrictEqual({
      changes: 1,
      restyled: [],
    });
  });

  it("writes nothing to an instance once detached", () => {
    const cy = createGraph();
    const canvas = new GraphCanvas();
    canvas.attach(cy)();

    canvas.update(graph());

    expect(cy.elements().length).toBe(0);
  });

  it("stops notifying a listener once it unsubscribes", () => {
    const canvas = new GraphCanvas();
    let calls = 0;
    const unsubscribe = canvas.onStructureChange(() => {
      calls += 1;
    });

    unsubscribe();
    canvas.attach(createGraph());
    canvas.update(graph());

    expect(calls).toBe(0);
  });
});

describe("GraphCanvas styles", () => {
  /** Nodes `v` of type A and `w` of type B, joined by edge `e` of type A, with A nodes drawn in `color.A`. */
  function styledCanvas(color: { A: string }) {
    const cy = createGraph();
    cy.style([
      { selector: "node[type]", style: { "background-color": () => color.A } },
    ]);
    const canvas = new GraphCanvas();
    canvas.update(
      elements({
        nodes: [node("v", { type: "A" }), node("w", { type: "B" })],
        edges: [edge("e", "v", "w", { type: "A" })],
      }),
    );
    let onStale: (stale: StaleTypes) => void = () => {};
    let drawnTypes: () => ReadonlySet<string> = () => new Set();
    const unsubscribe = vi.fn();
    canvas.setStyleSubscriber((callback, types) => {
      onStale = callback;
      drawnTypes = types;
      return unsubscribe;
    });
    const detach = canvas.attach(cy);
    return {
      cy,
      canvas,
      detach,
      unsubscribe,
      stale: (vertexTypes: string[]) =>
        onStale({
          vertexTypes: new Set(vertexTypes.map(createVertexType)),
          edgeTypes: new Set(),
        }),
      drawnTypes: () => drawnTypes(),
    };
  }

  it("restyles the canvas when its styles go stale", () => {
    const color = { A: "#ff0000" };
    const { cy, stale } = styledCanvas(color);
    const before = cy.$id("v").style("background-color");

    color.A = "#0000ff";
    stale(["A"]);

    expect([before, cy.$id("v").style("background-color")]).toStrictEqual([
      "rgb(255,0,0)",
      "rgb(0,0,255)",
    ]);
  });

  it("restyles only the elements of the stale types", () => {
    const { cy, stale } = styledCanvas({ A: "#ff0000" });
    const restyled = recordRestyles(cy);

    stale(["A"]);

    expect(restyled).toStrictEqual(["v"]);
  });

  it("tells the subscriber which types the canvas draws", () => {
    const { drawnTypes } = styledCanvas({ A: "#ff0000" });

    expect(drawnTypes()).toStrictEqual(new Set(["A", "B"]));
  });

  it("unsubscribes when detached", () => {
    const { detach, unsubscribe } = styledCanvas({ A: "#ff0000" });

    detach();

    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("unsubscribes the previous subscriber when it changes", () => {
    const { canvas, unsubscribe } = styledCanvas({ A: "#ff0000" });

    canvas.setStyleSubscriber(() => () => {});

    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
