import cytoscape from "cytoscape";
import { describe, expect, onTestFinished, test } from "vite-plus/test";

import { readGraphChange } from "./graphChange";

function edge(source: string, target: string) {
  return { data: { id: `${source}->${target}`, source, target } };
}

function canvas(nodeIds: string[], edges: [string, string][]) {
  const cy = cytoscape({
    headless: true,
    elements: [
      ...nodeIds.map(id => ({ data: { id } })),
      ...edges.map(([s, t]) => edge(s, t)),
    ],
  });
  onTestFinished(() => cy.destroy());
  return cy;
}

function onCanvas(cy: cytoscape.Core) {
  return {
    previousNodeIds: new Set(cy.nodes().map(node => node.id())),
    previousEdgeIds: new Set(cy.edges().map(edge => edge.id())),
  };
}

describe("readGraphChange", () => {
  test("takes the old node at the most new edges for the expanded node, and the other old nodes at a new edge as linked", () => {
    const cy = canvas(["a", "b", "c"], [["a", "b"]]);
    const before = onCanvas(cy);
    cy.add([
      { data: { id: "f1" } },
      { data: { id: "f2" } },
      edge("a", "f1"),
      edge("a", "f2"),
      edge("b", "f1"),
    ]);

    const change = readGraphChange({ cy, ...before, isKnown: () => false });

    expect(change).toStrictEqual({
      freshIds: ["f1", "f2"],
      anchorId: "a",
      linkedIds: ["b"],
    });
  });

  test("takes a node the canvas has shown before for a returning one, and ignores its edges", () => {
    const cy = canvas(["a", "b"], [["a", "b"]]);
    const before = onCanvas(cy);
    cy.add([
      { data: { id: "back" } },
      { data: { id: "f1" } },
      edge("a", "back"),
      edge("b", "back"),
      edge("b", "f1"),
    ]);

    const change = readGraphChange({
      cy,
      ...before,
      isKnown: id => id === "back",
    });

    expect(change).toStrictEqual({
      freshIds: ["f1"],
      anchorId: "b",
      linkedIds: [],
    });
  });

  test("takes both ends of an edge added between two old nodes as linked, with no expanded node", () => {
    const cy = canvas(["a", "b"], []);
    const before = onCanvas(cy);
    cy.add(edge("a", "b"));

    const change = readGraphChange({ cy, ...before, isKnown: () => false });

    expect(change).toStrictEqual({
      freshIds: [],
      anchorId: undefined,
      linkedIds: ["a", "b"],
    });
  });

  test("finds nothing new when the change only removes", () => {
    const cy = canvas(
      ["a", "b", "c"],
      [
        ["a", "b"],
        ["a", "c"],
      ],
    );
    const before = onCanvas(cy);
    cy.getElementById("c").remove();

    const change = readGraphChange({ cy, ...before, isKnown: () => true });

    expect(change).toStrictEqual({
      freshIds: [],
      anchorId: undefined,
      linkedIds: [],
    });
  });
});
