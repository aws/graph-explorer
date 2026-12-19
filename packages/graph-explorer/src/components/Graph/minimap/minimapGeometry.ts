/** A box in Cytoscape model coordinates. */
export type ModelBounds = { x1: number; y1: number; x2: number; y2: number };

/** Maps model coordinates to minimap pixels: `minimap = model * scale + offset`. */
export type MinimapTransform = {
  scale: number;
  offsetX: number;
  offsetY: number;
};

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Rect = { x: number; y: number; width: number; height: number };

/** A node's center and size in model coordinates. */
export type NodeBox = { x: number; y: number; width: number; height: number };

// The narrowest span `fitTransform` divides by, so one zero-size node still gets a finite scale.
const MIN_MODEL_SPAN = 1;

/** The box around the given nodes, or null when there are none. */
export function nodeBounds(nodes: Iterable<NodeBox>): ModelBounds | null {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const node of nodes) {
    x1 = Math.min(x1, node.x - node.width / 2);
    y1 = Math.min(y1, node.y - node.height / 2);
    x2 = Math.max(x2, node.x + node.width / 2);
    y2 = Math.max(y2, node.y + node.height / 2);
  }
  return x1 === Infinity ? null : { x1, y1, x2, y2 };
}

/** Scales the bounds uniformly to fit the minimap inside the padding, centered. */
export function fitTransform(
  bounds: ModelBounds,
  size: Size,
  padding: number,
): MinimapTransform {
  const spanX = Math.max(bounds.x2 - bounds.x1, MIN_MODEL_SPAN);
  const spanY = Math.max(bounds.y2 - bounds.y1, MIN_MODEL_SPAN);
  const scale = Math.min(
    (size.width - 2 * padding) / spanX,
    (size.height - 2 * padding) / spanY,
  );
  const centerX = (bounds.x1 + bounds.x2) / 2;
  const centerY = (bounds.y1 + bounds.y2) / 2;
  return {
    scale,
    offsetX: size.width / 2 - centerX * scale,
    offsetY: size.height / 2 - centerY * scale,
  };
}

/** The model box in minimap pixels. */
export function toMinimapRect(
  extent: ModelBounds,
  transform: MinimapTransform,
): Rect {
  return {
    x: extent.x1 * transform.scale + transform.offsetX,
    y: extent.y1 * transform.scale + transform.offsetY,
    width: (extent.x2 - extent.x1) * transform.scale,
    height: (extent.y2 - extent.y1) * transform.scale,
  };
}

/** The model point under a minimap pixel. */
export function toModelPoint(point: Point, transform: MinimapTransform): Point {
  return {
    x: (point.x - transform.offsetX) / transform.scale,
    y: (point.y - transform.offsetY) / transform.scale,
  };
}

/** The part of `rect` inside `clip`, or null when they do not overlap. */
export function clipRect(rect: Rect, clip: Rect): Rect | null {
  const x1 = Math.max(rect.x, clip.x);
  const y1 = Math.max(rect.y, clip.y);
  const x2 = Math.min(rect.x + rect.width, clip.x + clip.width);
  const y2 = Math.min(rect.y + rect.height, clip.y + clip.height);
  if (x2 <= x1 || y2 <= y1) {
    return null;
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/**
 * Grows each side of the rect that is shorter than `minimum` to that length,
 * keeping its center, so a view far smaller than the graph still shows.
 */
export function growToMinimumSize(rect: Rect, minimum: number): Rect {
  const width = Math.max(rect.width, minimum);
  const height = Math.max(rect.height, minimum);
  return {
    x: rect.x - (width - rect.width) / 2,
    y: rect.y - (height - rect.height) / 2,
    width,
    height,
  };
}

/** Whether the point lies inside the rect, edges included. */
export function containsPoint(rect: Rect, point: Point): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

/** The Cytoscape pan that puts the model point at the center of the viewport. */
export function panCenteredOn(
  modelPoint: Point,
  zoom: number,
  viewportSize: Size,
): Point {
  return {
    x: viewportSize.width / 2 - modelPoint.x * zoom,
    y: viewportSize.height / 2 - modelPoint.y * zoom,
  };
}
