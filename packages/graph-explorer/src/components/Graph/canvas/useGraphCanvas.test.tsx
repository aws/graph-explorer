// @vitest-environment happy-dom

import type cytoscape from "cytoscape";

import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { renderHookWithState } from "@/utils/testing";

import type { GraphEdge, GraphNode } from "../Graph.model";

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
    ...overrides,
  };
}

let props: UseGraphCanvasProps;

function renderCanvas() {
  return renderHookWithState(() => useGraphCanvas(props));
}

function elementIds(cy: cytoscape.Core) {
  return cy
    .elements()
    .map(element => element.id())
    .toSorted();
}

beforeEach(() => {
  props = createProps();
});

describe("useGraphCanvas", () => {
  it("returns 0 with no Cytoscape", () => {
    const { result } = renderCanvas();

    expect(result.current).toBe(0);
  });

  it("returns 1 once nodes arrive", () => {
    const cy = createGraph();
    props = createProps({ cy, nodes: [], edges: [] });
    const { result, rerender } = renderCanvas();

    props = createProps({ cy });
    rerender();

    expect(result.current).toBe(1);
  });

  it("keeps the version when only data or out-of-focus state changes", () => {
    const cy = createGraph();
    props = createProps({ cy });
    const { result, rerender } = renderCanvas();

    props = createProps({
      cy,
      nodes: createNodes("B"),
      outOfFocusNodesIds: new Set(["c"]),
    });
    rerender();

    expect({
      version: result.current,
      label: cy.$id("a").data("label"),
      cOutOfFocus: cy.$id("c").hasClass("out-of-focus"),
    }).toStrictEqual({ version: 1, label: "B", cOutOfFocus: true });
  });

  it("writes nothing more when StrictMode replays the effect", () => {
    const cy = createGraph();
    const added: string[] = [];
    cy.on("add", event => {
      const element: cytoscape.SingularElementArgument = event.target;
      added.push(element.id());
    });
    props = createProps({ cy });

    const { result } = renderHook(() => useGraphCanvas(props), {
      reactStrictMode: true,
    });

    expect({ version: result.current, added: added.toSorted() }).toStrictEqual({
      version: 1,
      added: ["a", "b", "c", "e1", "e2"],
    });
  });

  it("bumps the version when an id is removed", () => {
    const cy = createGraph();
    props = createProps({ cy });
    const { result, rerender } = renderCanvas();

    props = createProps({ cy, edges: createEdges().slice(0, 1) });
    rerender();

    expect(result.current).toBe(2);
  });

  it("fills a new Cytoscape instance and counts on from the last version", () => {
    props = createProps({ cy: createGraph() });
    const { result, rerender } = renderCanvas();
    const next = createGraph();

    props = createProps({ cy: next });
    rerender();

    expect({
      version: result.current,
      ids: elementIds(next),
    }).toStrictEqual({ version: 2, ids: ["a", "b", "c", "e1", "e2"] });
  });
});

/**
 * Graph View re-renders `Graph` with new arrays and sets on most renders. These
 * tests pin that such a render writes nothing to Cytoscape. Don't delete them
 * without confirming the canvas still skips equal renders.
 */
describe("backward compatibility: re-rendering with equal props", () => {
  it("restyles nothing and keeps the version", () => {
    const cy = createGraph();
    props = createProps({ cy });
    const { result, rerender } = renderCanvas();
    const restyled = recordRestyles(cy);

    props = createProps({ cy });
    rerender();

    expect({ version: result.current, restyled }).toStrictEqual({
      version: 1,
      restyled: [],
    });
  });
});
