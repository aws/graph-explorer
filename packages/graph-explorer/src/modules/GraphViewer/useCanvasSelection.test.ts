// @vitest-environment happy-dom
import { act } from "@testing-library/react";
import { describe, expect, onTestFinished, test, vi } from "vite-plus/test";

import { createGraph, edge, node } from "@/components/Graph/canvas/testing";
import { useGraphCanvas } from "@/components/Graph/canvas/useGraphCanvas";
import {
  createRenderedEdgeId,
  createRenderedVertexId,
  defaultGraphViewLayout,
  getAppStore,
  graphViewLayoutAtom,
  useGraphViewSidebar,
} from "@/core";
import {
  createRandomEdgeId,
  createRandomVertexId,
  DbState,
  renderHookWithState,
} from "@/utils/testing";

import { useCanvasSelection } from "./useCanvasSelection";
import { useGraphSelection } from "./useGraphSelection";

function setup() {
  const cy = createGraph();
  const a = createRandomVertexId();
  const b = createRandomVertexId();
  const ab = createRandomEdgeId();
  const first = createRenderedVertexId(a);
  const second = createRenderedVertexId(b);
  const nodes = [node(first, { vertexId: a }), node(second, { vertexId: b })];
  const edges = [edge(createRenderedEdgeId(ab), first, second)];
  const expand = vi.fn();
  const { result, unmount } = renderHookWithState(
    () => {
      const selection = useCanvasSelection(expand);
      useGraphCanvas({
        cy,
        nodes,
        edges,
        ...selection,
        outOfFocusNodesIds: new Set(),
        outOfFocusEdgesIds: new Set(),
        layout: "F_COSE",
      });
      return { ...useGraphSelection(), sidebar: useGraphViewSidebar() };
    },
    new DbState().withGraphViewLayout({
      ...defaultGraphViewLayout,
      activeSidebarItem: null,
      detailsAutoOpenOnSelection: true,
    }),
  );

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  // The renderer emits tap before applying the selection. The canvas
  // then reports the select and unselect events in a single batch.
  function tap(id: string = first, additive = false) {
    const target = cy.$id(id);
    target.emit("tap");
    if (additive && target.selected()) {
      target.unselect();
      return;
    }
    if (!additive) cy.$(":selected").not(target).unselect();
    target.select();
  }
  function advance(ms: number) {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  }
  return { result, unmount, cy, a, b, ab, first, second, tap, advance, expand };
}

describe("Graph View canvas selection", () => {
  test("selects immediately but opens details only after a single click", () => {
    const { result, a, tap, advance } = setup();
    tap();
    advance(100);
    expect(result.current.graphSelection.vertices).toStrictEqual([a]);
    expect(result.current.sidebar.activeSidebarItem).toBeNull();
    advance(250);
    expect(result.current.sidebar.activeSidebarItem).toBe("details");
  });

  test.each([false, true])(
    "restores nodes and edges after expansion (additive selection: %s)",
    additive => {
      const { result, a, b, ab, first, tap, advance, expand } = setup();
      act(() =>
        result.current.replaceGraphSelection({ vertices: [b], edges: [ab] }),
      );
      tap(first, additive);
      advance(100);
      expect(result.current.graphSelection.isVertexSelected(a)).toBe(true);
      act(() => tap(first, additive));
      advance(400);
      expect(expand.mock.calls).toStrictEqual([[a]]);
      expect(result.current.graphSelection.vertices).toStrictEqual([b]);
      expect(result.current.graphSelection.edges).toStrictEqual([ab]);
      expect(result.current.sidebar.activeSidebarItem).toBeNull();
    },
  );

  test("handles two taps before the canvas reports the first selection", () => {
    const { result, a, tap, advance, expand } = setup();
    act(() => {
      tap();
      tap();
    });
    advance(400);
    expect(expand.mock.calls).toStrictEqual([[a]]);
    expect(result.current.graphSelection.vertices).toStrictEqual([]);
    expect(result.current.sidebar.activeSidebarItem).toBeNull();
  });

  test("starts a new window when the user clicks a different node", () => {
    const { result, b, tap, second, advance, expand } = setup();
    tap();
    advance(200);
    tap(second);
    advance(150);
    expect(result.current.graphSelection.vertices).toStrictEqual([b]);
    expect(result.current.sidebar.activeSidebarItem).toBeNull();
    advance(200);
    expect(result.current.sidebar.activeSidebarItem).toBe("details");
    expect(expand).not.toHaveBeenCalled();
  });

  test("doesn't open details after another view replaces the selection", () => {
    const { result, b, tap, advance } = setup();
    tap();
    advance(100);
    act(() =>
      result.current.replaceGraphSelection({
        vertices: [b],
        disableSideEffects: true,
      }),
    );
    advance(300);
    expect(result.current.graphSelection.vertices).toStrictEqual([b]);
    expect(result.current.sidebar.activeSidebarItem).toBeNull();
  });

  test("opens details immediately for a selection without a node tap", () => {
    const { result, cy, first, advance } = setup();
    cy.$id(first).select();
    advance(1);
    expect(result.current.sidebar.activeSidebarItem).toBe("details");
  });

  test("an edge click supersedes a tap on an already-selected node", () => {
    const { result, a, ab, tap, advance } = setup();
    act(() =>
      result.current.replaceGraphSelection({
        vertices: [a],
        disableSideEffects: true,
      }),
    );
    tap();
    advance(100);
    tap(createRenderedEdgeId(ab));
    advance(1);
    expect(result.current.graphSelection.edges).toStrictEqual([ab]);
    expect(result.current.sidebar.activeSidebarItem).toBe("details");
  });

  test("doesn't open details after the canvas unmounts", () => {
    const { tap, advance, unmount } = setup();
    tap();
    advance(100);
    unmount();
    advance(300);
    expect(getAppStore().get(graphViewLayoutAtom).activeSidebarItem).toBeNull();
  });
});
