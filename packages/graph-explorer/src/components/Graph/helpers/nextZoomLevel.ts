export type ZoomDirection = "in" | "out";

// Matches the old first zoom-in click from zoom 1, and spans the default 0.01–5 range in about 15 clicks.
const ZOOM_STEP = 1.5;

/** The zoom level one zoom click reaches from `current`, kept within `min` and `max`. */
export function nextZoomLevel(
  current: number,
  direction: ZoomDirection,
  min: number,
  max: number,
): number {
  const level = direction === "in" ? current * ZOOM_STEP : current / ZOOM_STEP;
  return Math.min(max, Math.max(min, level));
}
