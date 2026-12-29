import Color from "color";
import { describe, expect, test } from "vite-plus/test";

import {
  PALETTE_CANVAS,
  PALETTE_HUES,
  PALETTE_TOKENS,
  PALETTE_TONES,
  type PaletteToken,
  paletteColorName,
  paletteToken,
  paletteTokenParts,
  paletteTokenSchema,
  resolvePaletteColor,
} from "./palette";

/**
 * The resolved hex of every token in light and dark, from the palette
 * prototype that chose these values. A change here changes what every saved
 * token draws.
 */
const EXPECTED: [PaletteToken, string, string][] = [
  ["red-subtle", "#eeb3ae", "#9d3533"],
  ["red", "#e24947", "#ed867f"],
  ["red-strong", "#a6272a", "#e8b6b1"],
  ["orange-subtle", "#edb796", "#854e29"],
  ["orange", "#ce6400", "#ed8b4b"],
  ["orange-strong", "#8b4a1b", "#e8b99d"],
  ["amber-subtle", "#e9bd68", "#72592a"],
  ["amber", "#ac7d00", "#cca04b"],
  ["amber-strong", "#75581c", "#e4be79"],
  ["lime-subtle", "#b6d16f", "#56652a"],
  ["lime", "#779300", "#9ab54c"],
  ["lime-strong", "#54661c", "#b8d07e"],
  ["green-subtle", "#83dc97", "#2f6d3f"],
  ["green", "#00a149", "#5ac175"],
  ["green-strong", "#206f39", "#8fd89e"],
  ["teal-subtle", "#72dac1", "#2f6a5c"],
  ["teal", "#009c83", "#53bda5"],
  ["teal-strong", "#206c5c", "#82d7c2"],
  ["cyan-subtle", "#72d6e1", "#2f676e"],
  ["cyan", "#0098a4", "#53b9c4"],
  ["cyan-strong", "#206970", "#82d4dd"],
  ["sky-subtle", "#90ceed", "#2e657e"],
  ["sky", "#0093c2", "#52b4e0"],
  ["sky-strong", "#1f6683", "#99cde7"],
  ["blue-subtle", "#a7c7ed", "#2c6097"],
  ["blue", "#0087f1", "#73aceb"],
  ["blue-strong", "#1d5fa1", "#acc7e7"],
  ["indigo-subtle", "#bac1ed", "#4e51aa"],
  ["indigo", "#6f73f5", "#98a1eb"],
  ["indigo-strong", "#4c4db7", "#bcc1e7"],
  ["purple-subtle", "#d2b7ed", "#734399"],
  ["purple", "#a65fdc", "#c08eeb"],
  ["purple-strong", "#773ca3", "#d0b9e7"],
  ["pink-subtle", "#eeaece", "#93366b"],
  ["pink", "#d34a9a", "#e97fb8"],
  ["pink-strong", "#9a296e", "#e8b2cc"],
  ["gray-subtle", "#c0c4cc", "#5b5e63"],
  ["gray", "#82868e", "#a4a8ae"],
  ["gray-strong", "#5a5e65", "#c1c4ca"],
];

function contrastWithLightCanvas(token: PaletteToken): number {
  return new Color(resolvePaletteColor(token, "light")).contrast(
    new Color(PALETTE_CANVAS.light),
  );
}

function tokensInTone(tone: (typeof PALETTE_TONES)[number]): PaletteToken[] {
  return PALETTE_HUES.map(hue => paletteToken(hue, tone));
}

describe("palette tokens", () => {
  test("lists 39 unique tokens in grid order", () => {
    expect(PALETTE_TOKENS).toStrictEqual(EXPECTED.map(([token]) => token));
    expect(new Set(PALETTE_TOKENS).size).toBe(39);
  });

  test("names the hues in grid order", () => {
    expect(PALETTE_HUES).toStrictEqual([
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
    ]);
    expect(PALETTE_TONES).toStrictEqual(["subtle", "base", "strong"]);
  });

  test.each(PALETTE_TOKENS)("splits %s back into its hue and tone", token => {
    const { hue, tone } = paletteTokenParts(token);

    expect(paletteToken(hue, tone)).toBe(token);
  });

  test.each([
    ["blue", "Blue"],
    ["blue-subtle", "Blue subtle"],
    ["blue-strong", "Blue strong"],
    ["gray", "Gray"],
  ] as const)("names %s %j", (token, name) => {
    expect(paletteColorName(token)).toBe(name);
  });
});

describe("paletteTokenSchema", () => {
  test.each(PALETTE_TOKENS)("accepts %s", token => {
    expect(paletteTokenSchema.parse(token)).toBe(token);
  });

  test.each(["mauve", "Blue", "blue-base", "#0087f1", ""])(
    "rejects %j",
    value => {
      const result = paletteTokenSchema.safeParse(value);

      expect(result.error?.issues[0].message).toBe(
        "value is not a palette color this version of Graph Explorer knows",
      );
    },
  );
});

describe("resolvePaletteColor", () => {
  test.each(EXPECTED)(
    "resolves %s to %s light and %s dark",
    (token, light, dark) => {
      expect(resolvePaletteColor(token, "light")).toBe(light);
      expect(resolvePaletteColor(token, "dark")).toBe(dark);
    },
  );

  test("resolves every token to lowercase 6-digit hex in both themes", () => {
    for (const token of PALETTE_TOKENS) {
      expect(resolvePaletteColor(token, "light")).toMatch(/^#[0-9a-f]{6}$/);
      expect(resolvePaletteColor(token, "dark")).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe("contrast against the canvas", () => {
  test("measures against the workspace canvas", () => {
    // --color-workspace-canvas is brand-50, oklch(0.966 0.016 262.77).
    expect(PALETTE_CANVAS).toStrictEqual({
      light: "#eef4ff",
      dark: "#13161c",
    });
  });

  // WCAG 1.4.11 asks 3:1 for graphics, which a vertex fill is.
  test.each(tokensInTone("base"))(
    "%s reaches 3:1 on the light canvas",
    token => {
      expect(contrastWithLightCanvas(token)).toBeGreaterThanOrEqual(3);
    },
  );

  // WCAG 1.4.3 asks 4.5:1 for text, so a strong tone works as label text.
  test.each(tokensInTone("strong"))(
    "%s reaches 4.5:1 on the light canvas",
    token => {
      expect(contrastWithLightCanvas(token)).toBeGreaterThanOrEqual(4.5);
    },
  );
});
