import "cytoscape";

// Cytoscape's bundled typings omit these collection methods, which its runtime has.
declare module "cytoscape" {
  interface CollectionStyle {
    /** Recalculates the style of only these elements. */
    updateStyle(notifyRenderer?: boolean): this;
    /** Puts these elements in the `:active` state, as a press on them does. */
    activate(): this;
  }
}
