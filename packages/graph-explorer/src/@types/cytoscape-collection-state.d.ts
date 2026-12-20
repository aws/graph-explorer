import "cytoscape";

// Cytoscape's bundled typings omit this collection method, which its runtime has.
declare module "cytoscape" {
  interface CollectionStyle {
    /** Puts these elements in the `:active` state, as a press on them does. */
    activate(): this;
  }
}
