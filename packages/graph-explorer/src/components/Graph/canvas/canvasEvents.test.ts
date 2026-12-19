import cytoscape from "cytoscape";
import { describe, expect, onTestFinished, test, vi } from "vite-plus/test";

import type { CanvasEventHandlers } from "./canvasEvents";

import { GraphCanvas } from "./GraphCanvas";

type ElementCallbackName = Exclude<
  keyof CanvasEventHandlers,
  "onGraphClick" | "onGraphRightClick"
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

describe("GraphCanvas events", () => {
  test.each(elementEvents)(
    "calls $callback on $event until detached",
    ({ callback, event, target }) => {
      const cy = createGraph();
      const handler = vi.fn();
      const canvas = new GraphCanvas();
      canvas.setHandlers({ [callback]: handler });
      const detach = canvas.attach(cy);

      cy.$id(target).emit(event);
      expect(handler).toHaveBeenCalledOnce();

      detach();
      cy.$id(target).emit(event);

      expect(handler).toHaveBeenCalledOnce();
    },
  );

  test("calls only the latest onEdgeMouseOut after the callback changes", () => {
    const cy = createGraph();
    const first = vi.fn();
    const second = vi.fn();
    const canvas = new GraphCanvas();
    canvas.setHandlers({ onEdgeMouseOut: first });
    canvas.attach(cy);

    canvas.setHandlers({ onEdgeMouseOut: second });
    cy.$id("edge").emit("mouseout");

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  test("turns two taps on one node into a double click", () => {
    const cy = createGraph();
    const onNodeClick = vi.fn();
    const onNodeDoubleClick = vi.fn();
    const canvas = new GraphCanvas();
    canvas.setHandlers({ onNodeClick, onNodeDoubleClick });
    canvas.attach(cy);

    cy.$id("a").emit("tap");
    cy.$id("a").emit("tap");

    expect({
      clicks: onNodeClick.mock.calls.length,
      doubleClicks: onNodeDoubleClick.mock.calls.length,
    }).toStrictEqual({ clicks: 2, doubleClicks: 1 });
  });
});
