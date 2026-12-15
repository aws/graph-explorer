import { describe, expect, it } from "vite-plus/test";

import type { GraphEdge, GraphNode } from "../Graph.model";
import type { CanvasElements } from "./diffCanvas";

import { GraphCanvas } from "./GraphCanvas";
import { createGraph, elements, recordRestyles } from "./testing";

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

describe("GraphCanvas", () => {
  it("adds every element on the first update", () => {
    const cy = createGraph();
    const canvas = new GraphCanvas();

    canvas.update(cy, graph());
    const version = canvas.getStructureVersion();

    expect({
      version,
      nodes: cy.nodes().length,
      edges: cy.edges().length,
    }).toStrictEqual({ version: 1, nodes: 20, edges: 30 });
  });

  it("restyles nothing for an equal snapshot", () => {
    const cy = createGraph();
    const canvas = new GraphCanvas();
    canvas.update(cy, graph());
    const restyled = recordRestyles(cy);

    canvas.update(cy, graph());
    const version = canvas.getStructureVersion();

    expect({ version, restyled }).toStrictEqual({ version: 1, restyled: [] });
  });

  it("restyles only the 10 edges an update adds", () => {
    const cy = createGraph();
    const canvas = new GraphCanvas();
    canvas.update(cy, graph());
    const restyled = recordRestyles(cy);
    const added = createEdges(10, "x");

    canvas.update(cy, graph({ edges: [...createEdges(30), ...added] }));
    const version = canvas.getStructureVersion();

    expect({ version, restyled: restyled.toSorted() }).toStrictEqual({
      version: 2,
      restyled: added.map(e => e.data.id).toSorted(),
    });
  });

  it("restyles only the node whose data changed", () => {
    const cy = createGraph();
    const canvas = new GraphCanvas();
    canvas.update(cy, graph());
    const restyled = recordRestyles(cy);

    canvas.update(cy, graph({ nodes: createNodes({ n4: 9 }) }));
    const version = canvas.getStructureVersion();

    expect({ version, restyled }).toStrictEqual({
      version: 1,
      restyled: ["n4"],
    });
  });

  it("restyles an out-of-focus node and the edges touching it", () => {
    const cy = createGraph();
    const canvas = new GraphCanvas();
    const previous = graph();
    canvas.update(cy, previous);
    const restyled = recordRestyles(cy);

    canvas.update(cy, graph({ outOfFocusNodesIds: new Set(["n3"]) }));

    expect(restyled.toSorted()).toStrictEqual(
      ["n3", ...edgeIdsTouching(previous, "n3")].toSorted(),
    );
  });

  it("keeps the version when an edge moves to another node", () => {
    const cy = createGraph();
    const canvas = new GraphCanvas();
    canvas.update(cy, graph());
    const edges = createEdges(30).map(e =>
      e.data.id === "e0" ? { data: { ...e.data, target: "n19" } } : e,
    );

    canvas.update(cy, graph({ edges }));
    const version = canvas.getStructureVersion();

    expect({ version, target: cy.$id("e0").target().id() }).toStrictEqual({
      version: 1,
      target: "n19",
    });
  });

  it("fills a new Cytoscape instance and counts on from the last version", () => {
    const canvas = new GraphCanvas();
    canvas.update(createGraph(), graph());
    const next = createGraph();

    canvas.update(next, graph());
    const version = canvas.getStructureVersion();

    expect({ version, nodes: next.nodes().length }).toStrictEqual({
      version: 2,
      nodes: 20,
    });
  });

  it("notifies subscribers only when the structure version changes", () => {
    const cy = createGraph();
    const canvas = new GraphCanvas();
    const versions: number[] = [];
    canvas.subscribe(() => versions.push(canvas.getStructureVersion()));

    canvas.update(cy, graph());
    canvas.update(cy, graph({ nodes: createNodes({ n4: 9 }) }));
    canvas.update(cy, graph({ edges: createEdges(29) }));

    expect(versions).toStrictEqual([1, 2]);
  });

  it("stops notifying a subscriber once it unsubscribes", () => {
    const canvas = new GraphCanvas();
    let calls = 0;
    const unsubscribe = canvas.subscribe(() => {
      calls += 1;
    });

    unsubscribe();
    canvas.update(createGraph(), graph());

    expect(calls).toBe(0);
  });
});
