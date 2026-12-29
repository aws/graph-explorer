import type cytoscape from "cytoscape";

/**
 * Hides an out-of-focus label by raising the smallest font size Cytoscape
 * draws, not by clearing the label. Clearing it makes Cytoscape measure every
 * faded element's bounds again, which doubles the time a focus takes on a
 * large canvas.
 */
export const HIDDEN_LABEL_FONT_SIZE = 10_000;

/**
 * Draws out-of-focus elements below the rest. A semi-transparent arrowhead
 * clears the pixels under it before Cytoscape draws it, so a faded arrowhead
 * drawn later would cut a hole in an edge still in focus.
 */
export const OUT_OF_FOCUS_Z_INDEX = -1;

/**
 * The most elements a canvas animates a fade on. Each animation frame redraws
 * the whole canvas, so above this count the frames take longer than the fade
 * and the animation only adds to the wait.
 */
export const FADE_ANIMATION_LIMIT = 1_000;

/**
 * Animates opacity alone, so a node or edge fades in and out of focus while a
 * restyle, such as a new color, applies at once. Cytoscape takes the
 * transition from the style an element enters, so it covers every element in
 * both directions. It changes only opacity, so it stays on under reduced
 * motion.
 */
export const FADE_TRANSITION_RULE: cytoscape.StylesheetStyle = {
  selector: "node, edge",
  style: {
    "transition-property": "opacity",
    "transition-duration": 150,
    "transition-timing-function": "ease-out",
  },
};
