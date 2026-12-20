import type cytoscape from "cytoscape";

import { HIDDEN_LABEL_FONT_SIZE, OUT_OF_FOCUS_Z_INDEX } from "./outOfFocus";

/** Fades a node a Table View filter or a focus leaves out, in its own colors, with its label hidden. */
const outOfFocusNodeStyle: cytoscape.Css.Node = {
  opacity: 0.18,
  "min-zoomed-font-size": HIDDEN_LABEL_FONT_SIZE,
  "z-index": OUT_OF_FOCUS_Z_INDEX,
};

export default outOfFocusNodeStyle;
