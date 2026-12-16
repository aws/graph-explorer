import debounce from "lodash/debounce";
import differenceBy from "lodash/differenceBy";

import type {
  CytoscapeType,
  SelectedElements,
  Selection,
} from "../Graph.model";

/** The callbacks the canvas calls when the user changes the selection on it. */
export type SelectionHandlers = Pick<
  Selection,
  | "onSelectedElementIdsChange"
  | "onSelectedNodesIdsChange"
  | "onSelectedEdgesIdsChange"
  | "onSelectedGroupsIdsChange"
>;

export type SelectionKind = "nodes" | "groups" | "edges";

/** The selector for the selected elements of each kind. */
const SELECTED: Record<SelectionKind, string> = {
  nodes: "node:selected[!__isGroupNode]",
  groups: "node:selected[?__isGroupNode]",
  edges: "edge:selected",
};

/** The order the canvas applies each kind of selection in. */
export const SELECTION_KINDS: readonly SelectionKind[] = [
  "nodes",
  "groups",
  "edges",
];

export type SelectionIds = Array<string> | Set<string>;

const areSetsEqual = (a: Set<string>, b: Set<string>): boolean => {
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
};

const areArraysEqual = (a: string[], b: string[]): boolean => {
  if (a.length !== b.length) return false;
  return areSetsEqual(new Set(a), new Set(b));
};

/**
 * Selects exactly `ids` among the elements of `kind` on `cy`. When the user can't select, it lifts `autounselectify` for the write and restores it after.
 */
export function applySelection(
  cy: CytoscapeType,
  kind: SelectionKind,
  ids: SelectionIds,
  isSelectionDisabled: boolean,
): void {
  const arrayOfIds = Array.isArray(ids) ? ids : Array.from(ids);
  if (isSelectionDisabled) {
    cy.autounselectify(false);
  }
  cy.batch(() => {
    const selectedIds = cy.$(SELECTED[kind]).map(p => p.id());

    // Ids that are JSON strings fail to match in Cytoscape selectors, so look each one up by id.
    differenceBy(selectedIds, arrayOfIds).forEach(id => {
      cy.getElementById(id).unselect();
    });
    arrayOfIds.forEach(id => {
      const entity = cy.getElementById(id);
      if (!entity.selected()) {
        entity.select();
      }
    });
  });
  if (isSelectionDisabled) {
    cy.autounselectify(true);
  }
}

/**
 * Calls the selection handlers once per burst of select and unselect events on `cy`, and only when the selection differs from `getSelected()`, the selection the props last gave. Selecting a group selects its visible children too. Returns the function that stops listening.
 */
export function listenForSelection(
  cy: CytoscapeType,
  getSelected: () => SelectedElements,
  getHandlers: () => SelectionHandlers,
): () => void {
  const debouncedElementSelection = debounce(() => {
    const selected = {
      nodeIds: new Set(cy.$(SELECTED.nodes).map(p => p.id())),
      edgeIds: new Set(cy.$(SELECTED.edges).map(p => p.id())),
      groupIds: new Set(cy.$(SELECTED.groups).map(p => p.id())),
    };
    const current = getSelected();

    const hasChanged =
      !areSetsEqual(selected.nodeIds, current.nodeIds) ||
      !areSetsEqual(selected.edgeIds, current.edgeIds) ||
      !areSetsEqual(selected.groupIds, current.groupIds);

    if (hasChanged) {
      getHandlers().onSelectedElementIdsChange?.(selected);
    }
  }, 0);

  // Cytoscape emits one event per element, so each listener is debounced to call its handler once.
  const debouncedNodeSelection = debounce(() => {
    const selectedNodesIds = cy.$(SELECTED.nodes).map(p => p.id());
    const handler = getHandlers().onSelectedNodesIdsChange;

    if (
      handler &&
      !areArraysEqual(selectedNodesIds, [...getSelected().nodeIds])
    ) {
      handler(selectedNodesIds);
    }
  }, 0);

  const debouncedGroupSelection = debounce(() => {
    const selectedGroups = cy.$(SELECTED.groups);
    const selectedGroupsIds: string[] = [];
    let selectedNodesIds: string[] = [];
    cy.batch(() => {
      selectedGroups.forEach(group => {
        selectedGroupsIds.push(group.id());
        const visibleChildren = group.children(":visible").nodes();
        selectedNodesIds = visibleChildren.map(node => node.id());
        visibleChildren.select();
      });
    });
    const handler = getHandlers().onSelectedGroupsIdsChange;

    if (
      handler &&
      !areArraysEqual(selectedGroupsIds, [...getSelected().groupIds])
    ) {
      handler(selectedGroupsIds, selectedNodesIds);
    }
  }, 0);

  const debouncedEdgeSelection = debounce(() => {
    const selectedEdgesIds = cy.$(SELECTED.edges).map(p => p.id());
    const handler = getHandlers().onSelectedEdgesIdsChange;

    if (
      handler &&
      !areArraysEqual(selectedEdgesIds, [...getSelected().edgeIds])
    ) {
      handler(selectedEdgesIds);
    }
  }, 0);

  cy.on("select unselect", debouncedElementSelection);
  cy.on("select unselect", "node[!__isGroupNode]", debouncedNodeSelection);
  cy.on("select unselect", "node[?__isGroupNode]", debouncedGroupSelection);
  cy.on("select unselect", "edge", debouncedEdgeSelection);

  return () => {
    cy.off("select unselect", debouncedElementSelection);
    cy.off("select unselect", "node[!__isGroupNode]", debouncedNodeSelection);
    cy.off("select unselect", "node[?__isGroupNode]", debouncedGroupSelection);
    cy.off("select unselect", "edge", debouncedEdgeSelection);
  };
}
