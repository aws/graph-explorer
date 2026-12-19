// @vitest-environment happy-dom

import type cytoscape from "cytoscape";

import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";

import { createGraph, edge, node, recordRestyles } from "./testing";
import { type UseGraphCanvasProps, useGraphCanvas } from "./useGraphCanvas";

const EMPTY = new Set<string>();

/** Nodes `v` of type A and `w` of type B, joined by edge `e` of type A. */
const nodes = [node("v", { type: "A" }), node("w", { type: "B" })];
const edges = [edge("e", "v", "w", { type: "A" })];

/** Renders the canvas over `cy` with the given styles and layout. */
function renderStyled(
  initialProps: Pick<UseGraphCanvasProps, "styles" | "layout">,
) {
  const cy = createGraph();
  const { rerender } = renderHook(
    ({ styles, layout }) =>
      useGraphCanvas({
        cy,
        nodes,
        edges,
        outOfFocusNodesIds: EMPTY,
        outOfFocusEdgesIds: EMPTY,
        styles,
        layout,
      }),
    { initialProps },
  );
  return { cy, rerender };
}

describe("canvas stylesheet", () => {
  it("restyles every element once when the stylesheet changes", () => {
    const { cy, rerender } = renderStyled({ styles: {}, layout: "F_COSE" });
    const restyled = recordRestyles(cy);

    rerender({ styles: {}, layout: "F_COSE" });

    expect(restyled.toSorted()).toStrictEqual(["e", "v", "w"]);
  });

  it("keeps the stylesheet when switching between non-Subway layouts", () => {
    const styles = {};
    const { cy, rerender } = renderStyled({ styles, layout: "F_COSE" });
    const restyled = recordRestyles(cy);

    rerender({ styles, layout: "CONCENTRIC" });

    expect(restyled).toStrictEqual([]);
  });

  it("rebuilds the stylesheet once when switching to a Subway layout", () => {
    const styles = {};
    const { cy, rerender } = renderStyled({ styles, layout: "F_COSE" });
    const restyled = recordRestyles(cy);

    rerender({ styles, layout: "SUBWAY_LR" });

    expect(restyled.toSorted()).toStrictEqual(["e", "v", "w"]);
  });

  it("draws Subway edges as taxi edges that pick their own axis", () => {
    const { cy } = renderStyled({ styles: {}, layout: "SUBWAY_TB" });
    const subwayEdge = cy.getElementById("e");

    expect(subwayEdge.style("curve-style")).toBe("taxi");
    expect(subwayEdge.style("taxi-direction")).toBe("auto");

    subwayEdge.select();

    expect(subwayEdge.style("curve-style")).toBe("taxi");
    expect(subwayEdge.style("taxi-direction")).toBe("auto");
  });

  it("styles each element once when the canvas fills", () => {
    const cy = createGraph();
    const restyled = recordRestyles(cy);

    renderHook(() =>
      useGraphCanvas({
        cy,
        nodes,
        edges,
        outOfFocusNodesIds: EMPTY,
        outOfFocusEdgesIds: EMPTY,
        styles: {},
        layout: "F_COSE",
      }),
    );

    expect(restyled.toSorted()).toStrictEqual(["e", "v", "w"]);
  });
});

describe("out-of-focus style", () => {
  /** Draws `v` red and `e` green and 5 wide, so a fade that changes their colors or width shows. */
  const styles = {
    "node[type]": { "background-color": "#ff0000", "border-color": "#ff0000" },
    "edge[type]": {
      "line-color": "#00ff00",
      "target-arrow-color": "#00ff00",
      width: 5,
      label: "data(type)",
    },
  };

  function renderFocus(outOfFocus: { nodes: string[]; edges: string[] }) {
    const cy = createGraph();
    const { rerender } = renderHook(
      ({ nodeIds, edgeIds }) =>
        useGraphCanvas({
          cy,
          nodes,
          edges,
          outOfFocusNodesIds: nodeIds,
          outOfFocusEdgesIds: edgeIds,
          styles,
          layout: "F_COSE",
        }),
      {
        initialProps: {
          nodeIds: new Set(outOfFocus.nodes),
          edgeIds: new Set(outOfFocus.edges),
        },
      },
    );
    return {
      cy,
      setOutOfFocus(next: { nodes: string[]; edges: string[] }) {
        rerender({
          nodeIds: new Set(next.nodes),
          edgeIds: new Set(next.edges),
        });
      },
    };
  }

  function lookOfNode(cy: cytoscape.Core, id: string) {
    const element = cy.$id(id);
    return {
      opacity: element.style("opacity"),
      label: element.style("label"),
      background: element.style("background-color"),
      border: element.style("border-color"),
    };
  }

  function lookOfEdge(cy: cytoscape.Core, id: string) {
    const element = cy.$id(id);
    return {
      opacity: element.style("opacity"),
      label: element.style("label"),
      line: element.style("line-color"),
      arrow: element.style("target-arrow-color"),
      width: element.style("width"),
    };
  }

  it("fades a node in its own colors and hides its label", () => {
    const { cy } = renderFocus({ nodes: ["v"], edges: [] });

    expect({
      faded: lookOfNode(cy, "v"),
      inFocus: lookOfNode(cy, "w"),
    }).toStrictEqual({
      faded: {
        opacity: "0.18",
        label: "",
        background: "rgb(255,0,0)",
        border: "rgb(255,0,0)",
      },
      inFocus: {
        opacity: "1",
        label: "w",
        background: "rgb(255,0,0)",
        border: "rgb(255,0,0)",
      },
    });
  });

  it("fades an edge in its own colors and width and hides its label", () => {
    const { cy } = renderFocus({ nodes: [], edges: ["e"] });

    expect(lookOfEdge(cy, "e")).toStrictEqual({
      opacity: "0.12",
      label: "",
      line: "rgb(0,255,0)",
      arrow: "rgb(0,255,0)",
      width: "5px",
    });
  });

  it("transitions only opacity, over 150 ms with an ease-out, in and out of focus", () => {
    const { cy } = renderFocus({ nodes: ["v"], edges: ["e"] });
    const transitionOf = (id: string) => ({
      property: cy.$id(id).style("transition-property"),
      duration: cy.$id(id).style("transition-duration"),
      easing: cy.$id(id).style("transition-timing-function"),
    });
    const fade = { property: "opacity", duration: "150ms", easing: "ease-out" };

    expect({
      fadedNode: transitionOf("v"),
      node: transitionOf("w"),
      fadedEdge: transitionOf("e"),
    }).toStrictEqual({ fadedNode: fade, node: fade, fadedEdge: fade });
  });

  it("animates the fade out of focus and back", async () => {
    const { cy, setOutOfFocus } = renderFocus({ nodes: [], edges: [] });
    const opacities = () => ({
      v: Number(cy.$id("v").style("opacity")).toFixed(2),
      e: Number(cy.$id("e").style("opacity")).toFixed(2),
    });

    // Cytoscape transitions from a style it has applied, as it has once the canvas draws.
    const drawn = opacities();
    setOutOfFocus({ nodes: ["v"], edges: ["e"] });
    const fadeOutStart = opacities();
    await vi.waitFor(() =>
      expect(opacities()).toStrictEqual({ v: "0.18", e: "0.12" }),
    );
    setOutOfFocus({ nodes: [], edges: [] });
    const fadeInStart = opacities();
    await vi.waitFor(() =>
      expect(opacities()).toStrictEqual({ v: "1.00", e: "1.00" }),
    );

    expect({ drawn, fadeOutStart, fadeInStart }).toStrictEqual({
      drawn: { v: "1.00", e: "1.00" },
      fadeOutStart: { v: "1.00", e: "1.00" },
      fadeInStart: { v: "0.18", e: "0.12" },
    });
  });

  it("applies a restyle, such as a new color, at once and leaves the opacity alone", () => {
    const cy = createGraph();
    const { rerender } = renderHook(
      ({ color }) =>
        useGraphCanvas({
          cy,
          nodes,
          edges,
          outOfFocusNodesIds: new Set(["v"]),
          outOfFocusEdgesIds: EMPTY,
          styles: { "node[type]": { "background-color": color } },
          layout: "F_COSE",
        }),
      { initialProps: { color: "#ff0000" } },
    );
    const look = (id: string) => ({
      color: cy.$id(id).style("background-color"),
      opacity: cy.$id(id).style("opacity"),
    });
    const drawn = { v: look("v"), w: look("w") };

    rerender({ color: "#0000ff" });

    expect({ drawn, restyled: { v: look("v"), w: look("w") } }).toStrictEqual({
      drawn: {
        v: { color: "rgb(255,0,0)", opacity: "0.18" },
        w: { color: "rgb(255,0,0)", opacity: "1" },
      },
      restyled: {
        v: { color: "rgb(0,0,255)", opacity: "0.18" },
        w: { color: "rgb(0,0,255)", opacity: "1" },
      },
    });
  });
});
