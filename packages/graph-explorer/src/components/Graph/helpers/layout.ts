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
type PositionTransform = (
  node: cytoscape.NodeSingular,
  position: cytoscape.Position,
) => cytoscape.Position;

/** Builds the named Layout over the whole graph; the caller runs it. */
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
    onFinalPosition,
  }: {
    animate: boolean;
    fit: boolean;
    /** Called with the final position of each node the layout moves, as it starts and before any animation runs. */
    onFinalPosition?: (
      node: cytoscape.NodeSingular,
      position: cytoscape.Position,
    ) => void;
  },
) {
  const _layout = {
    ...availableLayoutsConfig[layoutName],
    ...additionalLayoutsConfig[layoutName],
  };
  if (_layout) {
    // oxlint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore: Animate is not a cytoscape.LayoutOption. Need to check
    _layout.animate = animate;
    _layout.fit = fit;
    if (onFinalPosition) {
      const transform: PositionTransform | undefined =
        "transform" in _layout ? _layout.transform : undefined;
      const reportFinal: PositionTransform = (node, position) => {
        const final = transform ? transform(node, position) : position;
        // A layout hands over `false` for a node it leaves where it is, such as a locked one, and can scale that into NaN.
        if (
          typeof final === "object" &&
          Number.isFinite(final.x) &&
          Number.isFinite(final.y)
        ) {
          onFinalPosition(node, final);
        }
        return final;
      };
      Object.assign(_layout, { transform: reportFinal });
    }
    if (layoutName === "F_COSE") {
      // using the fixedNodeConstraint of the newer version of cytoscape-fcose to achieve a better relayout when
      // there are locked nodes
      const nodesToRunLayout = cyReference.nodes("[!__isGroupNode]:locked");
      _layout.fixedNodeConstraint = nodesToRunLayout.map(node => ({
        nodeId: node.data().id,
        position: node.position(),
      }));
    }
    return cyReference.layout(_layout);
  }

  throw new Error(
    "Layout configuration not found, if you are using a custom layout make sure to pass down the" +
      " layout configuration through the additionalLayouts Prop ",
  );
}

export const graphLayouts = Object.keys(availableLayoutsConfig);
