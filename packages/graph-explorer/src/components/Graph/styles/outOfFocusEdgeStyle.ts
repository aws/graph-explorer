import type cytoscape from "cytoscape";

import { HIDDEN_LABEL_FONT_SIZE, OUT_OF_FOCUS_Z_INDEX } from "./outOfFocus";

/** Fades an edge a Table View filter or a focus leaves out, in its own colors and width, with its label hidden. */
const outOfFocusEdgeStyle: cytoscape.Css.Edge = {
  opacity: 0.12,
  "min-zoomed-font-size": HIDDEN_LABEL_FONT_SIZE,
  "z-index": OUT_OF_FOCUS_Z_INDEX,
};

export default outOfFocusEdgeStyle;
