import type cytoscape from "cytoscape";

import { describe, expect, it } from "vite-plus/test";

import { createEdgeType, createVertexType } from "@/core";
import { resolvedStyle } from "@/utils/testing";

import type { StaleTypes } from "./restyleTypes";

import { GraphCanvas } from "./GraphCanvas";
import { restyleTypes } from "./restyleTypes";
import { createGraph, edge, elements, node, recordRestyles } from "./testing";

/** A canvas whose node and edge colors come from the given maps, read again on each restyle. */
function createStyledGraph(
  nodeColors: Record<string, string>,
  edgeColors: Record<string, string> = {},
): cytoscape.Core {
  const cy = createGraph();
  cy.style([
    {
      selector: "node[type]",
      style: {
        "background-color": (node: cytoscape.NodeSingular) => {
          const type: string = node.data("type");
          return nodeColors[type];
        },
      },
    },
    {
      selector: "edge[type]",
      style: {
        "line-color": (edge: cytoscape.EdgeSingular) => {
          const type: string = edge.data("type");
          return edgeColors[type];
        },
      },
    },
  ]);
  return cy;
}

function stale({
  vertexTypes = [],
  edgeTypes = [],
}: {
  vertexTypes?: string[];
  edgeTypes?: string[];
}): StaleTypes {
  return {
    vertexTypes: new Set(vertexTypes.map(createVertexType)),
    edgeTypes: new Set(edgeTypes.map(createEdgeType)),
  };
}

function backgroundColor(cy: cytoscape.Core, id: string): string {
  return resolvedStyle(cy.getElementById(id), ["background-color"])[
    "background-color"
  ];
}

describe("restyleTypes", () => {
  it("restyles only the nodes of a stale vertex type", () => {
    const cy = createStyledGraph({ A: "#ff0000", B: "#0000ff" });
    cy.add([
      node("a1", { type: "A" }),
      node("a2", { type: "A" }),
      node("b1", { type: "B" }),
    ]);
    const restyled = recordRestyles(cy);

    restyleTypes(cy, stale({ vertexTypes: ["A"] }));

    expect(restyled).toStrictEqual(["a1", "a2"]);
  });

  it("restyles only the edges of a stale edge type", () => {
    const cy = createStyledGraph({ N: "#ff0000" }, { R: "#ff0000" });
    cy.add([
      node("n1", { type: "N" }),
      node("n2", { type: "N" }),
      edge("r1", "n1", "n2", { type: "R" }),
      edge("s1", "n1", "n2", { type: "S" }),
    ]);
    const restyled = recordRestyles(cy);

    restyleTypes(cy, stale({ edgeTypes: ["R"] }));

    expect(restyled).toStrictEqual(["r1"]);
  });

  it("keeps a node and an edge of the same type name apart", () => {
    const cy = createStyledGraph({ A: "#ff0000", B: "#0000ff" });
    cy.add([
      node("a1", { type: "A" }),
      node("b1", { type: "B" }),
      node("b2", { type: "B" }),
      edge("e1", "b1", "b2", { type: "A" }),
    ]);
    const restyled = recordRestyles(cy);

    restyleTypes(cy, stale({ vertexTypes: ["A"] }));

    expect(restyled).toStrictEqual(["a1"]);
  });

  it("restyles nothing when no type is stale", () => {
    const cy = createStyledGraph({ A: "#ff0000" });
    cy.add([node("a1", { type: "A" })]);
    const restyled = recordRestyles(cy);

    restyleTypes(cy, stale({}));

    expect(restyled).toStrictEqual([]);
  });

  it("shows a stale type's new style", () => {
    const nodeColors = { A: "#ff0000", B: "#0000ff" };
    const cy = createStyledGraph(nodeColors);
    cy.add([node("a1", { type: "A" }), node("b1", { type: "B" })]);
    backgroundColor(cy, "a1");
    backgroundColor(cy, "b1");

    nodeColors.A = "#00ff00";
    nodeColors.B = "#ffff00";
    restyleTypes(cy, stale({ vertexTypes: ["A"] }));

    expect([
      backgroundColor(cy, "a1"),
      backgroundColor(cy, "b1"),
    ]).toStrictEqual(["rgb(0,255,0)", "rgb(0,0,255)"]);
  });

  it("draws an element added after a restyle with its type's current style", () => {
    const nodeColors = { A: "#ff0000" };
    const cy = createStyledGraph(nodeColors);
    const canvas = new GraphCanvas();
    canvas.attach(cy);
    canvas.update(elements({ nodes: [node("a1", { type: "A" })] }));
    backgroundColor(cy, "a1");

    nodeColors.A = "#00ff00";
    restyleTypes(cy, stale({ vertexTypes: ["A"] }));
    canvas.update(
      elements({
        nodes: [node("a1", { type: "A" }), node("a2", { type: "A" })],
      }),
    );

    expect([
      backgroundColor(cy, "a1"),
      backgroundColor(cy, "a2"),
    ]).toStrictEqual(["rgb(0,255,0)", "rgb(0,255,0)"]);
  });
});
