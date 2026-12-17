// @vitest-environment happy-dom
import type cytoscape from "cytoscape";

import { act } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

import type { LayoutName } from "@/core/graphLayout";

import { renderHookWithState } from "@/utils/testing";
import { createFakeLayoutTransport } from "@/utils/testing/layoutTesting";

import type {
  ExpandBehavior,
  GraphEdge,
  GraphNode,
  Selection,
} from "../Graph.model";
import type { BadgeRenderer } from "./canvasBadges";

import useUpdateLayout from "../hooks/useRunLayout";
import { LayoutRunner } from "../layout/LayoutRunner";
import { seedViewportSize } from "../layout/seedViewportSize";
import { GraphCanvas } from "./GraphCanvas";
import { createGraph, edge, node, stubBadgeLayer } from "./testing";
import { useGraphCanvas } from "./useGraphCanvas";

type WiringProps = Selection & {
  nodes: GraphNode[];
  edges: GraphEdge[];
  disableSelectionEvents?: boolean;
  layout?: LayoutName;
  expandBehavior?: ExpandBehavior;
  getNodeBadges?: BadgeRenderer;
};

/** Wires the canvas hooks in the order `Graph` calls them, and counts its renders. */
function renderWiring(initial: WiringProps) {
  const cy = createGraph();
  const badgeLayer = stubBadgeLayer(cy);
  // The zoom range `Graph` builds Cytoscape with, where zoom 1 draws badges.
  cy.minZoom(0.01);
  cy.maxZoom(5);
  seedViewportSize(cy, { width: 800, height: 600 });
  const { createTransport, transports } = createFakeLayoutTransport();
  const runner = new LayoutRunner({
    cy,
    createTransport,
    onStatusChange: () => {},
  });
  let props = initial;
  let renders = 0;
  const { rerender, unmount } = renderHookWithState(() => {
    renders += 1;
    const {
      nodes,
      edges,
      disableSelectionEvents = false,
      layout = "F_COSE",
      expandBehavior,
      getNodeBadges,
      ...selection
    } = props;
    const canvas = useGraphCanvas({
      cy,
      nodes,
      edges,
      outOfFocusNodesIds: EMPTY,
      outOfFocusEdgesIds: EMPTY,
      ...selection,
      autounselectify: false,
      disableSelectionEvents,
      getNodeBadges,
      layout,
    });
    useUpdateLayout({
      cy,
      runner,
      layout,
      additionalLayoutsConfig: LAYOUTS_CONFIG,
      useAnimation: false,
      onStructureChange: canvas.onStructureChange,
      expandBehavior,
    });
  });
  return {
    cy,
    badgeLayer,
    unmount,
    /** Layout runs started so far. */
    layoutRuns: () => transports.flatMap(t => t.commands).length,
    /** Answers the latest layout run with each node `spacing` apart, and lets it apply. */
    async finishLastRun(spacing: number) {
      const transport = transports.at(-1);
      const command = transport?.commands.at(-1);
      if (!transport || command?.type !== "run") {
        throw new Error("No layout run to finish.");
      }
      const positions = new Float64Array(2 * command.request.nodeIds.length);
      command.request.nodeIds.forEach((_, i) => {
        positions[2 * i] = i * spacing;
        positions[2 * i + 1] = i * spacing;
      });
      transport.handlers.onEvent({
        type: "done",
        runId: command.runId,
        positions,
      });
      await settle();
    },
    renders: () => renders,
    update(next: Partial<WiringProps>) {
      props = { ...props, ...next };
      rerender();
    },
  };
}

const EMPTY = new Set<string>();
const LAYOUTS_CONFIG = {};

function selectedIds(cy: cytoscape.Core) {
  return cy
    .$(":selected")
    .map(element => element.id())
    .toSorted();
}

/** Lets the debounced selection callbacks fire. */
async function settle() {
  await act(() => new Promise(resolve => setTimeout(resolve, 0)));
}

const nodes = [node("a"), node("b"), node("c")];
const edges = [edge("ab", "a", "b"), edge("bc", "b", "c")];

beforeEach(() => {
  vi.useRealTimers();
});

describe("canvas wiring: selection", () => {
  test("selects the nodes and edges the props name", () => {
    const { cy, update } = renderWiring({ nodes, edges });

    update({ selectedNodesIds: ["a"], selectedEdgesIds: new Set(["bc"]) });

    expect(selectedIds(cy)).toStrictEqual(["a", "bc"]);
  });

  test("unselects what the props drop", () => {
    const { cy, update } = renderWiring({
      nodes,
      edges,
      selectedNodesIds: ["a", "b"],
    });

    update({ selectedNodesIds: ["b"] });

    expect(selectedIds(cy)).toStrictEqual(["b"]);
  });

  test("reports a selection made on the canvas", async () => {
    const onSelectedNodesIdsChange = vi.fn();
    const onSelectedElementIdsChange = vi.fn();
    const { cy } = renderWiring({
      nodes,
      edges,
      onSelectedNodesIdsChange,
      onSelectedElementIdsChange,
    });

    cy.$id("b").select();
    await settle();

    expect({
      nodes: onSelectedNodesIdsChange.mock.calls,
      elements: onSelectedElementIdsChange.mock.calls,
    }).toStrictEqual({
      nodes: [[["b"]]],
      elements: [
        [
          {
            nodeIds: new Set(["b"]),
            edgeIds: new Set(),
            groupIds: new Set(),
          },
        ],
      ],
    });
  });

  test("reports an edge selected on the canvas", async () => {
    const onSelectedEdgesIdsChange = vi.fn();
    const { cy } = renderWiring({ nodes, edges, onSelectedEdgesIdsChange });

    cy.$id("ab").select();
    await settle();

    expect(onSelectedEdgesIdsChange.mock.calls).toStrictEqual([[["ab"]]]);
  });

  test("doesn't echo a selection the props made", async () => {
    const onSelectedNodesIdsChange = vi.fn();
    const onSelectedElementIdsChange = vi.fn();
    const { update } = renderWiring({
      nodes,
      edges,
      onSelectedNodesIdsChange,
      onSelectedElementIdsChange,
    });

    update({ selectedNodesIds: ["a"] });
    await settle();

    expect({
      nodes: onSelectedNodesIdsChange.mock.calls,
      elements: onSelectedElementIdsChange.mock.calls,
    }).toStrictEqual({ nodes: [], elements: [] });
  });

  test("keeps the selection when the data of the selected node changes", () => {
    const { cy, update } = renderWiring({
      nodes,
      edges,
      selectedNodesIds: ["a"],
    });

    update({ nodes: [node("a", { label: "A" }), node("b"), node("c")] });

    expect({
      selected: selectedIds(cy),
      label: cy.$id("a").data("label"),
    }).toStrictEqual({ selected: ["a"], label: "A" });
  });

  test("keeps the selection when other nodes are added and removed", () => {
    const { cy, update } = renderWiring({
      nodes,
      edges,
      selectedNodesIds: ["a"],
    });

    update({
      nodes: [node("a"), node("b"), node("d")],
      edges: [edge("ab", "a", "b")],
    });

    expect(selectedIds(cy)).toStrictEqual(["a"]);
  });

  test("selects a node the same update adds", () => {
    const { cy, update } = renderWiring({ nodes, edges });

    update({ nodes: [...nodes, node("d")], selectedNodesIds: ["d"] });

    expect(selectedIds(cy)).toStrictEqual(["d"]);
  });

  test("keeps the canvas unselectable by the user when selection events are off", () => {
    const { cy, update } = renderWiring({
      nodes,
      edges,
      disableSelectionEvents: true,
    });
    cy.autounselectify(true);

    update({ selectedNodesIds: ["a"] });

    expect({
      selected: selectedIds(cy),
      autounselectify: cy.autounselectify(),
    }).toStrictEqual({ selected: ["a"], autounselectify: true });
  });

  test("selects a group's visible children and reports both", async () => {
    const onSelectedGroupsIdsChange = vi.fn();
    const { cy } = renderWiring({
      nodes: [
        node("g", { __isGroupNode: true }),
        node("a", { parent: "g" }),
        node("b", { parent: "g" }),
      ],
      edges: [],
      onSelectedGroupsIdsChange,
    });

    cy.$id("g").select();
    await settle();

    expect({
      selected: selectedIds(cy),
      calls: onSelectedGroupsIdsChange.mock.calls,
    }).toStrictEqual({
      selected: ["a", "b", "g"],
      calls: [[["g"], ["a", "b"]]],
    });
  });
});

describe("canvas wiring: structure changes", () => {
  test("runs the layout once when the first elements arrive", () => {
    const { layoutRuns, update } = renderWiring({ nodes: [], edges: [] });

    update({ nodes, edges });

    expect(layoutRuns()).toBe(1);
  });

  test("runs the layout once for each update that adds or removes an element", () => {
    const { layoutRuns, update } = renderWiring({ nodes, edges });
    const initial = layoutRuns();

    update({ nodes: [...nodes, node("d")] });
    update({ edges: [edge("ab", "a", "b")] });

    expect({ initial, later: layoutRuns() }).toStrictEqual({
      initial: 1,
      later: 3,
    });
  });

  test("doesn't run the layout for an update that only changes data", () => {
    const { layoutRuns, update } = renderWiring({ nodes, edges });

    update({ nodes: [node("a", { label: "A" }), node("b"), node("c")] });

    expect(layoutRuns()).toBe(1);
  });

  test("renders once for an update that adds an element", () => {
    const { renders, update } = renderWiring({ nodes, edges });
    const before = renders();

    update({ nodes: [...nodes, node("d")] });

    expect(renders() - before).toBe(1);
  });

  test("runs the layout once for an update that changes the graph and the layout", () => {
    const { layoutRuns, update } = renderWiring({ nodes, edges });

    update({ nodes: [...nodes, node("d")], layout: "DAGRE_TB" });

    expect(layoutRuns()).toBe(2);
  });

  test("keeps the camera for an update that changes the graph and the layout under expand behavior", async () => {
    const { cy, update, finishLastRun } = renderWiring({
      nodes,
      edges,
      expandBehavior: { knownNodeIds: new Set(), highlight: false },
    });
    await finishLastRun(100);
    const camera = { zoom: cy.zoom(), pan: cy.pan() };

    update({
      nodes: [...nodes, node("d")],
      edges: [...edges, edge("ad", "a", "d")],
      layout: "DAGRE_TB",
    });
    await finishLastRun(1000);

    expect({ zoom: cy.zoom(), pan: cy.pan() }).toStrictEqual(camera);
  });

  test("fits the camera when the first elements arrive with a new layout under expand behavior", async () => {
    const { cy, update, finishLastRun } = renderWiring({
      nodes: [],
      edges: [],
      expandBehavior: { knownNodeIds: new Set(), highlight: false },
    });
    const camera = { zoom: cy.zoom(), pan: cy.pan() };

    update({ nodes, edges, layout: "DAGRE_TB" });
    await finishLastRun(1000);

    expect({ zoom: cy.zoom(), pan: cy.pan() }).not.toStrictEqual(camera);
  });
});

describe("canvas wiring: badges", () => {
  function drawnIds(getNodeBadges: {
    mock: { calls: Parameters<BadgeRenderer>[] };
  }) {
    return getNodeBadges.mock.calls.map(([data]) => data.id);
  }

  test("draws the badges of each node once the canvas fills", () => {
    const getNodeBadges = vi.fn<BadgeRenderer>(() => []);

    const { badgeLayer } = renderWiring({ nodes, edges, getNodeBadges });

    expect({
      drawn: drawnIds(getNodeBadges),
      clears: badgeLayer.clears(),
    }).toStrictEqual({ drawn: ["a", "b", "c"], clears: 1 });
  });

  test("draws again on each Cytoscape render", () => {
    const getNodeBadges = vi.fn<BadgeRenderer>(() => []);
    const { cy } = renderWiring({ nodes, edges, getNodeBadges });
    getNodeBadges.mockClear();

    cy.emit("render");

    expect(drawnIds(getNodeBadges)).toStrictEqual(["a", "b", "c"]);
  });

  test("draws with a new renderer at once, and stops calling the old one", () => {
    const first = vi.fn<BadgeRenderer>(() => []);
    const second = vi.fn<BadgeRenderer>(() => []);
    const { cy, update } = renderWiring({
      nodes,
      edges,
      getNodeBadges: first,
    });
    first.mockClear();

    update({ getNodeBadges: second });
    cy.emit("render");

    expect({
      first: drawnIds(first),
      second: drawnIds(second),
    }).toStrictEqual({ first: [], second: ["a", "b", "c", "a", "b", "c"] });
  });

  test("creates one badge layer for an instance the canvas attaches to again", () => {
    const cy = createGraph();
    const badgeLayer = stubBadgeLayer(cy);
    // The zoom range `Graph` builds Cytoscape with, where zoom 1 draws badges.
    cy.minZoom(0.01);
    cy.maxZoom(5);
    const canvas = new GraphCanvas();
    canvas.setBadgeRenderer(() => []);

    canvas.attach(cy)();
    canvas.attach(cy);

    expect(badgeLayer.layers()).toBe(1);
  });

  test("styles a new Cytoscape instance and draws on its own badge layer", () => {
    const canvas = new GraphCanvas();
    canvas.setStylesheet([{ selector: "node", style: { width: 50 } }]);
    canvas.setBadgeRenderer(() => []);
    canvas.update({
      nodes,
      edges,
      outOfFocusNodesIds: EMPTY,
      outOfFocusEdgesIds: EMPTY,
    });
    const first = createGraph();
    const firstLayer = stubBadgeLayer(first);
    canvas.attach(first)();
    const next = createGraph();
    const nextLayer = stubBadgeLayer(next);

    canvas.attach(next);

    expect({
      width: next.$id("a").style("width"),
      layers: [firstLayer.layers(), nextLayer.layers()],
      clears: [firstLayer.clears(), nextLayer.clears()],
    }).toStrictEqual({ width: "50px", layers: [1, 1], clears: [1, 1] });
  });

  test("stops drawing once the renderer is gone or the graph unmounts", () => {
    const getNodeBadges = vi.fn<BadgeRenderer>(() => []);
    const { cy, update, unmount } = renderWiring({
      nodes,
      edges,
      getNodeBadges,
    });
    getNodeBadges.mockClear();

    update({ getNodeBadges: undefined });
    cy.emit("render");
    const afterRemoval = drawnIds(getNodeBadges);
    update({ getNodeBadges });
    getNodeBadges.mockClear();
    unmount();
    cy.emit("render");

    expect({
      afterRemoval,
      afterUnmount: drawnIds(getNodeBadges),
    }).toStrictEqual({ afterRemoval: [], afterUnmount: [] });
  });
});
