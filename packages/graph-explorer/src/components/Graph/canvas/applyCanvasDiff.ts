import type { CytoscapeType } from "../Graph.model";
import type { CanvasDiff } from "./diffCanvas";

/** Writes a canvas diff to Cytoscape in one batch, so each touched element restyles once. */
export function applyCanvasDiff(cy: CytoscapeType, diff: CanvasDiff): void {
  cy.batch(() => {
    for (const id of diff.edges.removed) {
      cy.$id(id).remove();
    }

    cy.add(diff.nodes.added);
    // Moves run before node removals, which would take an edge still on a removed endpoint with them.
    for (const { id, source, target } of diff.edges.moved) {
      cy.$id(id).move({ source, target });
    }
    for (const id of diff.nodes.removed) {
      cy.$id(id).remove();
    }
    cy.add(diff.edges.added);

    for (const { id, data } of diff.nodes.changed) {
      cy.$id(id).data(data);
    }
    for (const { id, data } of diff.edges.changed) {
      cy.$id(id).data(data);
    }

    for (const { id, outOfFocus } of diff.focusChanges) {
      if (outOfFocus) {
        cy.$id(id).addClass("out-of-focus");
      } else {
        cy.$id(id).removeClass("out-of-focus");
      }
    }
  });
}
