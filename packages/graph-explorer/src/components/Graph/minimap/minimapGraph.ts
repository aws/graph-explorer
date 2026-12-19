import type cytoscape from "cytoscape";

import {
  type MinimapTransform,
  type ModelBounds,
  type NodeBox,
  nodeBounds,
  type Rect,
} from "./minimapGeometry";

/** An edge as the segment between its endpoints' centers, in model coordinates. */
export type Segment = { x1: number; y1: number; x2: number; y2: number };

/** What the minimap draws of a graph, read from Cytoscape in model coordinates. */
export type MinimapGraph = {
  /** The box around every visible node, or null when none is visible. */
  bounds: ModelBounds | null;
  /** Visible nodes by fill color, so each color fills in one call. */
  nodesByColor: Map<string, NodeBox[]>;
  /** Visible edges between two different nodes. */
  edges: Segment[];
};

// Smallest dot radius in minimap pixels, so a node stays visible in a large graph.
const MIN_NODE_RADIUS = 1;
/** The fill for a node a Table View filter or a focus fades, since the minimap draws every node at full strength. */
const OUT_OF_FOCUS_COLOR = "rgb(160,160,160)";
const EDGE_ALPHA = 0.35;
const EDGE_LINE_WIDTH = 1;
const VIEWPORT_FILL_ALPHA = 0.06;
export const VIEWPORT_LINE_WIDTH = 1.5;
/** The light line under the outline; also how much of the rectangle the canvas edge must keep. */
export const VIEWPORT_HALO_WIDTH = 3.5;

/**
 * Reads node centers and sizes, fill colors, and edge endpoints. Skips hidden
 * nodes and edges, and measures nodes without their labels, which is much
 * faster than `boundingBox()` on a large graph.
 */
export function readMinimapGraph(cy: cytoscape.Core): MinimapGraph {
  const nodes: NodeBox[] = [];
  const nodesByColor = new Map<string, NodeBox[]>();
  cy.nodes().forEach(node => {
    if (!node.visible()) {
      return;
    }
    const { x, y } = node.position();
    const box = { x, y, width: node.width(), height: node.height() };
    const color: string = node.hasClass("out-of-focus")
      ? OUT_OF_FOCUS_COLOR
      : node.style("background-color");
    nodes.push(box);
    const group = nodesByColor.get(color);
    if (group) {
      group.push(box);
    } else {
      nodesByColor.set(color, [box]);
    }
  });

  const edges: Segment[] = [];
  cy.edges().forEach(edge => {
    if (!edge.visible() || edge.isLoop()) {
      return;
    }
    const source = edge.source().position();
    const target = edge.target().position();
    edges.push({ x1: source.x, y1: source.y, x2: target.x, y2: target.y });
  });

  return { bounds: nodeBounds(nodes), nodesByColor, edges };
}

/** Draws every edge as a faint line, then each color's nodes as one fill of dots. */
export function drawMinimapGraph(
  context: CanvasRenderingContext2D,
  graph: MinimapGraph,
  { scale, offsetX, offsetY }: MinimapTransform,
  edgeColor: string,
) {
  // Each edge strokes on its own. One path of thousands of long, crossing
  // lines strokes several times slower, as measured on a 7,500-edge graph.
  context.globalAlpha = EDGE_ALPHA;
  context.strokeStyle = edgeColor;
  context.lineWidth = EDGE_LINE_WIDTH;
  for (const edge of graph.edges) {
    context.beginPath();
    context.moveTo(edge.x1 * scale + offsetX, edge.y1 * scale + offsetY);
    context.lineTo(edge.x2 * scale + offsetX, edge.y2 * scale + offsetY);
    context.stroke();
  }
  context.globalAlpha = 1;

  for (const [color, nodes] of graph.nodesByColor) {
    context.beginPath();
    for (const node of nodes) {
      const x = node.x * scale + offsetX;
      const y = node.y * scale + offsetY;
      const radius = Math.max(
        (Math.max(node.width, node.height) * scale) / 2,
        MIN_NODE_RADIUS,
      );
      context.moveTo(x + radius, y);
      context.arc(x, y, radius, 0, 2 * Math.PI);
    }
    context.fillStyle = color;
    context.fill();
  }
}

/**
 * Draws the rectangle of the current view, tinted and outlined. The outline
 * sits on a halo so it stays visible over nodes of any color.
 */
export function drawMinimapViewport(
  context: CanvasRenderingContext2D,
  rect: Rect,
  { color, halo }: { color: string; halo: string },
) {
  context.fillStyle = color;
  context.globalAlpha = VIEWPORT_FILL_ALPHA;
  context.fillRect(rect.x, rect.y, rect.width, rect.height);
  context.globalAlpha = 1;
  context.strokeStyle = halo;
  context.lineWidth = VIEWPORT_HALO_WIDTH;
  context.strokeRect(rect.x, rect.y, rect.width, rect.height);
  context.strokeStyle = color;
  context.lineWidth = VIEWPORT_LINE_WIDTH;
  context.strokeRect(rect.x, rect.y, rect.width, rect.height);
}
