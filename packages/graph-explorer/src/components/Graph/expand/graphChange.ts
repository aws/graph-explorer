import type { CytoscapeType } from "../Graph.model";

/** What a graph change added to the canvas. */
export type GraphChange = {
  /** Nodes the change added that the canvas has not shown before. */
  freshIds: string[];
  /** The node that was on the canvas before the change and sits at the most new edges, which is the node the user expanded. None when the change added no new node. */
  anchorId: string | undefined;
  /** The other nodes that were on the canvas before the change and gained an edge. */
  linkedIds: string[];
};

/**
 * Reads what a change added against the nodes and edges on the canvas before it. An edge to a node that came back,
 * such as one a filter hid, is not new.
 */
export function readGraphChange({
  cy,
  previousNodeIds,
  previousEdgeIds,
  isKnown,
}: {
  cy: CytoscapeType;
  previousNodeIds: Set<string>;
  previousEdgeIds: Set<string>;
  isKnown: (id: string) => boolean;
}): GraphChange {
  const freshIds: string[] = [];
  const returningIds = new Set<string>();
  cy.nodes().forEach(node => {
    const id = node.id();
    if (previousNodeIds.has(id)) {
      return;
    }
    if (isKnown(id)) {
      returningIds.add(id);
    } else {
      freshIds.push(id);
    }
  });

  const newEdgeCounts = new Map<string, number>();
  cy.edges().forEach(edge => {
    if (previousEdgeIds.has(edge.id())) {
      return;
    }
    const ends = [edge.source().id(), edge.target().id()];
    if (ends.some(id => returningIds.has(id))) {
      return;
    }
    for (const id of ends) {
      if (previousNodeIds.has(id)) {
        newEdgeCounts.set(id, (newEdgeCounts.get(id) ?? 0) + 1);
      }
    }
  });

  let anchorId: string | undefined;
  let anchorCount = 0;
  if (freshIds.length) {
    for (const [id, count] of newEdgeCounts) {
      if (count > anchorCount) {
        anchorId = id;
        anchorCount = count;
      }
    }
  }
  const linkedIds = [...newEdgeCounts.keys()].filter(id => id !== anchorId);
  return { freshIds, anchorId, linkedIds };
}
