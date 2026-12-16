import type { CytoscapeType, SelectedElements } from "../Graph.model";

import { drawnTypesOn, type StyleSubscriber } from "../hooks/useManageStyles";
import { applyCanvasDiff } from "./applyCanvasDiff";
import { type CanvasEventHandlers, listenForEvents } from "./canvasEvents";
import {
  applySelection,
  listenForSelection,
  SELECTION_KINDS,
  type SelectionHandlers,
  type SelectionIds,
  type SelectionKind,
} from "./canvasSelection";
import {
  type CanvasElements,
  type CanvasSnapshot,
  diffCanvas,
  EMPTY_CANVAS_SNAPSHOT,
  snapshotCanvas,
} from "./diffCanvas";
import { restyleTypes } from "./restyleTypes";

/** The ids one update added to or removed from the canvas. */
export type StructureChange = {
  addedNodeIds: string[];
  addedEdgeIds: string[];
  removedIds: string[];
};

export type StructureListener = (change: StructureChange) => void;

/** Calls `listener` after each update that adds or removes an element, until the returned function is called. */
export type SubscribeToStructure = (listener: StructureListener) => () => void;

export type CanvasHandlers = CanvasEventHandlers & SelectionHandlers;

export type SelectionOptions = {
  autounselectify: boolean;
  disableSelectionEvents: boolean;
};

/**
 * Owns the writes to a Cytoscape instance: elements and their out-of-focus state, touching only what changed since the last update, the selection in both directions, the pointer event callbacks, and in-place restyles.
 *
 * Each setter keeps its value while no instance is attached, and `attach` writes them all to the instance in that order.
 */
export class GraphCanvas {
  #cy: CytoscapeType | null = null;
  /** The instance `#previous` describes, which stays filled after a detach. */
  #filled: CytoscapeType | null = null;
  #elements: CanvasElements | null = null;
  #previous: CanvasSnapshot = EMPTY_CANVAS_SNAPSHOT;
  readonly #structureListeners = new Set<StructureListener>();

  #handlers: CanvasHandlers = {};
  #selection: Record<SelectionKind, SelectionIds> = {
    nodes: [],
    groups: [],
    edges: [],
  };
  /** The selection the props last gave, so a change they made isn't reported back to them. */
  #selected: SelectedElements = {
    nodeIds: new Set(),
    groupIds: new Set(),
    edgeIds: new Set(),
  };
  #selectionOptions: SelectionOptions = {
    autounselectify: false,
    disableSelectionEvents: false,
  };

  #subscribeStyles: StyleSubscriber | undefined;
  #unsubscribeStyles: (() => void) | null = null;

  readonly onStructureChange: SubscribeToStructure = listener => {
    this.#structureListeners.add(listener);
    return () => {
      this.#structureListeners.delete(listener);
    };
  };

  /**
   * Writes the elements, selection, and style subscription to `cy`, and listens for its selection and pointer events. A new instance is filled from scratch. Returns the detach function.
   */
  attach(cy: CytoscapeType): () => void {
    this.#cy = cy;
    if (cy !== this.#filled) {
      this.#filled = cy;
      this.#previous = EMPTY_CANVAS_SNAPSHOT;
    }
    this.#writeElements(cy);

    const stopSelection = listenForSelection(
      cy,
      () => this.#selected,
      () => this.#handlers,
    );
    this.#allowSelection(cy);
    for (const kind of SELECTION_KINDS) {
      this.#writeSelection(cy, kind);
    }
    this.#watchStyles(cy);
    const stopEvents = listenForEvents(cy, () => this.#handlers);

    return () => {
      stopEvents();
      this.#unwatchStyles();
      stopSelection();
      this.#cy = null;
    };
  }

  /** Brings the canvas in line with `elements`, and tells the structure listeners which ids it added and removed. */
  update(elements: CanvasElements): void {
    this.#elements = elements;
    if (this.#cy) {
      this.#writeElements(this.#cy);
    }
  }

  /** Sets the callbacks for pointer and selection events. Each event calls the callbacks set at its time. */
  setHandlers(handlers: CanvasHandlers): void {
    this.#handlers = handlers;
  }

  /** Selects exactly `ids` among the canvas elements of `kind`. */
  select(kind: SelectionKind, ids: SelectionIds): void {
    this.#selection[kind] = ids;
    this.#selected = { ...this.#selected, [SELECTED_KEY[kind]]: new Set(ids) };
    if (this.#cy) {
      this.#writeSelection(this.#cy, kind);
    }
  }

  /** Sets whether the user can select on the canvas, and writes the selection again when that changes. */
  setSelectionOptions(options: SelectionOptions): void {
    const wasDisabled = this.#isSelectionDisabled();
    this.#selectionOptions = options;
    const cy = this.#cy;
    if (!cy) {
      return;
    }
    this.#allowSelection(cy);
    if (wasDisabled !== this.#isSelectionDisabled()) {
      for (const kind of SELECTION_KINDS) {
        this.#writeSelection(cy, kind);
      }
    }
  }

  /** Restyles the stale types in place whenever `subscribe` reports them. */
  setStyleSubscriber(subscribe: StyleSubscriber | undefined): void {
    if (subscribe === this.#subscribeStyles) {
      return;
    }
    this.#subscribeStyles = subscribe;
    this.#unwatchStyles();
    if (this.#cy) {
      this.#watchStyles(this.#cy);
    }
  }

  #writeElements(cy: CytoscapeType) {
    if (!this.#elements) {
      return;
    }
    const next = snapshotCanvas(this.#elements);
    const diff = diffCanvas(this.#previous, next);
    applyCanvasDiff(cy, diff);
    this.#previous = next;

    if (!diff.structureChanged) {
      return;
    }
    const change: StructureChange = {
      addedNodeIds: diff.nodes.added.map(element => element.data.id),
      addedEdgeIds: diff.edges.added.map(element => element.data.id),
      removedIds: [...diff.nodes.removed, ...diff.edges.removed],
    };
    for (const listener of this.#structureListeners) {
      listener(change);
    }
  }

  #isSelectionDisabled(): boolean {
    const { autounselectify, disableSelectionEvents } = this.#selectionOptions;
    return disableSelectionEvents || autounselectify;
  }

  #allowSelection(cy: CytoscapeType) {
    const { autounselectify, disableSelectionEvents } = this.#selectionOptions;
    if (cy.autounselectify() && !disableSelectionEvents && !autounselectify) {
      cy.autounselectify(false);
    }
  }

  #writeSelection(cy: CytoscapeType, kind: SelectionKind) {
    applySelection(
      cy,
      kind,
      this.#selection[kind],
      this.#isSelectionDisabled(),
    );
  }

  #watchStyles(cy: CytoscapeType) {
    const subscribe = this.#subscribeStyles;
    if (subscribe) {
      this.#unsubscribeStyles = subscribe(
        stale => restyleTypes(cy, stale),
        drawnTypesOn(cy),
      );
    }
  }

  #unwatchStyles() {
    this.#unsubscribeStyles?.();
    this.#unsubscribeStyles = null;
  }
}

const SELECTED_KEY = {
  nodes: "nodeIds",
  groups: "groupIds",
  edges: "edgeIds",
} as const satisfies Record<SelectionKind, keyof SelectedElements>;
