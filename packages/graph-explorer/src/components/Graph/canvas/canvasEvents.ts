import type cytoscape from "cytoscape";

import type { CytoscapeType } from "../Graph.model";

export type Position = {
  top: number;
  left: number;
};

export type BoundingRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

export type GraphEventCallback = (
  event: cytoscape.EventObject,
  position: Position,
) => void;

/**
 * A handler for a pointer event on a node or an edge. `element` is the Cytoscape data of the element, which is the `data` of the node or edge the graph was given. Cytoscape doesn't type that data, so a handler names the type it expects: the method signature makes `element` bivariant, so a handler that takes a narrower type is still accepted.
 */
export type ElementEventCallback<TElement = unknown> = {
  bivarianceHack(
    event: cytoscape.EventObject,
    element: TElement,
    bounds: BoundingRect,
  ): void;
}["bivarianceHack"];

/** A handler for a pointer event on a group node, given the group's data and its children's data, typed as in `ElementEventCallback`. */
type GroupElementEventCallback<TNode = unknown> = {
  bivarianceHack(
    event: cytoscape.EventObject,
    node: TNode,
    children: TNode[],
    bounds: BoundingRect,
  ): void;
}["bivarianceHack"];

/** The callbacks the canvas calls for pointer events on the graph and its elements. */
export interface CanvasEventHandlers<TNode = unknown, TEdge = unknown> {
  // Graph events
  onGraphClick?: GraphEventCallback;
  onGraphRightClick?: GraphEventCallback;

  // Node events
  onNodeClick?: ElementEventCallback<TNode>;
  onNodeDoubleClick?: ElementEventCallback<TNode>;
  onNodeRightClick?: ElementEventCallback<TNode>;
  onNodeMouseOver?: ElementEventCallback<TNode>;
  onNodeMouseOut?: ElementEventCallback<TNode>;
  onNodeMouseDown?: ElementEventCallback<TNode>;

  // Edge events
  onEdgeClick?: ElementEventCallback<TEdge>;
  onEdgeMouseOver?: ElementEventCallback<TEdge>;
  onEdgeMouseOut?: ElementEventCallback<TEdge>;
  onEdgeRightClick?: ElementEventCallback<TEdge>;
  onEdgeDoubleClick?: ElementEventCallback<TEdge>;

  // Group events
  onGroupClick?: GroupElementEventCallback<TNode>;
  onGroupDoubleClick?: GroupElementEventCallback<TNode>;
}

const DOUBLE_CLICK_DELAY_MS = 300;

/** What a tap with no selector lands on: the graph background or an element. */
type TapTarget = cytoscape.Core | cytoscape.SingularElementArgument;

type Listener = [
  events: string,
  selector: string | null,
  handler: (event: cytoscape.EventObject) => void,
];

/**
 * Calls the handlers `getHandlers` returns at the time of each pointer event on `cy`, and turns two taps on one target within 300 ms into a "doubleTap" event. Returns the function that stops listening.
 */
export function listenForEvents(
  cy: CytoscapeType,
  getHandlers: () => CanvasEventHandlers,
): () => void {
  let tappedBefore: TapTarget | null = null;
  let tappedTimeout: NodeJS.Timeout | null = null;

  const handleDoubleTap = (event: cytoscape.EventObject) => {
    const tappedNow: TapTarget = event.target;

    // Cancel timeout since we have arrived before it has fired
    if (tappedTimeout && tappedBefore) {
      clearTimeout(tappedTimeout);
    }

    // Check that we are tapping the same element
    if (tappedBefore === tappedNow) {
      tappedNow.trigger("doubleTap", [event]);
      tappedBefore = null;
    } else {
      // Clear out the tappedBefore when the timeout fires
      tappedTimeout = setTimeout(() => {
        tappedBefore = null;
      }, DOUBLE_CLICK_DELAY_MS);
      // Set the tappedBefore so we can check it on the next click
      tappedBefore = tappedNow;
    }
  };

  const withMousePosition =
    (name: "onGraphClick" | "onGraphRightClick") =>
    (e: cytoscape.EventObject) => {
      const cb = getHandlers()[name];
      if (!cb) {
        return;
      }

      const { clientY, clientX } = e.originalEvent;
      cb(e, { top: clientY, left: clientX });
    };

  const withElementAndBounds =
    (name: ElementCallbackName) => (e: cytoscape.EventObject) => {
      const cb = getHandlers()[name];
      if (!cb) {
        return;
      }

      const element: cytoscape.SingularElementArgument = e.target;
      cb(e, element.data(), boundsOf(element));
    };

  const withGroupElementAndBounds =
    (name: "onGroupClick" | "onGroupDoubleClick") =>
    (e: cytoscape.EventObject) => {
      const cb = getHandlers()[name];
      if (!cb) {
        return;
      }

      const groupElement: cytoscape.NodeSingular = e.target;
      cb(
        e,
        groupElement.data(),
        groupElement
          .children()
          .nodes()
          .toArray()
          .map((node): unknown => node.data()),
        boundsOf(groupElement),
      );
    };

  const listeners: Listener[] = [
    ["tap", null, handleDoubleTap],

    // Graph events
    ["tap", null, withMousePosition("onGraphClick")],
    ["cxttap", null, withMousePosition("onGraphRightClick")],

    // Node events
    ["tap", "node[!__isGroupNode]", withElementAndBounds("onNodeClick")],
    [
      "tapstart",
      "node[!__isGroupNode]",
      withElementAndBounds("onNodeMouseDown"),
    ],
    [
      "doubleTap",
      "node[!__isGroupNode]",
      withElementAndBounds("onNodeDoubleClick"),
    ],
    [
      "cxttap",
      "node[!__isGroupNode]",
      withElementAndBounds("onNodeRightClick"),
    ],
    [
      "mouseover",
      "node[!__isGroupNode]",
      withElementAndBounds("onNodeMouseOver"),
    ],
    [
      "mouseout",
      "node[!__isGroupNode]",
      withElementAndBounds("onNodeMouseOut"),
    ],

    // Edge events
    ["tap", "edge", withElementAndBounds("onEdgeClick")],
    ["cxttap", "edge", withElementAndBounds("onEdgeRightClick")],
    ["doubleTap", "edge", withElementAndBounds("onEdgeDoubleClick")],
    ["mouseover", "edge", withElementAndBounds("onEdgeMouseOver")],
    ["mouseout", "edge", withElementAndBounds("onEdgeMouseOut")],

    // Group events
    ["tap", "node[?__isGroupNode]", withGroupElementAndBounds("onGroupClick")],
    [
      "doubleTap",
      "node[?__isGroupNode]",
      withGroupElementAndBounds("onGroupDoubleClick"),
    ],
  ];

  for (const [events, selector, handler] of listeners) {
    if (selector) {
      cy.on(events, selector, handler);
    } else {
      cy.on(events, handler);
    }
  }

  return () => {
    // Clear the timeout if it exists
    if (tappedTimeout) {
      clearTimeout(tappedTimeout);
    }
    for (const [events, selector, handler] of listeners) {
      if (selector) {
        cy.off(events, selector, handler);
      } else {
        cy.off(events, handler);
      }
    }
  };
}

type ElementCallbackName = Exclude<
  keyof CanvasEventHandlers,
  "onGraphClick" | "onGraphRightClick" | "onGroupClick" | "onGroupDoubleClick"
>;

function boundsOf(element: cytoscape.SingularElementArgument): BoundingRect {
  const { x1, y1, x2, y2 } = element.renderedBoundingBox({
    includeEdges: false,
    includeLabels: false,
    includeOverlays: false,
  });
  return { top: y1, left: x1, width: x2 - x1, height: y2 - y1 };
}
