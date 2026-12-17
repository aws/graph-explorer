import { upperFirst } from "lodash";
import { z } from "zod";

/**
 * The graph palette: 12 hues plus gray, each in 3 tones, defined in OKLCH and
 * resolved to sRGB hex per theme. A style stores a token, such as `blue` or
 * `blue-strong`, and each renderer draws the hex this module resolves it to.
 */

/** The hues in grid order. */
export const PALETTE_HUES = [
  "red",
  "orange",
  "amber",
  "lime",
  "green",
  "teal",
  "cyan",
  "sky",
  "blue",
  "indigo",
  "purple",
  "pink",
  "gray",
] as const;
export type PaletteHue = (typeof PALETTE_HUES)[number];

/**
 * How far a color stands out from the canvas, not how light it is, so each
 * theme picks its own lightness for a tone. In grid order, top to bottom.
 */
export const PALETTE_TONES = ["subtle", "base", "strong"] as const;
export type PaletteTone = (typeof PALETTE_TONES)[number];

/** A palette color as stored: the hue alone for the base tone, otherwise `<hue>-<tone>`. */
export type PaletteToken =
  | PaletteHue
  | `${PaletteHue}-subtle`
  | `${PaletteHue}-strong`;

export type PaletteTheme = "light" | "dark";

/**
 * The theme the graph and its previews draw in. Dark mode (issue #645) will
 * replace this constant.
 */
export const GRAPH_PALETTE_THEME: PaletteTheme = "light";

/** The token for a hue in a tone. */
export function paletteToken(hue: PaletteHue, tone: PaletteTone): PaletteToken {
  switch (tone) {
    case "base":
      return hue;
    case "subtle":
      return `${hue}-subtle`;
    case "strong":
      return `${hue}-strong`;
  }
}

// --- Color math (OKLab, Björn Ottosson) ---

/** Linear-light sRGB, each channel 0 to 1 when in gamut. */
type LinearRgb = readonly [number, number, number];

type Oklch = { l: number; c: number; h: number };

function oklchToLinearRgb({ l, c, h }: Oklch): LinearRgb {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ];
}

function inGamut(rgb: LinearRgb): boolean {
  return rgb.every(v => v >= -1e-4 && v <= 1 + 1e-4);
}

/** The most chroma a lightness and hue can take inside sRGB. */
function maxChroma(l: number, h: number): number {
  let lo = 0;
  let hi = 0.4;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(oklchToLinearRgb({ l, c: mid, h }))) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function toSrgbChannel(linear: number): number {
  return linear <= 0.0031308
    ? 12.92 * linear
    : 1.055 * linear ** (1 / 2.4) - 0.055;
}

/** Lowercase 6-digit `#rrggbb`, clamped into sRGB. */
function oklchToHex(color: Oklch): string {
  const channels = oklchToLinearRgb(color).map(v =>
    Math.round(toSrgbChannel(Math.min(1, Math.max(0, v))) * 255)
      .toString(16)
      .padStart(2, "0"),
  );
  return `#${channels.join("")}`;
}

// --- The palette ---

/**
 * Every hue shares one lightness ramp. Only the steps a tone uses are listed;
 * the ramp runs 100 to 900.
 */
type RampStep = 300 | 400 | 500 | 700;

const STEP_L: Record<RampStep, number> = {
  300: 0.82,
  400: 0.73,
  500: 0.62,
  700: 0.48,
};

/** Each step's share of its hue's in-gamut maximum chroma, peaking mid-ramp. */
const STEP_K: Record<RampStep, number> = {
  300: 0.68,
  400: 0.9,
  500: 1,
  700: 0.86,
};

/** Keeps reds and magentas from glowing. */
const CHROMA_CAP = 0.19;

/** The dark theme takes this share of each color's light-theme chroma. */
const DARK_CHROMA = 0.85;

const GRAY_HUE = 262;
const GRAY_CHROMA = 0.012;
const DARK_GRAY_CHROMA = 0.8;

/** Each hue's OKLCH angle, spread by hand to keep neighbors apart. */
const HUE_ANGLE: Record<Exclude<PaletteHue, "gray">, number> = {
  red: 25,
  orange: 52,
  amber: 82,
  lime: 122,
  green: 150,
  teal: 176,
  cyan: 205,
  sky: 230,
  blue: 252,
  indigo: 278,
  purple: 308,
  pink: 348,
};

const TONE_STEP: Record<PaletteTheme, Record<PaletteTone, RampStep>> = {
  light: { subtle: 300, base: 500, strong: 700 },
  dark: { subtle: 700, base: 400, strong: 300 },
};

/**
 * The canvas each theme's tones are measured against: light is
 * `--color-workspace-canvas`, and dark is a stand-in until dark mode defines
 * one.
 */
export const PALETTE_CANVAS: Record<PaletteTheme, string> = {
  light: oklchToHex({ l: 0.966, c: 0.016, h: 262.77 }),
  dark: oklchToHex({ l: 0.2, c: 0.012, h: 262 }),
};

function toneHex(
  hue: PaletteHue,
  tone: PaletteTone,
  theme: PaletteTheme,
): string {
  const l = STEP_L[TONE_STEP[theme][tone]];
  if (hue === "gray") {
    return oklchToHex({
      l,
      c: GRAY_CHROMA * (theme === "dark" ? DARK_GRAY_CHROMA : 1),
      h: GRAY_HUE,
    });
  }
  const h = HUE_ANGLE[hue];
  const k = STEP_K[TONE_STEP[theme][tone]];
  const c =
    Math.min(k * maxChroma(l, h), k * CHROMA_CAP) *
    (theme === "dark" ? DARK_CHROMA : 1);
  return oklchToHex({ l, c, h });
}

type Swatch = {
  hue: PaletteHue;
  tone: PaletteTone;
  hex: Record<PaletteTheme, string>;
};

/** Every token with its hue, tone, and hex per theme, in grid order (hue, then tone). */
const SWATCHES: ReadonlyMap<PaletteToken, Swatch> = new Map(
  PALETTE_HUES.flatMap(hue =>
    PALETTE_TONES.map((tone): [PaletteToken, Swatch] => [
      paletteToken(hue, tone),
      {
        hue,
        tone,
        hex: {
          light: toneHex(hue, tone, "light"),
          dark: toneHex(hue, tone, "dark"),
        },
      },
    ]),
  ),
);

/** Every token, hue by hue in grid order, each hue's tones from subtle to strong. */
export const PALETTE_TOKENS: readonly PaletteToken[] = [...SWATCHES.keys()];

export const paletteTokenSchema = z.enum(PALETTE_TOKENS, {
  error: "value is not a palette color this version of Graph Explorer knows",
});

function swatchOf(token: PaletteToken): Swatch {
  const swatch = SWATCHES.get(token);
  if (!swatch) {
    // The table holds every token, so a miss means the two have drifted apart.
    throw new Error(`No palette swatch for "${token}"`);
  }
  return swatch;
}

/** The token's lowercase 6-digit `#rrggbb` in the theme. */
export function resolvePaletteColor(
  token: PaletteToken,
  theme: PaletteTheme,
): string {
  return swatchOf(token).hex[theme];
}

/** The hue and tone a token names. */
export function paletteTokenParts(token: PaletteToken): {
  hue: PaletteHue;
  tone: PaletteTone;
} {
  const { hue, tone } = swatchOf(token);
  return { hue, tone };
}

/** A token's display name: "Blue" for the base tone, otherwise "Blue subtle" or "Blue strong". */
export function paletteColorName(token: PaletteToken): string {
  const { hue, tone } = swatchOf(token);
  return tone === "base" ? upperFirst(hue) : `${upperFirst(hue)} ${tone}`;
}
