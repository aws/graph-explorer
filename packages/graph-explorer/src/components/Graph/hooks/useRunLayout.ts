import { useEffect, useEffectEvent, useRef } from "react";

import type { LayoutName } from "@/core/graphLayout";

import type { CytoscapeType, ExpandBehavior } from "../Graph.model";

import { revealWithLayout } from "../expand/camera";
import { type GraphChange, readGraphChange } from "../expand/graphChange";
import { highlight } from "../expand/highlight";
import { createLayout, type LayoutsConfig } from "../helpers/layout";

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
 * Existing nodes are locked when the layout is run, and unlocked when the layout is complete. With `expandBehavior`, an
 * expand also rings the nodes it adds and links, and moves the camera only as far as it needs to show them and the
 * expanded node.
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

  /** What an expand added, for a Graph with expand behavior, ringed when its highlight is on. */
  const readExpand = useEffectEvent(
    (cy: CytoscapeType): GraphChange | undefined => {
      if (!expandBehavior) {
        return undefined;
      }
      const change = readGraphChange({
        cy,
        previousNodeIds: previousNodesRef.current,
        previousEdgeIds: previousEdgesRef.current,
        isKnown: id => expandBehavior.knownNodeIds.has(id),
      });
      if (expandBehavior.highlight) {
        highlight(cy, [...change.freshIds, ...change.linkedIds]);
      }
      return change;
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

    const change = shouldLock ? readExpand(cy) : undefined;

    if (shouldLock) {
      // Lock all the previous nodes
      cy.batch(() => {
        nodesToLock.forEach(node => {
          node.lock();
        });
      });
    }

    const freshIds = change?.freshIds ?? [];
    const anchor = change?.anchorId
      ? cy.getElementById(change.anchorId)
      : undefined;
    if (anchor?.nonempty()) {
      // New nodes grow out of the node they were expanded from.
      const start = anchor.position();
      cy.batch(() => {
        freshIds.forEach(id => cy.getElementById(id).position({ ...start }));
      });
    }

    // Perform the layout for any new nodes
    const finalPositions = new Map<string, cytoscape.Position>();
    const run = createLayout(cy, layout, additionalLayoutsConfig, {
      animate: useAnimation,
      fit: !change,
      onFinalPosition: (node, position) => {
        finalPositions.set(node.id(), position);
      },
    });
    // An expand moves the camera only as far as it needs to show what it added and linked, and only when it added a
    // node the canvas has not shown.
    revealWithLayout(
      cy,
      run,
      freshIds.length && change
        ? [
            ...freshIds,
            ...change.linkedIds,
            ...(change.anchorId ? [change.anchorId] : []),
          ]
        : [],
      finalPositions,
    );
    run.run();
    onLayoutUpdated?.(cy, layout);

    if (shouldLock) {
      // Unlock all the previous nodes
      cy.batch(() => {
        nodesToLock.forEach(node => {
          node.unlock();
        });
      });
    }

    rememberShownNodes(cy);

    // Update the refs for previous state so we can compare the next time the graph is updated
    previousLayoutRef.current = layout;
    previousNodesRef.current = new Set(nodesInGraph.map(node => node.id()));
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
}

export default useUpdateLayout;
