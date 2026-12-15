// @vitest-environment happy-dom
import cytoscape from "cytoscape";
import { describe, expect, onTestFinished, test, vi } from "vite-plus/test";

import type { LayoutName } from "@/core/graphLayout";

import { renderHookWithState } from "@/utils/testing";

import type { ExpandBehavior } from "../Graph.model";
import type { LayoutsConfig } from "../helpers/layout";

import { REVEAL_PADDING } from "../expand/camera";
import useUpdateLayout from "./useRunLayout";

type Point = { x: number; y: number };

function reduceMotion(reduce: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(query => ({
    matches: reduce,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function edge(source: string, target: string) {
  return {
    group: "edges" as const,
    data: { id: `${source}->${target}`, source, target },
  };
}

function node(id: string, at: Point = { x: 0, y: 0 }) {
  return { group: "nodes" as const, data: { id }, position: at };
}

/** A headless canvas of 40 by 40 nodes on an 800 by 600 screen, with reduced motion. */
function canvas(nodeIds: string[], edges: [string, string][]) {
  reduceMotion(true);
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    layout: { name: "preset", fit: false },
    style: [{ selector: "node", style: { width: 40, height: 40 } }],
    elements: [
      ...nodeIds.map((id, i) => node(id, { x: i * 100, y: 0 })),
      ...edges.map(([s, t]) => edge(s, t)),
    ],
  });
  onTestFinished(() => cy.destroy());
  vi.spyOn(cy, "width").mockReturnValue(800);
  vi.spyOn(cy, "height").mockReturnValue(600);
  return cy;
}

/** Runs the layout hook on `cy`; `update` reruns it the way a graph change does, `changeLayout` as a new Layout does. */
function renderLayout(
  cy: cytoscape.Core,
  expandBehavior?: ExpandBehavior,
  {
    initialLayout = "CONCENTRIC",
    useAnimation = false,
    additionalLayoutsConfig = {},
  }: {
    initialLayout?: LayoutName;
    useAnimation?: boolean;
    additionalLayoutsConfig?: LayoutsConfig;
  } = {},
) {
  let version = 1;
  let layout = initialLayout;
  const { rerender } = renderHookWithState(() =>
    useUpdateLayout({
      cy,
      layout,
      useAnimation,
      additionalLayoutsConfig,
      graphStructureVersion: version,
      mounted: true,
      expandBehavior,
    }),
  );
  return {
    update() {
      version += 1;
      rerender();
    },
    changeLayout(next: LayoutName) {
      layout = next;
      rerender();
    },
  };
}

function ringed(cy: cytoscape.Core) {
  return cy
    .nodes()
    .filter(n => Number(n.style("underlay-opacity")) === 0.5)
    .map(n => n.id())
    .toSorted();
}

function expandBehavior(highlight = true): ExpandBehavior {
  return { knownNodeIds: new Set(), highlight };
}

/** Adds `f1` and `f2` to the expanded node `a`, and links `f1` to `b`. */
function expandA(cy: cytoscape.Core) {
  cy.add([
    node("f1"),
    node("f2"),
    edge("a", "f1"),
    edge("a", "f2"),
    edge("b", "f1"),
  ]);
}

describe("useUpdateLayout", () => {
  test("rings the nodes an expand adds and the old nodes that gained an edge, but not the expanded node", () => {
    const cy = canvas(["a", "b"], [["a", "b"]]);
    const { update } = renderLayout(cy, expandBehavior());

    expandA(cy);
    update();

    expect(ringed(cy)).toStrictEqual(["b", "f1", "f2"]);
  });

  test("rings nothing when a filter shows known nodes again", () => {
    const cy = canvas(
      ["a", "b", "c"],
      [
        ["a", "b"],
        ["a", "c"],
      ],
    );
    const { update } = renderLayout(cy, expandBehavior());

    cy.getElementById("c").remove();
    update();
    cy.add([node("c"), edge("a", "c")]);
    update();

    expect(ringed(cy)).toStrictEqual([]);
  });

  test("rings nothing when highlight is off", () => {
    const cy = canvas(["a", "b"], [["a", "b"]]);
    const { update } = renderLayout(cy, expandBehavior(false));

    expandA(cy);
    update();

    expect(ringed(cy)).toStrictEqual([]);
  });

  test("remembers every node it has shown", () => {
    const cy = canvas(["a", "b", "c"], [["a", "b"]]);
    const behavior = expandBehavior();

    renderLayout(cy, behavior);

    expect(behavior.knownNodeIds).toStrictEqual(new Set(["a", "b", "c"]));
  });

  test("brings what an expand adds on screen without zooming in", () => {
    const cy = canvas(["a", "b"], [["a", "b"]]);
    const { update } = renderLayout(cy, expandBehavior());
    cy.viewport({ zoom: 1, pan: { x: -5000, y: -5000 } });

    expandA(cy);
    update();

    const inside = ["a", "f1", "f2"].every(id => {
      const p = cy.getElementById(id).renderedPosition();
      return (
        p.x >= REVEAL_PADDING &&
        p.x <= 800 - REVEAL_PADDING &&
        p.y >= REVEAL_PADDING &&
        p.y <= 600 - REVEAL_PADDING
      );
    });
    expect(inside).toBe(true);
    expect(cy.zoom()).toBeLessThanOrEqual(1);
  });

  test("brings an old node an expand links on screen", () => {
    const cy = canvas(["a", "b"], [["a", "b"]]);
    cy.getElementById("b").position({ x: 1500, y: 0 });
    const { update } = renderLayout(cy, expandBehavior(), {
      initialLayout: "DAGRE_TB",
      additionalLayoutsConfig: {
        DAGRE_TB: {
          name: "preset",
          positions: {
            a: { x: 0, y: 0 },
            b: { x: 1500, y: 0 },
            f1: { x: 0, y: 100 },
            f2: { x: 100, y: 100 },
          },
        },
      },
    });
    cy.viewport({ zoom: 1, pan: { x: 400, y: 300 } });

    expandA(cy);
    update();

    const b = cy.getElementById("b").renderedPosition();
    expect(b.x).toBeLessThanOrEqual(800 - REVEAL_PADDING);
    expect(b.x).toBeGreaterThanOrEqual(REVEAL_PADDING);
  });

  test("moves the camera as an expand's layout starts, to where its nodes will land", async () => {
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
    });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const cy = canvas(["a", "b"], [["a", "b"]]);
    const positions = {
      a: { x: 0, y: 0 },
      b: { x: 100, y: 0 },
      f1: { x: 3000, y: 3000 },
      f2: { x: 3100, y: 3000 },
    };
    const { update } = renderLayout(cy, expandBehavior(), {
      initialLayout: "DAGRE_TB",
      useAnimation: true,
      additionalLayoutsConfig: {
        DAGRE_TB: {
          name: "preset",
          animationDuration: 1000,
          positions,
        },
      },
    });
    await vi.advanceTimersByTimeAsync(2000);
    cy.viewport({ zoom: 1, pan: { x: 0, y: 0 } });

    expandA(cy);
    update();
    const atStart = { zoom: cy.zoom(), pan: { ...cy.pan() } };
    await vi.advanceTimersByTimeAsync(2000);

    expect({ zoom: cy.zoom(), pan: cy.pan() }).toStrictEqual(atStart);
    const inside = ["f1", "f2"].every(id => {
      const p = cy.getElementById(id).renderedPosition();
      return (
        p.x >= REVEAL_PADDING &&
        p.x <= 800 - REVEAL_PADDING &&
        p.y >= REVEAL_PADDING &&
        p.y <= 600 - REVEAL_PADDING
      );
    });
    expect(inside).toBe(true);
  });

  test("starts an expand's new nodes on the expanded node", () => {
    const cy = canvas(["a", "b"], [["a", "b"]]);
    const { update } = renderLayout(cy, expandBehavior(), {
      useAnimation: true,
      additionalLayoutsConfig: {
        CONCENTRIC: { name: "preset", animationDuration: 1000 },
      },
    });

    expandA(cy);
    update();

    const a = cy.getElementById("a").position();
    expect(cy.getElementById("f1").position()).toStrictEqual(a);
    expect(cy.getElementById("f2").position()).toStrictEqual(a);
  });

  test("keeps the camera still when what an expand adds is on screen", () => {
    const cy = canvas(["a", "b"], [["a", "b"]]);
    const { update } = renderLayout(cy, expandBehavior());
    cy.viewport({ zoom: 0.05, pan: { x: 400, y: 300 } });

    expandA(cy);
    update();

    expect({ zoom: cy.zoom(), pan: cy.pan() }).toStrictEqual({
      zoom: 0.05,
      pan: { x: 400, y: 300 },
    });
  });

  test("keeps the camera still when a filter shows known nodes again", () => {
    const cy = canvas(
      ["a", "b", "c"],
      [
        ["a", "b"],
        ["a", "c"],
      ],
    );
    const { update } = renderLayout(cy, expandBehavior());
    cy.getElementById("c").remove();
    update();
    cy.viewport({ zoom: 1, pan: { x: -5000, y: -5000 } });

    cy.add([node("c"), edge("a", "c")]);
    update();

    expect({ zoom: cy.zoom(), pan: cy.pan() }).toStrictEqual({
      zoom: 1,
      pan: { x: -5000, y: -5000 },
    });
  });

  test("fits the whole graph after an expand without expand behavior", () => {
    const cy = canvas(["a", "b"], [["a", "b"]]);
    const { update } = renderLayout(cy);
    cy.viewport({ zoom: 0.05, pan: { x: 400, y: 300 } });

    expandA(cy);
    update();

    expect(cy.zoom()).not.toBe(0.05);
  });

  test("keeps the fit when the layout changes before an expand's layout ends", async () => {
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
    });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const cy = canvas(["a", "b"], [["a", "b"]]);
    const { update, changeLayout } = renderLayout(cy, expandBehavior(), {
      initialLayout: "DAGRE_TB",
      useAnimation: true,
      additionalLayoutsConfig: {
        DAGRE_TB: {
          name: "preset",
          animationDuration: 1000,
          positions: { f1: { x: 3000, y: 3000 }, f2: { x: 3100, y: 3000 } },
        },
        CONCENTRIC: { name: "preset", animationDuration: 100 },
      },
    });
    await vi.advanceTimersByTimeAsync(2000);
    cy.viewport({ zoom: 1, pan: { x: -5000, y: -5000 } });

    expandA(cy);
    update();
    changeLayout("CONCENTRIC");
    await vi.advanceTimersByTimeAsync(300);
    const fit = { zoom: cy.zoom(), pan: { ...cy.pan() } };
    await vi.advanceTimersByTimeAsync(2000);

    expect({ zoom: cy.zoom(), pan: cy.pan() }).toStrictEqual(fit);
  });
});
