import { useEffect, useEffectEvent, useRef } from "react";

import type { LayoutName } from "@/core/graphLayout";

import type { CytoscapeType, ExpandBehavior } from "../Graph.model";

import { createLayout, type LayoutsConfig } from "../helpers/layout";
import {
  placeAfterChange,
  rememberDraggedPositions,
  rememberPositionsAfterLayout,
  settleMotion,
} from "../stableLayout/stableLayout";

interface UseUpdateLayout {
  cy?: CytoscapeType;
  layout?: LayoutName;
  useAnimation: boolean;
  additionalLayoutsConfig: LayoutsConfig;
  onLayoutUpdated?: (cy: CytoscapeType, layout: string) => void;
  graphStructureVersion: number;
  mounted: boolean;
  expandBehavior?: ExpandBehavior;
}

/**
 * Performs a layout on the graph when new nodes or edges are added or removed.
 *
 * Existing nodes are locked when the layout is run, and unlocked when the layout is complete. With `expandBehavior`,
 * added nodes are placed in place instead, and the Layout runs only for a first load or a layout change.
 */
function useUpdateLayout({
  cy,
  layout,
  additionalLayoutsConfig,
  onLayoutUpdated,
  useAnimation,
  graphStructureVersion,
  mounted,
  expandBehavior,
}: UseUpdateLayout) {
  const previousNodesRef = useRef(new Set<string>());
  const previousEdgesRef = useRef(new Set<string>());
  const previousLayoutRef = useRef(layout);
  const previousGraphStructureVersionRef = useRef(graphStructureVersion);

  /**
   * Places the change in place for a Graph with expand behavior, or runs the full Layout when there is nothing to
   * place from or the Layout changed. Returns false without expand behavior.
   */
  const updateWithExpandBehavior = useEffectEvent(
    (cy: CytoscapeType, layout: LayoutName): boolean => {
      if (!expandBehavior) {
        return false;
      }
      const placed =
        previousLayoutRef.current === layout &&
        placeAfterChange({
          cy,
          layout,
          previousNodeIds: previousNodesRef.current,
          previousEdgeIds: previousEdgesRef.current,
          expandBehavior,
        });
      if (!placed) {
        // A glide still running would pull nodes back after the layout moves them.
        settleMotion(cy);
        const run = createLayout(cy, layout, additionalLayoutsConfig, {
          animate: useAnimation,
          fit: true,
        });
        rememberPositionsAfterLayout(cy, run, expandBehavior.positions);
        run.run();
      }
      return true;
    },
  );
  const rememberShownNodes = useEffectEvent((cy: CytoscapeType) => {
    cy.nodes().forEach(node => {
      expandBehavior?.knownNodeIds.add(node.id());
    });
  });

  useEffect(() => {
    // Ensure Cytoscape is mounted and skip the first graph structure version
    if (!cy || !layout || !mounted || graphStructureVersion === 0) {
      return;
    }

    if (updateWithExpandBehavior(cy, layout)) {
      onLayoutUpdated?.(cy, layout);
    } else {
      // Only lock the previous nodes if the layout is the same, the graph has been updated, and there is at least one node.
      const shouldLock =
        previousLayoutRef.current === layout &&
        previousGraphStructureVersionRef.current !== graphStructureVersion &&
        previousNodesRef.current.size > 0;

      // Reduce the number of iterations over the node collection
      const nodesInGraph = cy.nodes();
      const nodesToLock = shouldLock
        ? nodesInGraph.filter(cyNode =>
            previousNodesRef.current.has(cyNode.data().id),
          )
        : [];

      if (shouldLock) {
        // Lock all the previous nodes
        cy.batch(() => {
          nodesToLock.forEach(node => {
            node.lock();
          });
        });
      }

      // Perform the layout for any new nodes
      createLayout(cy, layout, additionalLayoutsConfig, {
        animate: useAnimation,
        fit: true,
      }).run();
      onLayoutUpdated?.(cy, layout);

      if (shouldLock) {
        // Unlock all the previous nodes
        cy.batch(() => {
          nodesToLock.forEach(node => {
            node.unlock();
          });
        });
      }
    }

    rememberShownNodes(cy);

    // Update the refs for previous state so we can compare the next time the graph is updated
    previousLayoutRef.current = layout;
    previousNodesRef.current = new Set(cy.nodes().map(node => node.id()));
    previousEdgesRef.current = new Set(cy.edges().map(edge => edge.id()));
    previousGraphStructureVersionRef.current = graphStructureVersion;
  }, [
    cy,
    layout,
    additionalLayoutsConfig,
    useAnimation,
    onLayoutUpdated,
    graphStructureVersion,
    mounted,
  ]);

  const positions = expandBehavior?.positions;
  useEffect(() => {
    if (!cy || !positions) {
      return;
    }
    return rememberDraggedPositions(cy, positions);
  }, [cy, positions]);
}

export default useUpdateLayout;
