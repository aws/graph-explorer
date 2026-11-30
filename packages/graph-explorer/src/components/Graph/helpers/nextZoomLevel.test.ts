import { describe, expect, test } from "vite-plus/test";

import { nextZoomLevel } from "./nextZoomLevel";

describe("nextZoomLevel", () => {
  test("zooms in by a fixed ratio", () => {
    expect(nextZoomLevel(1, "in", 0.01, 5)).toBe(1.5);
  });

  test("zooms out by the same ratio", () => {
    expect(nextZoomLevel(1.5, "out", 0.01, 5)).toBe(1);
  });

  test("steps in proportion to the current zoom", () => {
    expect(nextZoomLevel(0.1, "in", 0.01, 5)).toBeCloseTo(0.15);
    expect(nextZoomLevel(0.4, "out", 0.01, 5)).toBeCloseTo(0.2667);
  });

  test("stops at the maximum zoom", () => {
    expect(nextZoomLevel(4, "in", 0.01, 5)).toBe(5);
  });

  test("stops at the minimum zoom", () => {
    expect(nextZoomLevel(0.012, "out", 0.01, 5)).toBe(0.01);
  });
});
