import { useEffect, useId, useRef } from "react";

import type { CytoscapeType } from "../Graph.model";

import {
  clipRect,
  containsPoint,
  fitTransform,
  growToMinimumSize,
  type MinimapTransform,
  panCenteredOn,
  type Point,
  type Rect,
  toMinimapRect,
  toModelPoint,
} from "./minimapGeometry";
import {
  drawMinimapGraph,
  drawMinimapViewport,
  type MinimapGraph,
  readMinimapGraph,
  VIEWPORT_HALO_WIDTH,
} from "./minimapGraph";

/** The drawing area in CSS pixels, inside the border. */
const MINIMAP_SIZE = { width: 200, height: 140 };
const MINIMAP_PADDING = 8;
/** Keeps the whole outline of a clipped view rectangle inside the canvas. */
const VIEWPORT_CLIP: Rect = {
  x: VIEWPORT_HALO_WIDTH / 2,
  y: VIEWPORT_HALO_WIDTH / 2,
  width: MINIMAP_SIZE.width - VIEWPORT_HALO_WIDTH,
  height: MINIMAP_SIZE.height - VIEWPORT_HALO_WIDTH,
};
/** The smallest the view rectangle draws, in CSS pixels, so a view far smaller than the graph still shows. */
const MIN_VIEW_SIZE = 8;
/** At most four graph redraws a second while positions stream in, such as during an animated layout. */
const GRAPH_REDRAW_INTERVAL_MS = 250;
/** How far one arrow key press moves the view, as a fraction of the viewport. */
const KEY_PAN_FRACTION = 0.1;
const ARROW_KEY_DIRECTIONS = new Map<string, Point>([
  ["ArrowLeft", { x: -1, y: 0 }],
  ["ArrowRight", { x: 1, y: 0 }],
  ["ArrowUp", { x: 0, y: -1 }],
  ["ArrowDown", { x: 0, y: 1 }],
]);
/** The Cytoscape events after which the graph layer looks different. Never `viewport`. */
const GRAPH_EVENTS = "add remove position style layoutstop";

/**
 * A small overview of the whole graph with a rectangle for the current view.
 * Clicking or dragging in it moves the view, and so do the arrow keys.
 */
export function GraphMinimap({ cy }: { cy: CytoscapeType }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const graphCanvasRef = useRef<HTMLCanvasElement>(null);
  const viewportCanvasRef = useRef<HTMLCanvasElement>(null);
  const descriptionId = useId();

  useEffect(() => {
    const root = rootRef.current;
    const graphCanvas = graphCanvasRef.current;
    const viewportCanvas = viewportCanvasRef.current;
    if (!root || !graphCanvas || !viewportCanvas) {
      return;
    }
    return mountMinimap(cy, { root, graphCanvas, viewportCanvas });
  }, [cy]);

  return (
    <div
      ref={rootRef}
      role="application"
      aria-label="Minimap"
      aria-describedby={descriptionId}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the arrow keys pan from here, and role="application" passes them through a screen reader
      tabIndex={0}
      className="stack bg-background border-border focus-visible:focus-ring shadow-primary-foreground/25 absolute right-3 bottom-3 z-10 cursor-pointer touch-none overflow-hidden rounded-lg border shadow-md"
    >
      <canvas
        ref={graphCanvasRef}
        className="text-muted-foreground"
        style={MINIMAP_SIZE}
      />
      <canvas
        ref={viewportCanvasRef}
        className="text-foreground"
        style={MINIMAP_SIZE}
      />
      <span id={descriptionId} className="sr-only">
        Use the arrow keys to move the view.
      </span>
    </div>
  );
}

type MinimapElements = {
  root: HTMLElement;
  graphCanvas: HTMLCanvasElement;
  viewportCanvas: HTMLCanvasElement;
};

type ShownGraph = {
  graph: MinimapGraph;
  /** Null when no node is visible, so there is nothing to fit. */
  transform: MinimapTransform | null;
};

/** Draws the minimap and wires its input. Returns the cleanup that undoes both. */
function mountMinimap(
  cy: CytoscapeType,
  { root, graphCanvas, viewportCanvas }: MinimapElements,
) {
  // What the graph layer shows. The view rectangle and pointer input map
  // through its transform, so they match the picture between graph redraws.
  let shown: ShownGraph | null = null;
  let graphChanged = true;

  function drawGraph() {
    if (!shown || graphChanged) {
      const graph = readMinimapGraph(cy);
      shown = {
        graph,
        transform: graph.bounds
          ? fitTransform(graph.bounds, MINIMAP_SIZE, MINIMAP_PADDING)
          : null,
      };
      graphChanged = false;
    }
    const context = prepareCanvas(graphCanvas);
    if (context && shown.transform) {
      drawMinimapGraph(
        context,
        shown.graph,
        shown.transform,
        getComputedStyle(graphCanvas).color,
      );
    }
    // A new transform moves the view rectangle too.
    drawViewport();
  }

  /** The current view in minimap pixels, grown to the size it draws at. */
  function viewRect(transform: MinimapTransform) {
    return growToMinimumSize(
      toMinimapRect(cy.extent(), transform),
      MIN_VIEW_SIZE,
    );
  }

  function drawViewport() {
    const context = prepareCanvas(viewportCanvas);
    const transform = shown?.transform;
    if (!context || !transform) {
      return;
    }
    const rect = clipRect(viewRect(transform), VIEWPORT_CLIP);
    if (rect) {
      drawMinimapViewport(context, rect, {
        color: getComputedStyle(viewportCanvas).color,
        halo: getComputedStyle(root).backgroundColor,
      });
    }
  }

  const graphLayer = createFrameScheduler(drawGraph, GRAPH_REDRAW_INTERVAL_MS);
  const viewportLayer = createFrameScheduler(drawViewport, 0);

  function onGraphChange() {
    graphChanged = true;
    graphLayer.schedule();
  }

  function centerViewOn(point: Point, transform: MinimapTransform) {
    cy.pan(
      panCenteredOn(toModelPoint(point, transform), cy.zoom(), {
        width: cy.width(),
        height: cy.height(),
      }),
    );
  }

  function pointInMinimap(event: PointerEvent): Point {
    const box = graphCanvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  // Where the pointer holds the view rectangle, from its center, so a drag that starts inside it doesn't jump.
  let drag: { pointerId: number; grabOffset: Point } | null = null;

  function onPointerDown(event: PointerEvent) {
    const transform = shown?.transform;
    const isMainPress = event.isPrimary && event.button === 0;
    if (!isMainPress || !transform || !cy.userPanningEnabled()) {
      return;
    }
    const point = pointInMinimap(event);
    const view = viewRect(transform);
    const grabOffset = containsPoint(view, point)
      ? {
          x: point.x - (view.x + view.width / 2),
          y: point.y - (view.y + view.height / 2),
        }
      : { x: 0, y: 0 };
    drag = { pointerId: event.pointerId, grabOffset };
    root.setPointerCapture(event.pointerId);
    centerViewOn(
      { x: point.x - grabOffset.x, y: point.y - grabOffset.y },
      transform,
    );
  }

  function onPointerMove(event: PointerEvent) {
    const transform = shown?.transform;
    const isOtherPointer = drag?.pointerId !== event.pointerId;
    if (!drag || isOtherPointer || !transform || !cy.userPanningEnabled()) {
      return;
    }
    const point = pointInMinimap(event);
    centerViewOn(
      { x: point.x - drag.grabOffset.x, y: point.y - drag.grabOffset.y },
      transform,
    );
  }

  function onPointerEnd(event: PointerEvent) {
    if (drag?.pointerId === event.pointerId) {
      drag = null;
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    const direction = ARROW_KEY_DIRECTIONS.get(event.key);
    const hasShortcutModifier = event.altKey || event.ctrlKey || event.metaKey;
    if (!direction || hasShortcutModifier || !cy.userPanningEnabled()) {
      return;
    }
    event.preventDefault();
    cy.panBy({
      x: -direction.x * cy.width() * KEY_PAN_FRACTION,
      y: -direction.y * cy.height() * KEY_PAN_FRACTION,
    });
  }

  cy.on(GRAPH_EVENTS, onGraphChange);
  cy.on("resize", graphLayer.schedule);
  cy.on("viewport", viewportLayer.schedule);
  root.addEventListener("pointerdown", onPointerDown);
  root.addEventListener("pointermove", onPointerMove);
  root.addEventListener("pointerup", onPointerEnd);
  root.addEventListener("pointercancel", onPointerEnd);
  root.addEventListener("keydown", onKeyDown);
  graphLayer.schedule();

  return () => {
    cy.off(GRAPH_EVENTS, onGraphChange);
    cy.off("resize", graphLayer.schedule);
    cy.off("viewport", viewportLayer.schedule);
    root.removeEventListener("pointerdown", onPointerDown);
    root.removeEventListener("pointermove", onPointerMove);
    root.removeEventListener("pointerup", onPointerEnd);
    root.removeEventListener("pointercancel", onPointerEnd);
    root.removeEventListener("keydown", onKeyDown);
    graphLayer.cancel();
    viewportLayer.cancel();
  };
}

/**
 * Sizes the canvas for the screen's pixel ratio and clears it. Returns null
 * where the browser can't draw on a canvas, such as in tests.
 */
function prepareCanvas(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) {
    return null;
  }
  // oxlint-disable-next-line baseline-js/use-baseline -- the plugin's data lists no Safari version; drawing falls back to a ratio of 1 without it
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(MINIMAP_SIZE.width * ratio);
  const height = Math.round(MINIMAP_SIZE.height * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, MINIMAP_SIZE.width, MINIMAP_SIZE.height);
  return context;
}

/**
 * Runs `draw` in an animation frame, once however often it is scheduled
 * before that frame, and no sooner than `minInterval` ms after the last run.
 */
function createFrameScheduler(draw: () => void, minInterval: number) {
  let frame: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastRun = -Infinity;

  function run() {
    frame = null;
    lastRun = performance.now();
    draw();
  }

  function schedule() {
    if (frame !== null || timer !== null) {
      return;
    }
    const wait = lastRun + minInterval - performance.now();
    if (wait > 0) {
      timer = setTimeout(() => {
        timer = null;
        frame = requestAnimationFrame(run);
      }, wait);
    } else {
      frame = requestAnimationFrame(run);
    }
  }

  function cancel() {
    if (frame !== null) {
      cancelAnimationFrame(frame);
    }
    if (timer !== null) {
      clearTimeout(timer);
    }
    frame = null;
    timer = null;
  }

  return { schedule, cancel };
}
