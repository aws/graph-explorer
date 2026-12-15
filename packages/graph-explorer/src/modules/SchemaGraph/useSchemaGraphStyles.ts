import useGraphStyles, {
  type GraphStyles,
} from "@/modules/GraphViewer/useGraphStyles";

/**
 * Returns Cytoscape styles for the schema graph with node and edge labels displayed.
 * Extends base graph styles with label configurations.
 */
export function useSchemaGraphStyles(): GraphStyles {
  const { styles, subscribeStyles } = useGraphStyles();

  return {
    styles: {
      ...styles,
      node: {
        label: "data(displayLabel)",
      },
      edge: {
        label: "data(displayLabel)",
      },
    },
    subscribeStyles,
  };
}
