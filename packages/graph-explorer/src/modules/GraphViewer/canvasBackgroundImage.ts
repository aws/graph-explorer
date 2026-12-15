import type { VertexStyle } from "@/core";

import {
  classifyIconSource,
  iconRegistry,
  iconSourceId,
  toCanvasBackgroundImage,
} from "@/core/icons";

type IconStyle = Pick<VertexStyle, "iconUrl" | "iconImageType">;

/** Starts resolving every style's icon in one registry request, so many new icons publish once. */
export function requestCanvasIcons(styles: Iterable<IconStyle>): void {
  iconRegistry.request(Array.from(styles, style => classifyIconSource(style)));
}

/**
 * A vertex style's cytoscape `background-image`: `"none"` when it has no icon
 * or its icon cannot resolve, `null` while its icon is unresolved. Reads only
 * icons already requested with `requestCanvasIcons`.
 */
export function canvasBackgroundImage(
  style: IconStyle & Pick<VertexStyle, "color">,
): string | null {
  const id = iconSourceId(classifyIconSource(style));
  if (id === null || iconRegistry.isUnresolvable(id)) {
    return "none";
  }
  const icon = iconRegistry.getSnapshot().get(id);
  return icon ? toCanvasBackgroundImage(icon, style.color) : null;
}
