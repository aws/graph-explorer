import type { EdgeType, VertexType } from "@/core";

import type { CytoscapeType } from "../Graph.model";

/** The drawn vertex types and drawn edge types whose style values changed. */
export type StaleTypes = {
  vertexTypes: ReadonlySet<VertexType>;
  edgeTypes: ReadonlySet<EdgeType>;
};

/** Re-runs the style mappers of only the nodes of a stale vertex type and the edges of a stale edge type, in one walk of the canvas. */
export function restyleTypes(
  cy: CytoscapeType,
  { vertexTypes, edgeTypes }: StaleTypes,
): void {
  cy.elements()
    .filter(element =>
      (element.isNode() ? vertexTypes : edgeTypes).has(element.data("type")),
    )
    .updateStyle();
}
