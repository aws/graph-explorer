import Color, { type ColorInstance } from "color";

/** How far the lightness moves from white, as a share of the color's own distance from white. */
const LIGHTNESS_SPREAD = 0.2;
/** Bends the lightness curve so dark colors lift further than light ones. */
const LIGHTNESS_CURVE = 0.6;
/** The share of the color's chroma the result keeps. */
const CHROMA_SCALE = 0.22;

/**
 * A solid, lighter version of `color`, worked out in OKLCH. The constants
 * approximate the color drawn at 20% opacity over the light canvas (`#eef4ff`).
 * The hue is kept and the alpha dropped, so edges never show through the
 * fill. An unparseable `color` lightens `fallback` instead, and an
 * unparseable `fallback` is returned as is.
 */
export function lightenColor(
  color: string | undefined,
  fallback: string,
): string {
  const parsed = parseColor(color) ?? parseColor(fallback);
  if (!parsed) {
    return fallback;
  }
  const [lightness, chroma, hue] = parsed.oklch().array();
  const distanceFromWhite = 1 - lightness / 100;
  // Near white the curve would land below the color itself, so it never
  // goes darker than the color.
  const lighter = Math.max(
    1 - LIGHTNESS_SPREAD * Math.pow(distanceFromWhite, LIGHTNESS_CURVE),
    lightness / 100,
  );
  // An object keyed by the OKLCH channel labels builds an OKLCH color.
  const fill = new Color({
    okl: lighter * 100,
    okc: chroma * CHROMA_SCALE,
    okh: hue,
  })
    .rgb()
    .string();
  // Rounding to 8-bit channels can still land a near-white fill a hair below
  // the color, so the opaque color itself is the floor.
  const opaque = parsed.alpha(1).rgb().string();
  const fillLightness = oklchLightness(fill);
  const opaqueLightness = oklchLightness(opaque);
  // Rendering must never throw, so a string that doesn't parse back keeps the fill.
  if (fillLightness === undefined || opaqueLightness === undefined) {
    return fill;
  }
  return fillLightness < opaqueLightness ? opaque : fill;
}

function oklchLightness(color: string): number | undefined {
  const [lightness] = parseColor(color)?.oklch().array() ?? [];
  return lightness;
}

function parseColor(color: string | undefined): ColorInstance | undefined {
  // `new Color()` reads a missing value as black, and stored styles can hold
  // an explicit undefined.
  if (!color) {
    return undefined;
  }
  try {
    return new Color(color);
  } catch {
    // `color` has no non-throwing parse; an unparseable value is expected input here.
    return undefined;
  }
}
