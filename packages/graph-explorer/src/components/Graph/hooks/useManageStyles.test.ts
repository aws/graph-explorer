// @vitest-environment happy-dom

import { renderHook } from "@testing-library/react";
import cytoscape from "cytoscape";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";

import { createVertexType } from "@/core";

import type { StaleTypes } from "../canvas/restyleTypes";

import { recordRestyles } from "../canvas/testing";
import useManageStyles, { type StyleSubscriber } from "./useManageStyles";

function createGraph() {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    elements: [{ group: "nodes", data: { id: "v", type: "A" } }],
  });
  onTestFinished(() => cy.destroy());
  return cy;
}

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
  it("restyles the canvas when its styles go stale", () => {
    const cy = createGraph();
    let color = "#ff0000";
    const styles = { "node[type]": { "background-color": () => color } };
    let onStale: (stale: StaleTypes) => void = () => {};
    const subscribeStyles: StyleSubscriber = callback => {
      onStale = callback;
      return () => {};
    };

    renderHook(() =>
      useManageStyles({ cy, styles, layout: "F_COSE", subscribeStyles }),
    );
    expect(cy.getElementById("v").style("background-color")).toBe(
      "rgb(255,0,0)",
    );

    color = "#0000ff";
    onStale({
      vertexTypes: new Set([createVertexType("A")]),
      edgeTypes: new Set(),
    });

    expect(cy.getElementById("v").style("background-color")).toBe(
      "rgb(0,0,255)",
    );
  });

  it("restyles only the elements of the stale types", () => {
    const cy = createTypedGraph();
    let onStale: (stale: StaleTypes) => void = () => {};
    const subscribeStyles: StyleSubscriber = callback => {
      onStale = callback;
      return () => {};
    };
    renderHook(() =>
      useManageStyles({ cy, styles: {}, layout: "F_COSE", subscribeStyles }),
    );
    const restyled = recordRestyles(cy);

    onStale({
      vertexTypes: new Set([createVertexType("A")]),
      edgeTypes: new Set(),
    });

    expect(restyled).toStrictEqual(["v"]);
  });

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

  it("unsubscribes when unmounted", () => {
    const cy = createGraph();
    const unsubscribe = vi.fn();

    const { unmount } = renderHook(() =>
      useManageStyles({
        cy,
        styles: {},
        layout: "F_COSE",
        subscribeStyles: () => unsubscribe,
      }),
    );
    unmount();

    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("tells the subscriber which types the canvas draws", () => {
    const cy = createGraph();
    let drawnTypes: () => ReadonlySet<string> = () => new Set();
    const subscribeStyles: StyleSubscriber = (_onStale, callback) => {
      drawnTypes = callback;
      return () => {};
    };

    renderHook(() =>
      useManageStyles({ cy, styles: {}, layout: "F_COSE", subscribeStyles }),
    );

    expect(drawnTypes()).toStrictEqual(new Set(["A"]));
  });
});
