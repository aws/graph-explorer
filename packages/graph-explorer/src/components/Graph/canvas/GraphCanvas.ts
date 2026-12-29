import type cytoscape from "cytoscape";

import type {
  CytoscapeCanvas,
  CytoscapeType,
  SelectedElements,
} from "../Graph.model";

import {
  FADE_ANIMATION_LIMIT,
  FADE_TRANSITION_RULE,
} from "../styles/outOfFocus";
import { applyCanvasDiff } from "./applyCanvasDiff";
import {
  type BadgeRenderer,
  createBadgeLayer,
  drawBadgesOnRender,
} from "./canvasBadges";
import { type CanvasEventHandlers, listenForEvents } from "./canvasEvents";
import {
  applySelection,
  listenForSelection,
  SELECTION_KINDS,
  type SelectionHandlers,
  type SelectionIds,
  type SelectionKind,
} from "./canvasSelection";
import { drawnTypesOn, type StyleSubscriber } from "./canvasStyles";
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
 * Owns the writes to a Cytoscape instance: the stylesheet, elements and their out-of-focus state, touching only what changed since the last update, the selection in both directions, the pointer event callbacks, in-place restyles, and the node badges.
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

  #stylesheet: cytoscape.StylesheetStyle[] | null = null;
  /** The instance `#stylesheet` was last written to. */
  #styled: CytoscapeType | null = null;
  /** Whether the written stylesheet animates fades, which only a canvas small enough to redraw within a frame does. */
  #animatesFade = true;
  #subscribeStyles: StyleSubscriber | undefined;
  #unsubscribeStyles: (() => void) | null = null;

  #getNodeBadges: BadgeRenderer | undefined;
  /** The badge layer of `#filled`, created once per instance. */
  #badgeLayer: CytoscapeCanvas | null = null;
  #stopBadges: (() => void) | null = null;

  readonly onStructureChange: SubscribeToStructure = listener => {
    this.#structureListeners.add(listener);
    return () => {
      this.#structureListeners.delete(listener);
    };
  };

  /**
   * Writes the stylesheet, elements, selection, and style subscription to `cy`, listens for its selection and pointer events, and draws the badges. A new instance is filled from scratch. Returns the detach function.
   */
  attach(cy: CytoscapeType): () => void {
    this.#cy = cy;
    if (cy !== this.#filled) {
      this.#filled = cy;
      this.#previous = EMPTY_CANVAS_SNAPSHOT;
      this.#badgeLayer = createBadgeLayer(cy);
    }
    // Before the elements, so each one is styled once, and before the badges, which measure the styled nodes.
    this.#writeStylesheet(cy);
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
    this.#drawBadges(cy);

    return () => {
      this.#stopDrawingBadges();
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

  /** Replaces the stylesheet, which restyles every element. */
  setStylesheet(stylesheet: cytoscape.StylesheetStyle[]): void {
    this.#stylesheet = stylesheet;
    this.#styled = null;
    if (this.#cy) {
      this.#writeStylesheet(this.#cy);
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

  /** Draws the node badges with `getNodeBadges` now and after each Cytoscape render. */
  setBadgeRenderer(getNodeBadges: BadgeRenderer | undefined): void {
    if (getNodeBadges === this.#getNodeBadges) {
      return;
    }
    this.#getNodeBadges = getNodeBadges;
    this.#stopDrawingBadges();
    if (this.#cy) {
      this.#drawBadges(this.#cy);
    }
  }

  #writeStylesheet(cy: CytoscapeType) {
    if (this.#stylesheet && this.#styled !== cy) {
      cy.style(
        this.#animatesFade
          ? [...this.#stylesheet, FADE_TRANSITION_RULE]
          : this.#stylesheet,
      );
      this.#styled = cy;
    }
  }

  #writeElements(cy: CytoscapeType) {
    if (!this.#elements) {
      return;
    }
    const next = snapshotCanvas(this.#elements);
    const animatesFade =
      next.nodes.size + next.edges.size <= FADE_ANIMATION_LIMIT;
    if (animatesFade !== this.#animatesFade) {
      // Before the diff, so the elements it adds and fades take the new stylesheet at once.
      this.#animatesFade = animatesFade;
      this.#styled = null;
      this.#writeStylesheet(cy);
    }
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

  #drawBadges(cy: CytoscapeType) {
    if (this.#badgeLayer && this.#getNodeBadges) {
      this.#stopBadges = drawBadgesOnRender(
        cy,
        this.#badgeLayer,
        this.#getNodeBadges,
      );
    }
  }

  #stopDrawingBadges() {
    this.#stopBadges?.();
    this.#stopBadges = null;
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
