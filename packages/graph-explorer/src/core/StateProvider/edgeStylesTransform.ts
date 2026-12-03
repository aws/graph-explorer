import { logger, omitFields } from "@/utils";

import type { EdgeType } from "../entities";
import type { EdgeStyleStorage } from "./graphStyles";

import { findUnusableColors, trimColors } from "./colorFields";
import { clampStyleNumbers } from "./styleNumberBounds";

const COLOR_FIELDS = [
  "labelColor",
  "labelBorderColor",
  "lineColor",
] as const satisfies readonly (keyof EdgeStyleStorage)[];

const NUMBER_FIELDS = [
  "labelBackgroundOpacity",
  "labelBorderWidth",
  "lineThickness",
] as const satisfies readonly (keyof EdgeStyleStorage)[];

/**
 * ReadTransform for edge style maps: trims padded colors, drops colors that
 * are not colors, and clamps numbers into their style dialog ranges at load
 * time. Returns the same reference when nothing needed changing.
 */
export function transformEdgeStyles(
  styles: Map<EdgeType, EdgeStyleStorage>,
): Map<EdgeType, EdgeStyleStorage> {
  let result: Map<EdgeType, EdgeStyleStorage> | null = null;

  for (const [type, entry] of styles) {
    const trimmed = trimColors(entry, COLOR_FIELDS);
    const unusableColors = findUnusableColors(trimmed, COLOR_FIELDS);
    for (const { field, value } of unusableColors) {
      if (value) {
        logger.warn(
          `[edge-styles] Unsupported color "${value.slice(0, 100)}" in ${field} for type "${type}", using the default`,
        );
      }
    }

    const cleaned = clampStyleNumbers(
      omitFields(
        trimmed,
        unusableColors.map(c => c.field),
      ),
      NUMBER_FIELDS,
    );
    if (cleaned !== entry) {
      result ??= new Map(styles);
      result.set(type, cleaned);
    }
  }

  return result ?? styles;
}
