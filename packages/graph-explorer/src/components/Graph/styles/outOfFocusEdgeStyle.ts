import type { RenderedEdgeStyle } from "../Graph.model";

/** Fades an edge a Table View filter or a focus leaves out, in its own colors and width, with its label hidden. */
const outOfFocusEdgeStyle: Partial<RenderedEdgeStyle> = {
  label: "",
  opacity: 0.12,
};

export default outOfFocusEdgeStyle;
