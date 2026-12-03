import type { LineStyle } from "@/core";

/**
 * The SVG `stroke-dasharray` for a border cytoscape strokes in `style`, at
 * `scale` pixels per canvas unit. These are cytoscape's default
 * border-dash-pattern and its fixed dotted pattern, which node and label
 * borders share.
 */
export function canvasStrokeDash(
  style: LineStyle,
  scale: number,
): string | undefined {
  switch (style) {
    case "dashed":
      return `${4 * scale} ${2 * scale}`;
    case "dotted":
      return `${1 * scale} ${1 * scale}`;
    case "solid":
      return undefined;
    default: {
      const _exhaustive: never = style;
      return _exhaustive;
    }
  }
}
