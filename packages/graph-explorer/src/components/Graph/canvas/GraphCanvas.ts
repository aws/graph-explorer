import type { CytoscapeType } from "../Graph.model";

import { applyCanvasDiff } from "./applyCanvasDiff";
import {
  type CanvasElements,
  type CanvasSnapshot,
  diffCanvas,
  EMPTY_CANVAS_SNAPSHOT,
  snapshotCanvas,
} from "./diffCanvas";

/**
 * Owns the element and state writes to a Cytoscape instance, touching only what changed since the last update.
 *
 * It is also an external store of the structure version, the count of updates that added or removed an element id.
 */
export class GraphCanvas {
  #cy: CytoscapeType | null = null;
  #previous: CanvasSnapshot = EMPTY_CANVAS_SNAPSHOT;
  #structureVersion = 0;
  readonly #listeners = new Set<() => void>();

  /** Calls `listener` after each update that changes the structure version, until the returned function is called. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** The count of updates that added or removed an element id. */
  readonly getStructureVersion = (): number => this.#structureVersion;

  /** Brings `cy` in line with `elements`. A new `cy` is filled from scratch, and the version counts on. */
  update(cy: CytoscapeType, elements: CanvasElements): void {
    if (cy !== this.#cy) {
      this.#cy = cy;
      this.#previous = EMPTY_CANVAS_SNAPSHOT;
    }

    const next = snapshotCanvas(elements);
    const diff = diffCanvas(this.#previous, next);
    applyCanvasDiff(cy, diff);
    this.#previous = next;

    if (diff.structureChanged) {
      this.#structureVersion += 1;
      for (const listener of this.#listeners) {
        listener();
      }
    }
  }
}
