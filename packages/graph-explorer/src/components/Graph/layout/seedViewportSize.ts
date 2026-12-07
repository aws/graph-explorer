import type cytoscape from "cytoscape";

/** The size of the area a layout fills. */
export type LayoutViewport = { width: number; height: number };

/** Gives a headless Cytoscape the viewport size a layout reads. */
export function seedViewportSize(
  cy: cytoscape.Core,
  size: LayoutViewport,
): void {
  // A headless cy has no container, and cy.width() and cy.height() read this
  // cache, which has no public setter.
  (
    cy as unknown as { _private: { sizeCache: LayoutViewport } }
  )._private.sizeCache = { width: size.width, height: size.height };
}
