/**
 * Animates opacity alone, so a node or edge fades in and out of focus while a
 * restyle, such as a new color, applies at once. Cytoscape takes the
 * transition from the style an element enters, so the base styles carry it
 * for the fade back to full strength. It changes only opacity, so it stays on
 * under reduced motion.
 */
const fadeTransition = {
  transitionProperty: "opacity",
  transitionDuration: "150ms",
  transitionTimingFunction: "ease-out",
} as const;

export default fadeTransition;
