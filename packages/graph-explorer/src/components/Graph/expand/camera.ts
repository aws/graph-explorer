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
export const REVEAL_PADDING = 60;
export const GLIDE_MS = 300;
export const GLIDE_EASING = "ease-in-out-cubic";

/** The latest layout run on each canvas, so only its reveal moves the camera. */
const latestRuns = new WeakMap<CytoscapeType, cytoscape.Layouts>();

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
 * Moves the camera the least that shows the `ids` nodes, gliding with `run` so the nodes and the camera arrive
 * together, unless a later run started on this canvas first. `finalPositions` is filled by the layout as it starts,
 * and a node it leaves out stays put; a layout that reports no final positions moves the camera when it stops instead. A run with no `ids` only cancels
 * an earlier run's reveal.
 */
export function revealWithLayout(
  cy: CytoscapeType,
  run: cytoscape.Layouts,
  ids: string[],
  finalPositions: ReadonlyMap<string, cytoscape.Position>,
) {
  latestRuns.set(cy, run);
  if (!ids.length) {
    return;
  }
  let revealed = false;
  const reveal = () => {
    if (revealed || latestRuns.get(cy) !== run || cy.destroyed()) {
      return;
    }
    revealed = true;
    const target = revealViewport(
      canvasView(cy),
      finalBox(cy, ids, finalPositions),
    );
    if (!target) {
      return;
    }
    if (prefersReducedMotion()) {
      cy.viewport(target);
    } else {
      cy.animate(
        { zoom: target.zoom, pan: target.pan },
        { duration: GLIDE_MS, easing: GLIDE_EASING },
      );
    }
  };
  run.one("layoutready", () => {
    if (finalPositions.size) {
      reveal();
    }
  });
  run.one("layoutstop", reveal);
}

/** The label-inclusive box around the `ids` nodes once each sits at its final position. */
function finalBox(
  cy: CytoscapeType,
  ids: string[],
  finalPositions: ReadonlyMap<string, cytoscape.Position>,
): cytoscape.BoundingBox12 {
  const box = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
  for (const id of ids) {
    const node = cy.getElementById(id);
    if (!node.nonempty()) {
      continue;
    }
    const now = node.position();
    const final = finalPositions.get(id) ?? now;
    const dx = final.x - now.x;
    const dy = final.y - now.y;
    const b = node.boundingBox({
      includeLabels: true,
      includeOverlays: false,
      includeUnderlays: false,
    });
    box.x1 = Math.min(box.x1, b.x1 + dx);
    box.y1 = Math.min(box.y1, b.y1 + dy);
    box.x2 = Math.max(box.x2, b.x2 + dx);
    box.y2 = Math.max(box.y2, b.y2 + dy);
  }
  return box;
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
