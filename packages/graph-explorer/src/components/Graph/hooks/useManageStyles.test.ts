// @vitest-environment happy-dom

import { renderHook } from "@testing-library/react";
import cytoscape from "cytoscape";
import { describe, expect, it, onTestFinished } from "vite-plus/test";

import { recordRestyles } from "../canvas/testing";
import useManageStyles from "./useManageStyles";

/** Nodes `v` of type A and `w` of type B, joined by edge `e` of type A. */
function createTypedGraph() {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    elements: [
      { group: "nodes", data: { id: "v", type: "A" } },
      { group: "nodes", data: { id: "w", type: "B" } },
      {
        group: "edges",
        data: { id: "e", type: "A", source: "v", target: "w" },
      },
    ],
  });
  onTestFinished(() => cy.destroy());
  return cy;
}

describe("useManageStyles", () => {
  it("restyles every element once when the stylesheet changes", () => {
    const cy = createTypedGraph();
    const { rerender } = renderHook(
      ({ styles }) => useManageStyles({ cy, styles, layout: "F_COSE" }),
      { initialProps: { styles: {} } },
    );
    const restyled = recordRestyles(cy);

    rerender({ styles: {} });

    expect(restyled.toSorted()).toStrictEqual(["e", "v", "w"]);
  });

  it("keeps the stylesheet when switching between non-Subway layouts", () => {
    const cy = createTypedGraph();
    const styles = {};
    const { rerender } = renderHook(
      ({ layout }) => useManageStyles({ cy, styles, layout }),
      { initialProps: { layout: "F_COSE" } },
    );
    const restyled = recordRestyles(cy);

    rerender({ layout: "CONCENTRIC" });

    expect(restyled).toStrictEqual([]);
  });

  it("rebuilds the stylesheet once when switching to a Subway layout", () => {
    const cy = createTypedGraph();
    const styles = {};
    const { rerender } = renderHook(
      ({ layout }) => useManageStyles({ cy, styles, layout }),
      { initialProps: { layout: "F_COSE" } },
    );
    const restyled = recordRestyles(cy);

    rerender({ layout: "SUBWAY_LR" });

    expect(restyled.toSorted()).toStrictEqual(["e", "v", "w"]);
  });

  it("draws Subway edges as taxi edges that pick their own axis", () => {
    const cy = createTypedGraph();
    renderHook(() => useManageStyles({ cy, styles: {}, layout: "SUBWAY_TB" }));
    const edge = cy.getElementById("e");

    expect(edge.style("curve-style")).toBe("taxi");
    expect(edge.style("taxi-direction")).toBe("auto");

    edge.select();

    expect(edge.style("curve-style")).toBe("taxi");
    expect(edge.style("taxi-direction")).toBe("auto");
  });
});
