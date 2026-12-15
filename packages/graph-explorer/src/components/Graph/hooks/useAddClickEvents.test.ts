// @vitest-environment happy-dom

import cytoscape from "cytoscape";
import { describe, expect, onTestFinished, test, vi } from "vite-plus/test";

import { renderHookWithState } from "@/utils/testing";

import useAddClickEvents, { type UseAddClickEvents } from "./useAddClickEvents";

type ElementCallbackName = Exclude<
  keyof UseAddClickEvents,
  "cy" | "onGraphClick" | "onGraphRightClick"
>;

function createGraph() {
  const cy = cytoscape({
    headless: true,
    elements: [
      { group: "nodes", data: { id: "a" } },
      { group: "nodes", data: { id: "b" } },
      { group: "nodes", data: { id: "group", __isGroupNode: true } },
      { group: "edges", data: { id: "edge", source: "a", target: "b" } },
    ],
  });
  onTestFinished(() => cy.destroy());
  return cy;
}

const elementEvents: Array<{
  callback: ElementCallbackName;
  event: string;
  target: string;
}> = [
  { callback: "onNodeClick", event: "tap", target: "a" },
  { callback: "onNodeMouseDown", event: "tapstart", target: "a" },
  { callback: "onNodeDoubleClick", event: "doubleTap", target: "a" },
  { callback: "onNodeRightClick", event: "cxttap", target: "a" },
  { callback: "onNodeMouseOver", event: "mouseover", target: "a" },
  { callback: "onNodeMouseOut", event: "mouseout", target: "a" },
  { callback: "onEdgeClick", event: "tap", target: "edge" },
  { callback: "onEdgeRightClick", event: "cxttap", target: "edge" },
  { callback: "onEdgeDoubleClick", event: "doubleTap", target: "edge" },
  { callback: "onEdgeMouseOver", event: "mouseover", target: "edge" },
  { callback: "onEdgeMouseOut", event: "mouseout", target: "edge" },
  { callback: "onGroupClick", event: "tap", target: "group" },
  { callback: "onGroupDoubleClick", event: "doubleTap", target: "group" },
];

describe("useAddClickEvents", () => {
  test.each(elementEvents)(
    "removes the $event listener for $callback on unmount",
    ({ callback, event, target }) => {
      const cy = createGraph();
      const handler = vi.fn();
      const { unmount } = renderHookWithState(() =>
        useAddClickEvents({ cy, [callback]: handler }),
      );

      cy.$id(target).emit(event);
      expect(handler).toHaveBeenCalledOnce();

      unmount();
      cy.$id(target).emit(event);

      expect(handler).toHaveBeenCalledOnce();
    },
  );

  test("calls only the latest onEdgeMouseOut after the callback changes", () => {
    const cy = createGraph();
    const first = vi.fn();
    const second = vi.fn();
    let onEdgeMouseOut = first;
    const { rerender } = renderHookWithState(() =>
      useAddClickEvents({ cy, onEdgeMouseOut }),
    );

    onEdgeMouseOut = second;
    rerender();
    cy.$id("edge").emit("mouseout");

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });
});
