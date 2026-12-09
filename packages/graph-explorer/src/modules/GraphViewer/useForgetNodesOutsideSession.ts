import { useAtomValue } from "jotai";
import { useEffect } from "react";

import { createRenderedVertexId, nodesAtom } from "@/core";

/**
 * Forgets the nodes that left the session, so a node removed from the view comes back as new, while a node a filter
 * hid stays known.
 */
export function useForgetNodesOutsideSession(knownNodeIds: Set<string>) {
  const nodes = useAtomValue(nodesAtom);

  useEffect(() => {
    const inSession = new Set<string>(
      Array.from(nodes.keys(), createRenderedVertexId),
    );
    for (const id of knownNodeIds) {
      if (!inSession.has(id)) {
        knownNodeIds.delete(id);
      }
    }
  }, [knownNodeIds, nodes]);
}
