import Color from "color";

declare module "color" {
  // color defines a method for each color-convert model, but its types leave out OKLab.
  interface ColorInstance {
    oklab(): ColorInstance;
  }
}

/** How close, on OKLab's 0 to 100 lightness scale, the search gets to the lightest passing shade. */
const LIGHTNESS_PRECISION = 0.01;

// Keyed by every input. Colors come from vertex styles, so the set stays small.
const shades = new Map<string, string>();

/**
 * `color` as is when its WCAG 2 contrast with `background` reaches
 * `minRatio`. Otherwise the lightest darker shade of it, as hex, that does.
 * The shade keeps the color's OKLab a and b and lowers only its lightness, so
 * it reads as the same hue. It only darkens, so `background` must be light
 * enough for black to reach the ratio.
 */
export function ensureContrast(
  color: string,
  background: string,
  minRatio: number,
): string {
  const key = `${color}\u0000${background}\u0000${minRatio}`;
  let shade = shades.get(key);
  if (shade === undefined) {
    shade = darkenToContrast(color, background, minRatio);
    shades.set(key, shade);
  }
  return shade;
}

function darkenToContrast(
  color: string,
  background: string,
  minRatio: number,
): string {
  const backdrop = Color(background);
  if (Color(color).contrast(backdrop) >= minRatio) {
    return color;
  }
  const [lightness, a, b] = Color(color).oklab().array();
  const shadeAt = (l: number) => Color({ okl: l, oka: a, okb: b }).hex();
  // Measured on the hex, so the sRGB clamp and rounding count.
  const passes = (l: number) =>
    Color(shadeAt(l)).contrast(backdrop) >= minRatio;
  let passing = 0;
  let failing = lightness;
  while (failing - passing > LIGHTNESS_PRECISION) {
    const middle = (passing + failing) / 2;
    if (passes(middle)) {
      passing = middle;
    } else {
      failing = middle;
    }
  }
  return shadeAt(passing);
}
