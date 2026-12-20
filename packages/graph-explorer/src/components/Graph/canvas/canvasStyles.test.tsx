// @vitest-environment happy-dom

import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";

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

  it("draws nothing over a pressed node, so its selection shows only behind it", () => {
    const { cy } = renderStyled({ styles: {}, layout: "F_COSE" });
    const pressed = cy.getElementById("v");

    pressed.activate();

    expect(pressed.style("overlay-opacity")).toBe("0");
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
