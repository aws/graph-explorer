import type cytoscape from "cytoscape";

import type { CytoscapeType } from "../Graph.model";

export type Viewport = { zoom: number; pan: cytoscape.Position };
/** The canvas size and camera, read from Cytoscape by the caller. */
export type CanvasView = {
  width: number;
  height: number;
  zoom: number;
  pan: cytoscape.Position;
  minZoom: number;
};

/** Space kept between what the camera reveals and the canvas edge, in screen pixels. */
export const REVEAL_PADDING = 30;
export const GLIDE_MS = 450;
export const GLIDE_EASING = "ease-in-out-cubic";

export function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function canvasView(cy: CytoscapeType): CanvasView {
  return {
    width: cy.width(),
    height: cy.height(),
    zoom: cy.zoom(),
    pan: cy.pan(),
    minZoom: cy.minZoom(),
  };
}

/**
 * No move when `box` is already on screen. Otherwise pans the least that shows it, zooming out around the screen
 * center only when it can't fit at the current zoom.
 */
export function revealViewport(
  view: CanvasView,
  box: cytoscape.BoundingBox12,
): Viewport | undefined {
  const { width, height, zoom, pan } = view;
  const onScreen =
    box.x1 * zoom + pan.x >= REVEAL_PADDING &&
    box.y1 * zoom + pan.y >= REVEAL_PADDING &&
    box.x2 * zoom + pan.x <= width - REVEAL_PADDING &&
    box.y2 * zoom + pan.y <= height - REVEAL_PADDING;
  if (onScreen) {
    return undefined;
  }
  const z = fitZoom(view, box);
  const center = {
    x: (width / 2 - pan.x) / zoom,
    y: (height / 2 - pan.y) / zoom,
  };
  let panX = width / 2 - z * center.x;
  let panY = height / 2 - z * center.y;
  panX += shift(box.x1 * z + panX, box.x2 * z + panX, width);
  panY += shift(box.y1 * z + panY, box.y2 * z + panY, height);
  return { zoom: z, pan: { x: panX, y: panY } };
}

/** The zoom that fits `box` inside the padding, no closer than the current zoom and no further than the minimum. */
function fitZoom(
  { width, height, zoom, minZoom }: CanvasView,
  box: cytoscape.BoundingBox12,
) {
  const w = Math.max(box.x2 - box.x1, 1);
  const h = Math.max(box.y2 - box.y1, 1);
  return clamp(
    Math.min(
      (width - 2 * REVEAL_PADDING) / w,
      (height - 2 * REVEAL_PADDING) / h,
    ),
    minZoom,
    zoom,
  );
}

function shift(lo: number, hi: number, size: number) {
  if (lo < REVEAL_PADDING) {
    return REVEAL_PADDING - lo;
  }
  if (hi > size - REVEAL_PADDING) {
    return size - REVEAL_PADDING - hi;
  }
  return 0;
}

function clamp(value: number, lo: number, hi: number) {
  return Math.min(Math.max(value, lo), hi);
}
