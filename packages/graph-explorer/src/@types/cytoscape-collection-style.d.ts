import "cytoscape";

// Cytoscape's bundled typings omit this collection method, which its runtime has.
declare module "cytoscape" {
  interface CollectionStyle {
    /** Recalculates the style of only these elements. */
    updateStyle(notifyRenderer?: boolean): this;
  }
}
