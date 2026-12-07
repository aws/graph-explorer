import { useEffect, useEffectEvent, useRef } from "react";

import type { LayoutName } from "@/core/graphLayout";

import type { CytoscapeType } from "../Graph.model";
import type { LayoutError } from "../layout/LayoutError";
import type { LayoutOverrides } from "../layout/layoutRequest";
import type { LayoutRunner } from "../layout/LayoutRunner";

import { holdsPlacedNodes } from "../layout/holdsPlacedNodes";
import {
  notifyLayoutError,
  reportLayoutRejection,
} from "../layout/notifyLayoutError";

const EMPTY_SET: ReadonlySet<string> = new Set<string>();

interface UseUpdateLayout {
  cy?: CytoscapeType;
  runner?: LayoutRunner;
  layout?: LayoutName;
  additionalLayoutsConfig: { [layoutName: string]: LayoutOverrides };
  useAnimation: boolean;
  onLayoutUpdated?: (cy: CytoscapeType, layout: string) => void;
  onLayoutError?: (error: LayoutError) => void;
  graphStructureVersion: number;
}

/**
 * Performs a layout on the graph when new nodes or edges are added or removed.
 *
 * Previous nodes are held in place by the layout, not locked on the canvas,
 * when `holdsPlacedNodes` says the layout holds them.
 */
function useUpdateLayout({
  cy,
  runner,
  layout,
  additionalLayoutsConfig,
  onLayoutUpdated,
  onLayoutError,
  useAnimation,
  graphStructureVersion,
}: UseUpdateLayout) {
  const previousGraphStructureVersionRef = useRef(graphStructureVersion);

  const onLayoutUpdatedEvent = useEffectEvent(
    (cy: CytoscapeType, layout: string) => onLayoutUpdated?.(cy, layout),
  );
  const onLayoutErrorEvent = useEffectEvent((error: LayoutError) =>
    (onLayoutError ?? notifyLayoutError)(error),
  );

  useEffect(() => {
    // Skip the first graph structure version
    if (!cy || !runner || !layout || graphStructureVersion === 0) {
      return;
    }

    // Hold the nodes the last applied run placed only when the graph changed,
    // that run used this layout, and this layout holds them. A new layout
    // rearranges every node, even when the graph changes before its first run
    // applies.
    const fixedNodeIds =
      previousGraphStructureVersionRef.current !== graphStructureVersion &&
      runner.placedLayoutName === layout &&
      holdsPlacedNodes(layout, useAnimation)
        ? runner.placedNodeIds
        : EMPTY_SET;

    // Perform the layout for any new nodes
    void runner
      .run({
        layoutName: layout,
        overrides: additionalLayoutsConfig[layout] ?? {},
        animate: useAnimation,
        fixedNodeIds,
      })
      .then(
        () => onLayoutUpdatedEvent(cy, layout),
        (error: unknown) => reportLayoutRejection(error, onLayoutErrorEvent),
      );

    // Update the ref for previous state so we can compare the next time the graph is updated
    previousGraphStructureVersionRef.current = graphStructureVersion;
  }, [
    cy,
    runner,
    layout,
    additionalLayoutsConfig,
    useAnimation,
    graphStructureVersion,
  ]);
}

export default useUpdateLayout;
