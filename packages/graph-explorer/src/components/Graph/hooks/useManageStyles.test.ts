// @vitest-environment happy-dom

import { renderHook } from "@testing-library/react";
import cytoscape from "cytoscape";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";

import { createVertexType } from "@/core";

import useManageStyles, {
  type StaleTypes,
  type StyleSubscriber,
} from "./useManageStyles";

function createGraph() {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    elements: [{ group: "nodes", data: { id: "v", type: "A" } }],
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
