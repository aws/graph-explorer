import type { EntityRawId } from "@/core";
import type { LayoutName } from "@/core/graphLayout";

import type { CytoscapeType } from "../Graph.model";

import { availableLayoutsConfig } from "./layoutConfig";

/** Layout options by Layout name, merged over the built-in options for that Layout. */
export type LayoutsConfig = {
  [layoutName: string]: Partial<cytoscape.LayoutOptions>;
};

type ExpandedCytoscapeLayoutOptions = {
  fixedNodeConstraint?: {
    nodeId: EntityRawId;
    position: { x: number; y: number };
  }[];
};
/** Builds the named Layout over `eles`, or the whole graph; the caller runs it. */
export function createLayout(
  cyReference: CytoscapeType,
  layoutName: LayoutName,
  additionalLayoutsConfig: {
    [layoutName: string]: Partial<
      cytoscape.LayoutOptions & ExpandedCytoscapeLayoutOptions
    >;
  },
  {
    animate,
    fit,
    eles,
  }: { animate: boolean; fit: boolean; eles?: cytoscape.Collection },
) {
  const scope = eles ?? cyReference;
  const _layout = {
    ...availableLayoutsConfig[layoutName],
    ...additionalLayoutsConfig[layoutName],
  };
  if (_layout) {
    // oxlint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore: Animate is not a cytoscape.LayoutOption. Need to check
    _layout.animate = animate;
    _layout.fit = fit;
    if (layoutName === "F_COSE") {
      // using the fixedNodeConstraint of the newer version of cytoscape-fcose to achieve a better relayout when
      // there are locked nodes
      const nodesToRunLayout = scope.nodes("[!__isGroupNode]:locked");
      _layout.fixedNodeConstraint = nodesToRunLayout.map(node => ({
        nodeId: node.data().id,
        position: node.position(),
      }));
    }
    return scope.layout(_layout);
  }

  throw new Error(
    "Layout configuration not found, if you are using a custom layout make sure to pass down the" +
      " layout configuration through the additionalLayouts Prop ",
  );
}

export const graphLayouts = Object.keys(availableLayoutsConfig);
