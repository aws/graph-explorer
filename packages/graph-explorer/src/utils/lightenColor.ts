import Color, { type ColorInstance } from "color";

/** How far the lightness moves from white, as a share of the color's own distance from white. */
const LIGHTNESS_SPREAD = 0.38;
/** Bends the lightness curve so dark colors lift further than light ones. */
const LIGHTNESS_CURVE = 0.75;
/** The share of the color's chroma the result keeps. */
const CHROMA_SCALE = 0.45;

/**
 * A solid, lighter version of `color`, worked out in OKLCH. The constants
 * approximate the color drawn at 40% opacity over the light canvas (`#eef4ff`).
 * The hue and alpha are kept. An unparseable color is returned as is, so the
 * caller's own fallback still applies.
 */
export function lightenColor(color: string): string {
  let parsed: ColorInstance;
  try {
    parsed = new Color(color);
  } catch {
    // `color` has no non-throwing parse; an unparseable value is expected input here.
    return color;
  }
  const [lightness, chroma, hue] = parsed.oklch().array();
  const distanceFromWhite = 1 - lightness / 100;
  const lighter =
    1 - LIGHTNESS_SPREAD * Math.pow(distanceFromWhite, LIGHTNESS_CURVE);
  // An object keyed by the OKLCH channel labels builds an OKLCH color.
  return new Color({
    okl: lighter * 100,
    okc: chroma * CHROMA_SCALE,
    okh: hue,
    alpha: parsed.alpha(),
  })
    .rgb()
    .string();
}
