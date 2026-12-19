import type { RenderedNodeStyle } from "../Graph.model";

/** Fades a node a Table View filter or a focus leaves out, in its own colors, with its label hidden. */
const outOfFocusNodeStyle: Partial<RenderedNodeStyle> = {
  label: "",
  opacity: 0.18,
};

export default outOfFocusNodeStyle;
