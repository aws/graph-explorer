import type cytoscape from "cytoscape";

import { useEffect } from "react";

import type { CytoscapeType } from "../Graph.model";

import { restyleTypes, type StaleTypes } from "../canvas/restyleTypes";
import defaultEdgeStyle from "../styles/defaultEdgeStyle";
import defaultNodeStyle from "../styles/defaultNodeStyle";
import defaultSubwayEdgeStyles from "../styles/defaultSubwayEdgeStyles";
import outOfFocusEdgeStyle from "../styles/outOfFocusEdgeStyle";
import outOfFocusNodeStyle from "../styles/outOfFocusNodeStyle";
import selectedEdgeStyle from "../styles/selectedEdgeStyle";
import selectedNodeStyle from "../styles/selectedNodeStyle";
import selectedSubwayEdgeStyles from "../styles/selectedSubwayEdgeStyles";
import toCyEdgeStyle from "../styles/toCyEdgeStyle";
import toCyNodeStyle from "../styles/toCyNodeStyle";

export const getStyles = ({
  styles,
  isSubwayLayout,
  badgesEnabled,
  defaultNodeLabelAttribute,
  hideDefaultNodeLabels,
  defaultEdgeLabelAttribute,
  hideDefaultEdgeLabels,
}: Omit<UseManageStylesProps, "cy" | "subscribeStyles" | "layout"> & {
  isSubwayLayout: boolean;
}) => {
  const rootStyles: cytoscape.StylesheetStyle[] = [];

  if (!hideDefaultNodeLabels) {
    rootStyles.push({
      selector: "node[id]",
      style: { label: "data(id)" },
    });
    rootStyles.push({
      selector: "node[label]",
      style: { label: "data(label)" },
    });
    if (defaultNodeLabelAttribute) {
      rootStyles.push({
        selector: `node[${defaultNodeLabelAttribute}]`,
        style: { label: `data(${defaultNodeLabelAttribute})` },
      });
    }
  }

  if (!hideDefaultEdgeLabels) {
    rootStyles.push({
      selector: "edge[id]",
      style: { label: "data(id)" },
    });
    rootStyles.push({
      selector: "edge[label]",
      style: { label: "data(label)" },
    });
    rootStyles.push({
      selector: "edge[type]",
      style: { label: "data(type)" },
    });

    if (defaultEdgeLabelAttribute) {
      rootStyles.push({
        selector: `edge[${defaultEdgeLabelAttribute}]`,
        style: { label: `data(${defaultEdgeLabelAttribute})` },
      });
    }
  }

  function addDefault(selector: string, style: { [key: string]: unknown }) {
    const stylesWithDefault = styles?.[selector]
      ? { ...style, ...styles?.[selector] }
      : style;
    rootStyles.push({
      selector,
      style: stylesWithDefault,
    });
  }

  // Base styles
  addDefault("node", toCyNodeStyle(defaultNodeStyle));
  if (isSubwayLayout) {
    addDefault("edge", toCyEdgeStyle(defaultSubwayEdgeStyles));
  } else {
    addDefault("edge", toCyEdgeStyle(defaultEdgeStyle));
  }

  if (badgesEnabled === false) {
    rootStyles.push({
      selector: "node",
      style: {
        label: "",
      },
    });
  }

  // External styles
  Object.keys(styles || {}).forEach(rootSelector => {
    rootStyles.push({
      selector: rootSelector,
      style: styles?.[rootSelector] as cytoscape.StylesheetStyle["style"],
    });
  });

  // Selected overrides
  addDefault("node:selected", toCyNodeStyle(selectedNodeStyle));
  addDefault(
    "node.blast-radius-filter-out",
    toCyNodeStyle(outOfFocusNodeStyle),
  );
  addDefault("node.connections-filter-out", toCyNodeStyle(outOfFocusNodeStyle));
  addDefault("node.out-of-focus", toCyNodeStyle(outOfFocusNodeStyle));

  if (isSubwayLayout) {
    addDefault("edge:selected", toCyEdgeStyle(selectedSubwayEdgeStyles));
  } else {
    addDefault("edge:selected", toCyEdgeStyle(selectedEdgeStyle));
  }
  addDefault(
    "edge.blast-radius-filter-out",
    toCyEdgeStyle(outOfFocusEdgeStyle),
  );
  addDefault("edge.connections-filter-out", toCyEdgeStyle(outOfFocusEdgeStyle));
  addDefault("edge.out-of-focus", toCyEdgeStyle(outOfFocusEdgeStyle));

  rootStyles.push({
    selector: "node[__iconUrl]",
    style: {
      "background-image": "data(__iconUrl)",
    },
  });

  return rootStyles;
};

export type StyleValue = string | number | number[];

export type StyleSelector =
  | cytoscape.StylesheetStyle["style"]
  | {
      [key: string]:
        | StyleValue
        | ((element: cytoscape.SingularElementReturnValue) => StyleValue)
        | undefined;
    };

/**
 * Calls `onStale` with the types whose style values changed, whenever a value
 * the style mappers read has changed for a type in `drawnTypes()`, which walks
 * the canvas on every call. Returns the unsubscribe. Supports one subscriber
 * per styles object at a time.
 */
export type StyleSubscriber = (
  onStale: (stale: StaleTypes) => void,
  drawnTypes: () => ReadonlySet<string>,
) => () => void;

/** The types of every node and edge on the canvas, collected in one walk per call. A vertex and an edge type of the same name count as one. */
export function drawnTypesOn(cy: CytoscapeType): () => ReadonlySet<string> {
  return () => {
    const types = new Set<string>();
    cy.elements().forEach(element => {
      const type: string | undefined = element.data("type");
      if (type !== undefined) {
        types.add(type);
      }
    });
    return types;
  };
}

export type UseManageStylesProps = {
  cy?: CytoscapeType;
  styles?: {
    [selector: string]: StyleSelector;
  };
  subscribeStyles?: StyleSubscriber;
  layout: string;
  badgesEnabled?: boolean;
  hideDefaultNodeLabels?: boolean;
  defaultNodeLabelAttribute?: string;
  hideDefaultEdgeLabels?: boolean;
  defaultEdgeLabelAttribute?: string;
};

const useManageStyles = ({
  cy,
  styles,
  subscribeStyles,
  layout,
  badgesEnabled,
  hideDefaultEdgeLabels,
  defaultNodeLabelAttribute,
  hideDefaultNodeLabels,
  defaultEdgeLabelAttribute,
}: UseManageStylesProps) => {
  // The stylesheet only reads whether the layout is Subway, so other layout switches keep it.
  const isSubwayLayout = layout.includes("SUBWAY_");
  useEffect(() => {
    if (cy) {
      const newStyles = getStyles({
        styles,
        isSubwayLayout,
        badgesEnabled,
        defaultNodeLabelAttribute,
        hideDefaultEdgeLabels,
        defaultEdgeLabelAttribute,
        hideDefaultNodeLabels,
      });
      cy.style(newStyles);
    }
  }, [
    cy,
    styles,
    isSubwayLayout,
    hideDefaultEdgeLabels,
    hideDefaultNodeLabels,
    badgesEnabled,
    defaultNodeLabelAttribute,
    defaultEdgeLabelAttribute,
  ]);

  useEffect(() => {
    if (!cy || !subscribeStyles) {
      return;
    }
    // Re-runs the stale types' mappers without rebuilding the stylesheet.
    return subscribeStyles(stale => restyleTypes(cy, stale), drawnTypesOn(cy));
  }, [cy, subscribeStyles]);
};

export default useManageStyles;
