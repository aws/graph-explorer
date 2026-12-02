import { isAllowedIconValue } from "@/core/icons";
import { logger, omitFields } from "@/utils";

import type { VertexType } from "../entities";
import type { ShapeStyle, VertexStyleStorage } from "./graphStyles";

import { findUnusableColors, trimColors } from "./colorFields";

/** The widest node border, in canvas units. */
export const MAX_VERTEX_BORDER_WIDTH = 6;

/**
 * Shapes that cytoscape's round-polygon renderer draws incorrectly at small
 * node size (24px): their corner computation degenerates, rendering as a blob
 * and producing invalid edge endpoints that cause edges to disappear. These are
 * kept in {@link SHAPE_STYLES} so older files still parse, but are coerced to
 * their sharp-cornered counterpart at every read boundary.
 *
 * Each broken shape maps to its non-round sibling to preserve the user's
 * visual-differentiation intent (a round-hexagon becomes a hexagon, not a
 * generic rectangle).
 */
const BROKEN_SHAPE_REPLACEMENTS = new Map<ShapeStyle, ShapeStyle>([
  ["round-triangle", "triangle"],
  ["round-pentagon", "pentagon"],
  ["round-hexagon", "hexagon"],
  ["round-heptagon", "heptagon"],
  ["round-octagon", "octagon"],
  ["round-tag", "tag"],
]);

/** Coerces a broken round-polygon shape to its non-round counterpart, passing all others through. */
export function coerceBrokenShape(shape: ShapeStyle): ShapeStyle {
  return BROKEN_SHAPE_REPLACEMENTS.get(shape) ?? shape;
}

/** Clamps a border width to {@link MAX_VERTEX_BORDER_WIDTH}, passing narrower widths through. */
export function clampBorderWidth(borderWidth: number): number {
  return Math.min(borderWidth, MAX_VERTEX_BORDER_WIDTH);
}

const COLOR_FIELDS = [
  "color",
  "borderColor",
] as const satisfies readonly (keyof VertexStyleStorage)[];

const ICON_FIELDS = [
  "iconUrl",
  "iconImageType",
] as const satisfies readonly (keyof VertexStyleStorage)[];

/**
 * The icon fields to drop when the icon is outside the allowlist, so the
 * default icon applies. The app only ever writes allowlisted icons, so this
 * catches hand-edited values, such as a remote url. An empty url means "no
 * icon" and is kept.
 */
function findDisallowedIconFields(
  type: VertexType,
  entry: VertexStyleStorage,
): readonly (typeof ICON_FIELDS)[number][] {
  if (!entry.iconUrl || isAllowedIconValue(entry.iconUrl)) {
    return [];
  }
  logger.warn(
    `[vertex-styles] Unsupported icon "${entry.iconUrl.slice(0, 100)}" for type "${type}", using the default icon`,
  );
  return ICON_FIELDS;
}

/**
 * ReadTransform for vertex style maps: coerces broken round-polygon shapes to
 * their non-round counterpart, clamps border widths to the maximum, trims
 * padded colors, and drops colors that are not colors and icons outside the
 * allowlist at load time.
 * Returns the same reference when nothing needed changing.
 */
export function transformVertexStyles(
  styles: Map<VertexType, VertexStyleStorage>,
): Map<VertexType, VertexStyleStorage> {
  let result: Map<VertexType, VertexStyleStorage> | null = null;

  for (const [type, entry] of styles) {
    const trimmed = trimColors(entry, COLOR_FIELDS);
    const unusableColors = findUnusableColors(trimmed, COLOR_FIELDS);
    for (const { field, value } of unusableColors) {
      if (value) {
        logger.warn(
          `[vertex-styles] Unsupported color "${value.slice(0, 100)}" in ${field} for type "${type}", using the default`,
        );
      }
    }

    let updated = omitFields(trimmed, [
      ...unusableColors.map(c => c.field),
      ...findDisallowedIconFields(type, entry),
    ]);

    if (entry.shape !== undefined) {
      const coerced = coerceBrokenShape(entry.shape);
      if (coerced !== entry.shape) {
        logger.debug(
          `[vertex-styles] Coercing broken shape "${entry.shape}" to "${coerced}" for type "${type}"`,
        );
        updated = { ...updated, shape: coerced };
      }
    }

    if (entry.borderWidth !== undefined) {
      const clamped = clampBorderWidth(entry.borderWidth);
      if (clamped !== entry.borderWidth) {
        logger.debug(
          `[vertex-styles] Clamping border width ${entry.borderWidth} to ${clamped} for type "${type}"`,
        );
        updated = { ...updated, borderWidth: clamped };
      }
    }

    if (updated !== entry) {
      result ??= new Map(styles);
      result.set(type, updated);
    }
  }

  return result ?? styles;
}
