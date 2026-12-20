import Color from "color";
import { describe, expect, test } from "vite-plus/test";

import { lightenColor } from "./lightenColor";

const LIGHT_CANVAS = "#eef4ff";

/** The color drawn at 20% opacity over the light canvas, blended in sRGB. */
function compositeOverCanvas(color: string): string {
  return new Color(color).mix(new Color(LIGHT_CANVAS), 0.8).rgb().string();
}

/** Euclidean distance in OKLab, with each axis on its 0..1 scale. */
function oklabDistance(a: string, b: string): number {
  const [l1, a1, b1] = new Color(a).oklab().array();
  const [l2, a2, b2] = new Color(b).oklab().array();
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2) / 100;
}

describe("lightenColor", () => {
  test.each([
    ["#128EE5", "rgb(201, 222, 242)"],
    ["#000", "rgb(190, 190, 190)"],
    ["#fff", "rgb(255, 255, 255)"],
    ["red", "rgb(254, 205, 197)"],
  ])("lightens %s to %s", (color, expected) => {
    expect(lightenColor(color, "#128EE5")).toBe(expected);
  });

  test.each(["rgba(18, 142, 229, 0.5)", "#128EE580", "#128EE5FF"])(
    "draws %s as the same opaque fill",
    color => {
      expect(lightenColor(color, "#000")).toBe("rgb(201, 222, 242)");
    },
  );

  test.each(["#fefefe", "#fdfdfd", "#f9f9f9", "#fffff0", "#fffefe", "#FCFCE5"])(
    "never draws %s darker than the color itself",
    color => {
      const [inputLightness] = new Color(color).oklch().array();
      const [outputLightness] = new Color(lightenColor(color, color))
        .oklch()
        .array();

      expect(outputLightness).toBeGreaterThanOrEqual(inputLightness);
    },
  );

  test("draws transparent as a solid fill, like every other color", () => {
    expect(lightenColor("transparent", "#128EE5")).toBe("rgb(190, 190, 190)");
  });

  test("lightens the fallback when the color is unparseable", () => {
    expect(lightenColor("", "#128EE5")).toBe("rgb(201, 222, 242)");
    expect(lightenColor("not-a-color", "#128EE5")).toBe("rgb(201, 222, 242)");
  });

  test.each([
    "hsl(0, .%, 50%)",
    "hsl(., 50%, 50%)",
    "rgb(1e309, 0, 0)",
    "hsl(1e308, 1e308%, 50%)",
    "hwb(0 1e308% 10%)",
  ])("draws %s as a valid fill and never throws", color => {
    const fill = lightenColor(color, "#128EE5");

    expect(new Color(fill).rgb().array().every(Number.isFinite)).toBe(true);
  });

  test("lightens the fallback for a color whose channels don't parse to numbers", () => {
    expect(lightenColor("hsl(0, .%, 50%)", "#128EE5")).toBe(
      "rgb(201, 222, 242)",
    );
  });

  test("returns an unparseable fallback as is", () => {
    expect(lightenColor("not-a-color", "also-not")).toBe("also-not");
  });

  test("returns a lighter color than the input", () => {
    const [inputLightness] = new Color("#128EE5").oklch().array();
    const [outputLightness] = new Color(lightenColor("#128EE5", "#128EE5"))
      .oklch()
      .array();
    expect(outputLightness).toBeGreaterThan(inputLightness);
  });

  test("stays close to the color at 20% opacity over the light canvas", () => {
    const colors = [
      "#128ee5",
      "#e612b8",
      "#e66412",
      "#059669",
      "#4f46e5",
      "#e11d48",
      "#6b7280",
      "#0c4a6e",
      "#ffcc00",
      "#000000",
      "#ffffff",
    ];
    const distances = colors.map(color =>
      oklabDistance(lightenColor(color, color), compositeOverCanvas(color)),
    );
    const mean = distances.reduce((sum, d) => sum + d, 0) / distances.length;
    expect(mean).toBeLessThan(0.02);
    expect(Math.max(...distances)).toBeLessThan(0.033);
  });
});
