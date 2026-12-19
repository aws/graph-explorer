import type cytoscape from "cytoscape";

import type { CytoscapeType } from "../Graph.model";

const HIGHLIGHT_PADDING = 10;
const HIGHLIGHT_OPACITY = 0.5;
/** The ring holds while the expand's nodes settle, then fades. */
const HIGHLIGHT_HOLD_MS = 1350;
const HIGHLIGHT_FADE_MS = 1100;
/** Yellow-400 as hex: Cytoscape does not parse oklch. Yellow stands out from the brand blue the canvas and nodes use. */
const HIGHLIGHT_COLOR = "#FACC15";
const HIGHLIGHT_STYLES =
  "underlay-color underlay-padding underlay-opacity underlay-shape";

type Ring = { nodes: cytoscape.NodeCollection; frame: number };

/** The ring each canvas shows, so the next expand can take it down before drawing its own. */
const rings = new WeakMap<CytoscapeType, Ring>();

/** A soft ring behind each node that fades, drawn as a style bypass so the stylesheet stays put. */
export function highlight(cy: CytoscapeType, ids: string[]) {
  const previous = rings.get(cy);
  if (previous) {
    rings.delete(cy);
    cancelAnimationFrame(previous.frame);
    previous.nodes.removeStyle(HIGHLIGHT_STYLES);
  }
  if (!ids.length) {
    return;
  }
  const idSet = new Set(ids);
  const nodes = cy.nodes().filter(node => idSet.has(node.id()));
  nodes.style({
    "underlay-color": HIGHLIGHT_COLOR,
    "underlay-padding": HIGHLIGHT_PADDING,
    "underlay-opacity": HIGHLIGHT_OPACITY,
    "underlay-shape": "ellipse",
  });
  const fadeAt = performance.now() + HIGHLIGHT_HOLD_MS;
  const ring: Ring = { nodes, frame: requestAnimationFrame(fade) };
  rings.set(cy, ring);

  function fade() {
    if (cy.destroyed()) {
      return;
    }
    const t = (performance.now() - fadeAt) / HIGHLIGHT_FADE_MS;
    if (t >= 1) {
      rings.delete(cy);
      nodes.removeStyle(HIGHLIGHT_STYLES);
      return;
    }
    if (t > 0) {
      nodes.style("underlay-opacity", HIGHLIGHT_OPACITY * (1 - t));
    }
    ring.frame = requestAnimationFrame(fade);
  }
}
