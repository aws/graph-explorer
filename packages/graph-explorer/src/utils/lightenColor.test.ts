import Color from "color";
import { describe, expect, test } from "vite-plus/test";

import { lightenColor } from "./lightenColor";

const LIGHT_CANVAS = "#eef4ff";

/** The color drawn at 40% opacity over the light canvas, blended in sRGB. */
function compositeOverCanvas(color: string): string {
  return new Color(color).mix(new Color(LIGHT_CANVAS), 0.6).rgb().string();
}

/** Euclidean distance in OKLab, with each axis on its 0..1 scale. */
function oklabDistance(a: string, b: string): number {
  const [l1, a1, b1] = new Color(a).oklab().array();
  const [l2, a2, b2] = new Color(b).oklab().array();
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2) / 100;
}

describe("lightenColor", () => {
  test.each([
    ["#128EE5", "rgb(158, 201, 242)"],
    ["#000", "rgb(134, 134, 134)"],
    ["#fff", "rgb(255, 255, 255)"],
    ["red", "rgb(255, 167, 152)"],
  ])("lightens %s to %s", (color, expected) => {
    expect(lightenColor(color)).toBe(expected);
  });

  test("keeps the alpha", () => {
    expect(lightenColor("rgba(18, 142, 229, 0.5)")).toBe(
      "rgba(158, 201, 242, 0.5)",
    );
  });

  test("returns an unparseable color as is", () => {
    expect(lightenColor("")).toBe("");
    expect(lightenColor("not-a-color")).toBe("not-a-color");
  });

  test("returns a lighter color than the input", () => {
    const [inputLightness] = new Color("#128EE5").oklch().array();
    const [outputLightness] = new Color(lightenColor("#128EE5"))
      .oklch()
      .array();
    expect(outputLightness).toBeGreaterThan(inputLightness);
  });

  test("stays close to the color at 40% opacity over the light canvas", () => {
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
      oklabDistance(lightenColor(color), compositeOverCanvas(color)),
    );
    const mean = distances.reduce((sum, d) => sum + d, 0) / distances.length;
    expect(mean).toBeLessThan(0.025);
    expect(Math.max(...distances)).toBeLessThan(0.045);
  });
});
