import Color from "color";
import { describe, expect, test } from "vite-plus/test";

import { ensureContrast } from "./ensureContrast";

const WHITE = "#ffffff";
// WCAG 2 AA for normal text.
const AA = 4.5;
// OKLab a and b may move this much, on color's 0 to 100 scale, when the darker shade clamps to sRGB.
const CLAMP_TOLERANCE = 1;

function contrastOnWhite(color: string): number {
  return Color(color).contrast(Color(WHITE));
}

function oklab(color: string): number[] {
  return Color(color).oklab().array();
}

describe("ensureContrast", () => {
  test.each([
    ["the default vertex color", "#128EE5"],
    ["light yellow", "#FFF59D"],
    ["light cyan", "#80DEEA"],
    ["white", "#FFFFFF"],
    ["mid gray", "#808080"],
  ])("darkens %s in OKLab until it reaches 4.5:1 on white", (_, color) => {
    expect(contrastOnWhite(color)).toBeLessThan(AA);

    const shade = ensureContrast(color, WHITE, AA);

    expect(contrastOnWhite(shade)).toBeGreaterThanOrEqual(AA);
    const [lightness, a, b] = oklab(color);
    const [shadeLightness, shadeA, shadeB] = oklab(shade);
    expect(shadeLightness).toBeLessThan(lightness);
    expect(Math.abs(shadeA - a)).toBeLessThan(CLAMP_TOLERANCE);
    expect(Math.abs(shadeB - b)).toBeLessThan(CLAMP_TOLERANCE);
  });

  test.each(["#128EE5", "#FFF59D", "#80DEEA", "#FFFFFF", "#808080"])(
    "darkens %s no further than it needs",
    color => {
      const [lightness, a, b] = oklab(ensureContrast(color, WHITE, AA));

      const lighter = Color({ okl: lightness + 0.5, oka: a, okb: b }).hex();

      expect(contrastOnWhite(lighter)).toBeLessThan(AA);
    },
  );

  test("returns a color that already reaches the ratio as is", () => {
    expect(ensureContrast("#4B0082", WHITE, AA)).toBe("#4B0082");
    expect(ensureContrast("rgb(75,0,130)", WHITE, AA)).toBe("rgb(75,0,130)");
  });

  test("answers each ratio on its own", () => {
    expect(ensureContrast("#128EE5", WHITE, AA)).not.toBe("#128EE5");

    expect(ensureContrast("#128EE5", WHITE, 3)).toBe("#128EE5");
  });

  test("darkens the rgb() form Cytoscape reports like its hex form", () => {
    expect(ensureContrast("rgb(18,142,229)", WHITE, AA)).toBe(
      ensureContrast("#128EE5", WHITE, AA),
    );
  });
});
