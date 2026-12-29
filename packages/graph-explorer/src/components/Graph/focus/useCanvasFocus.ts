import { useEffect, useState } from "react";

import {
  FOCUS_TRIGGERS,
  type FocusDepth,
  type FocusMode,
} from "@/core/focusMode";

import type { CanvasEventHandlers } from "../canvas/canvasEvents";
import type { GraphEdge, GraphNode } from "../Graph.model";

import {
  type FocusCanvas,
  type FocusedIds,
  type FocusTarget,
  focusNeighborhood,
} from "./focusNeighborhood";

/** How long the pointer rests on an element before its hover takes focus. */
export const HOVER_DELAY_MS = 300;

/** How long a hover holds focus after the pointer leaves its element. */
export const HOVER_RELEASE_MS = 100;

export type CanvasFocusOptions = {
  canvas: FocusCanvas;
  /** The canvas selection, which is the focus target when the mode includes select. */
  selection: FocusTarget;
  /** The focus a Details View holds on one element, whatever the mode. */
  pinned: FocusTarget | null;
  mode: FocusMode;
  depth: FocusDepth;
};

/** The pointer callbacks that let a hover take focus, under the names `Graph` takes them. */
export type FocusHoverHandlers = Pick<
  CanvasEventHandlers<GraphNode["data"], GraphEdge["data"]>,
  "onNodeMouseOver" | "onNodeMouseOut" | "onEdgeMouseOver" | "onEdgeMouseOut"
>;

export type CanvasFocus = {
  /** The canvas node ids the focus fades, empty while nothing has focus. */
  outOfFocusNodesIds: ReadonlySet<string>;
  /** The canvas edge ids the focus fades, empty while nothing has focus. */
  outOfFocusEdgesIds: ReadonlySet<string>;
  /** Pass to `Graph`. Empty while the mode leaves hover off. */
  hoverHandlers: FocusHoverHandlers;
};

const NOTHING_FADED: ReadonlySet<string> = new Set();

/**
 * The elements one canvas fades for its focus target, and the hover callbacks
 * that move it.
 *
 * The hovered element is the target while the mode includes hover, then the
 * pinned element, then the selection while the mode includes select. A target
 * with no id on the canvas passes to the next one.
 *
 * A hover takes focus once the pointer has rested for `HOVER_DELAY_MS`, so a
 * pointer crossing the canvas fades nothing. While a hover has focus, a new
 * hover takes it at once and a hover that ends holds it for
 * `HOVER_RELEASE_MS`, so moving from one element to the next never flashes
 * the canvas back to full strength.
 */
export function useCanvasFocus({
  canvas,
  selection,
  pinned,
  mode,
  depth,
}: CanvasFocusOptions): CanvasFocus {
  const [hovered, setHovered] = useState<FocusTarget | null>(null);
  const [settle] = useState(() => new SettleTimer());
  useEffect(() => () => settle.cancel(), [settle]);

  const triggers = FOCUS_TRIGGERS[mode];
  const focused = firstFocus(
    canvas,
    [
      triggers.hover ? hovered : null,
      pinned,
      triggers.select ? selection : null,
    ],
    depth,
  );

  function enter(target: FocusTarget) {
    // Only a hover that holds focus hands it on at once. A selection or pin
    // keeps it until the pointer rests, so a pointer passing over an element
    // never flickers the fade.
    if (hovered) {
      settle.cancel();
      setHovered(target);
    } else {
      settle.schedule(() => setHovered(target), HOVER_DELAY_MS);
    }
  }

  function leave() {
    settle.schedule(() => setHovered(null), HOVER_RELEASE_MS);
  }

  const hoverHandlers: FocusHoverHandlers = triggers.hover
    ? {
        onNodeMouseOver: (_, node) =>
          enter({ vertexIds: [node.id], edgeIds: [] }),
        onNodeMouseOut: leave,
        onEdgeMouseOver: (_, edge) =>
          enter({ vertexIds: [], edgeIds: [edge.id] }),
        onEdgeMouseOut: leave,
      }
    : {};

  if (!focused) {
    return {
      outOfFocusNodesIds: NOTHING_FADED,
      outOfFocusEdgesIds: NOTHING_FADED,
      hoverHandlers,
    };
  }
  return {
    outOfFocusNodesIds: idsOutside(canvas.nodes, focused.nodeIds),
    outOfFocusEdgesIds: idsOutside(canvas.edges, focused.edgeIds),
    hoverHandlers,
  };
}

/** The neighborhood of the first target with an id on the canvas. */
function firstFocus(
  canvas: FocusCanvas,
  targets: (FocusTarget | null)[],
  depth: FocusDepth,
): FocusedIds | null {
  for (const target of targets) {
    const focused = target && focusNeighborhood(canvas, target, depth);
    if (focused) {
      return focused;
    }
  }
  return null;
}

function idsOutside(
  elements: readonly (GraphNode | GraphEdge)[],
  kept: ReadonlySet<string>,
): Set<string> {
  const outside = new Set<string>();
  for (const element of elements) {
    if (!kept.has(element.data.id)) {
      outside.add(element.data.id);
    }
  }
  return outside;
}

/** Runs one callback after a delay, replacing any it was waiting to run. */
class SettleTimer {
  #timeout: ReturnType<typeof setTimeout> | null = null;

  schedule(callback: () => void, delayMs: number): void {
    this.cancel();
    this.#timeout = setTimeout(() => {
      this.#timeout = null;
      callback();
    }, delayMs);
  }

  cancel(): void {
    if (this.#timeout !== null) {
      clearTimeout(this.#timeout);
      this.#timeout = null;
    }
  }
}
