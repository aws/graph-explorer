import type cytoscape from "cytoscape";

import type { CytoscapeType } from "../Graph.model";

import {
  canvasView,
  GLIDE_EASING,
  GLIDE_MS,
  prefersReducedMotion,
  REVEAL_PADDING,
  revealViewport,
  type Viewport,
} from "../expand/camera";
import { highlight } from "../expand/highlight";
import { boxOf, distance, type PositionMap } from "./geometry";

const QUIET_FRAME_MS = 25;
const QUIET_FRAMES = 2;
const QUIET_WAIT_MS = 600;

type Glide = {
  after: PositionMap;
  camera: Viewport | undefined;
  cancelWait: () => void;
};

/** The glide each canvas is running or waiting to start. */
const activeGlides = new WeakMap<CytoscapeType, Glide>();

/** Puts the nodes and camera of a glide in progress at its end now, so its targets are the drawing on screen. */
export function finishGlide(cy: CytoscapeType) {
  const glide = activeGlides.get(cy);
  if (!glide) {
    return;
  }
  activeGlides.delete(cy);
  glide.cancelWait();
  // Jumping to the end only lands on the next frame, too late for a reader in this one.
  cy.nodes().stop(true, false);
  cy.stop(true, false);
  setPositions(cy, glide.after);
  if (glide.camera) {
    cy.viewport(glide.camera);
  }
}

/** Moves each node in `positions` to its point, in one batch. */
export function setPositions(cy: CytoscapeType, positions: PositionMap) {
  cy.batch(() => {
    for (const [id, p] of positions) {
      cy.getElementById(id).position(p);
    }
  });
}

export type MotionPlan = {
  /** Where each node starts. */
  start: PositionMap;
  /** Where each node ends. */
  after: PositionMap;
  /** Nodes the camera brings on screen; none keeps the camera still. */
  revealIds: string[];
  /** Nodes that get a fading ring. */
  highlightIds: string[];
};

/** Puts every node at `start`, then glides nodes to `after` and the camera to its target in one move. */
export function moveNodesAndCamera(cy: CytoscapeType, plan: MotionPlan) {
  const { start, after, highlightIds } = plan;
  const target = cameraTarget(cy, plan);

  setPositions(cy, start);
  highlight(cy, highlightIds);

  if (prefersReducedMotion()) {
    setPositions(cy, after);
    if (target) {
      cy.viewport(target);
    }
    return;
  }

  const glide: Glide = {
    after,
    camera: target,
    cancelWait: afterQuietFrames(() => {
      if (cy.destroyed()) {
        return;
      }
      let running = 0;
      const options: cytoscape.AnimateOptions = {
        duration: GLIDE_MS,
        easing: GLIDE_EASING,
        complete() {
          running -= 1;
          if (!running) {
            endGlide(cy, glide);
          }
        },
      };
      for (const [id, p] of after) {
        const from = start.get(id);
        if (from && distance(from, p) <= 0.5) {
          continue;
        }
        running += 1;
        cy.getElementById(id).animate({ position: p }, options);
      }
      if (target) {
        running += 1;
        cy.animate({ zoom: target.zoom, pan: target.pan }, options);
      }
      if (!running) {
        endGlide(cy, glide);
      }
    }),
  };
  activeGlides.set(cy, glide);
}

/** Forgets a glide once it ends, so drags and pans after it are not undone by `finishGlide`. */
function endGlide(cy: CytoscapeType, glide: Glide) {
  if (activeGlides.get(cy) === glide) {
    activeGlides.delete(cy);
  }
}

function cameraTarget(
  cy: CytoscapeType,
  { after, revealIds }: MotionPlan,
): Viewport | undefined {
  const shown = revealIds.flatMap(id => after.get(id) ?? []);
  if (!shown.length) {
    return undefined;
  }
  return revealViewport(canvasView(cy), boxOf(shown, REVEAL_PADDING));
}

/**
 * Runs `start` after two consecutive frames under 25 ms apart, or after 600 ms. Returns a function that cancels it.
 * A glide that starts while React and Cytoscape are still busy with the change loses most of its frames and looks
 * like a jump.
 */
function afterQuietFrames(start: () => void) {
  const begin = performance.now();
  let last = begin;
  let quiet = 0;
  let handle = requestAnimationFrame(function frame(now) {
    quiet = now - last < QUIET_FRAME_MS ? quiet + 1 : 0;
    last = now;
    if (quiet >= QUIET_FRAMES || now - begin > QUIET_WAIT_MS) {
      start();
      return;
    }
    handle = requestAnimationFrame(frame);
  });
  return () => cancelAnimationFrame(handle);
}
