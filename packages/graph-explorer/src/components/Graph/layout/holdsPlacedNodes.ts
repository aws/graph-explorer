import type { LayoutName } from "@/core/graphLayout";

/**
 * Whether a layout run after the graph changes holds the nodes the last run
 * placed, or re-arranges every node.
 */
export function holdsPlacedNodes(
  layoutName: LayoutName,
  animate: boolean,
): boolean {
  // Matches the main-thread layout this replaced, which locked the placed
  // nodes only while the run started: an animated run moved them after the
  // unlock, except fCoSE, which holds them as fixed-node constraints.
  return !animate || layoutName === "F_COSE";
}
