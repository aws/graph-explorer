// @vitest-environment happy-dom

import type cytoscape from "cytoscape";

import { renderHook } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { renderHookWithState } from "@/utils/testing";

import type { GraphEdge, GraphNode } from "../Graph.model";
import type { StructureChange } from "./GraphCanvas";

import { createGraph, recordRestyles } from "./testing";
import { type UseGraphCanvasProps, useGraphCanvas } from "./useGraphCanvas";

function createNodes(label = "A"): GraphNode[] {
  const fields: Record<string, unknown> = { label };
  return ["a", "b", "c"].map(id => ({ data: { id, ...fields } }));
}

function createEdges(): GraphEdge[] {
  return [
    { data: { id: "e1", source: "a", target: "b" } },
    { data: { id: "e2", source: "b", target: "c" } },
  ];
}

function createProps(
  overrides: Partial<UseGraphCanvasProps> = {},
): UseGraphCanvasProps {
  return {
    nodes: createNodes(),
    edges: createEdges(),
    outOfFocusNodesIds: new Set(),
    outOfFocusEdgesIds: new Set(["e2"]),
    layout: "F_COSE",
    ...overrides,
  };
}

let props: UseGraphCanvasProps;
let changes: StructureChange[];

/** Renders the hook and records the structure changes its canvas reports. */
function useRecordedCanvas() {
  const canvas = useGraphCanvas(props);
  useLayoutEffect(
    () => canvas.onStructureChange(change => changes.push(change)),
    [canvas],
  );
  return canvas;
}

function renderCanvas() {
  return renderHookWithState(useRecordedCanvas);
}

function elementIds(cy: cytoscape.Core) {
  return cy
    .elements()
    .map(element => element.id())
    .toSorted();
}

const ALL_ADDED: StructureChange = {
  addedNodeIds: ["a", "b", "c"],
  addedEdgeIds: ["e1", "e2"],
  removedIds: [],
};

beforeEach(() => {
  props = createProps();
  changes = [];
});

describe("useGraphCanvas", () => {
  it("reports nothing with no Cytoscape", () => {
    renderCanvas();

    expect(changes).toStrictEqual([]);
  });

  it("reports the elements once nodes arrive", () => {
    const cy = createGraph();
    props = createProps({ cy, nodes: [], edges: [] });
    const { rerender } = renderCanvas();

    props = createProps({ cy });
    rerender();

    expect({ changes, ids: elementIds(cy) }).toStrictEqual({
      changes: [ALL_ADDED],
      ids: ["a", "b", "c", "e1", "e2"],
    });
  });

  it("fills Cytoscape once it arrives", () => {
    const { rerender } = renderCanvas();
    const cy = createGraph();

    props = createProps({ cy });
    rerender();

    expect({ changes, ids: elementIds(cy) }).toStrictEqual({
      changes: [ALL_ADDED],
      ids: ["a", "b", "c", "e1", "e2"],
    });
  });

  it("reports no change when only data or out-of-focus state changes", () => {
    const cy = createGraph();
    props = createProps({ cy });
    const { rerender } = renderCanvas();

    props = createProps({
      cy,
      nodes: createNodes("B"),
      outOfFocusNodesIds: new Set(["c"]),
    });
    rerender();

    expect({
      changes: changes.length,
      label: cy.$id("a").data("label"),
      cOutOfFocus: cy.$id("c").hasClass("out-of-focus"),
    }).toStrictEqual({ changes: 1, label: "B", cOutOfFocus: true });
  });

  it("writes nothing more when StrictMode replays the effect", () => {
    const cy = createGraph();
    const added: string[] = [];
    cy.on("add", event => {
      const element: cytoscape.SingularElementArgument = event.target;
      added.push(element.id());
    });
    props = createProps({ cy });

    renderHook(useRecordedCanvas, { reactStrictMode: true });

    expect({ changes, added: added.toSorted() }).toStrictEqual({
      changes: [ALL_ADDED],
      added: ["a", "b", "c", "e1", "e2"],
    });
  });

  it("reports an id the props remove", () => {
    const cy = createGraph();
    props = createProps({ cy });
    const { rerender } = renderCanvas();

    props = createProps({ cy, edges: createEdges().slice(0, 1) });
    rerender();

    expect(changes.at(-1)).toStrictEqual({
      addedNodeIds: [],
      addedEdgeIds: [],
      removedIds: ["e2"],
    });
  });

  it("fills a new Cytoscape instance from scratch", () => {
    props = createProps({ cy: createGraph() });
    const { rerender } = renderCanvas();
    const next = createGraph();

    props = createProps({ cy: next });
    rerender();

    expect({ changes, ids: elementIds(next) }).toStrictEqual({
      changes: [ALL_ADDED, ALL_ADDED],
      ids: ["a", "b", "c", "e1", "e2"],
    });
  });

  it("selects the ids the props name", () => {
    const cy = createGraph();
    props = createProps({ cy, selectedNodesIds: ["b"] });

    renderCanvas();

    expect(cy.$(":selected").map(element => element.id())).toStrictEqual(["b"]);
  });

  it("stops calling the event callbacks and the style subscriber once unmounted", () => {
    const cy = createGraph();
    const onNodeClick = vi.fn();
    const unsubscribe = vi.fn();
    props = createProps({
      cy,
      onNodeClick,
      subscribeStyles: () => unsubscribe,
    });
    const { unmount } = renderCanvas();

    unmount();
    cy.$id("a").emit("tap");

    expect({
      clicks: onNodeClick.mock.calls.length,
      unsubscribes: unsubscribe.mock.calls.length,
    }).toStrictEqual({ clicks: 0, unsubscribes: 1 });
  });
});

/**
 * Graph View re-renders `Graph` with new arrays and sets on most renders. These
 * tests pin that such a render writes nothing to Cytoscape. Don't delete them
 * without confirming the canvas still skips equal renders.
 */
describe("backward compatibility: re-rendering with equal props", () => {
  it("restyles nothing and reports no change", () => {
    const cy = createGraph();
    props = createProps({ cy });
    const { rerender } = renderCanvas();
    const restyled = recordRestyles(cy);

    props = createProps({ cy });
    rerender();

    expect({ changes: changes.length, restyled }).toStrictEqual({
      changes: 1,
      restyled: [],
    });
  });
});
