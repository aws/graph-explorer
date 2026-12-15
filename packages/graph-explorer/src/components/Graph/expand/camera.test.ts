import { describe, expect, test } from "vite-plus/test";

import { type CanvasView, REVEAL_PADDING, revealViewport } from "./camera";

const VIEW: CanvasView = {
  width: 800,
  height: 600,
  zoom: 1,
  pan: { x: 0, y: 0 },
  minZoom: 0.01,
};

describe("revealViewport", () => {
  test("keeps the camera still when the box is on screen", () => {
    expect(
      revealViewport(VIEW, { x1: 100, y1: 100, x2: 200, y2: 200 }),
    ).toBeUndefined();
  });

  test("pans the least that brings a box past the right edge inside the padding", () => {
    const viewport = revealViewport(VIEW, {
      x1: 700,
      y1: 100,
      x2: 900,
      y2: 200,
    });

    expect(viewport).toStrictEqual({ zoom: 1, pan: { x: -160, y: 0 } });
    expect(900 + (viewport?.pan.x ?? 0)).toBe(VIEW.width - REVEAL_PADDING);
  });

  test("zooms out around the screen center when the box cannot fit", () => {
    // Too wide to fit, and off the screen center on the axis that fits.
    const box = { x1: -600, y1: 0, x2: 1400, y2: 100 };

    const viewport = revealViewport(VIEW, box);

    const zoom = viewport?.zoom ?? NaN;
    const pan = viewport?.pan ?? { x: NaN, y: NaN };
    expect(zoom).toBeCloseTo(0.34, 9);
    expect((VIEW.width / 2 - pan.x) / zoom).toBeCloseTo(400, 9);
    expect((VIEW.height / 2 - pan.y) / zoom).toBeCloseTo(300, 9);
    expect(box.x1 * zoom + pan.x).toBeGreaterThanOrEqual(REVEAL_PADDING - 1e-9);
    expect(box.x2 * zoom + pan.x).toBeLessThanOrEqual(
      VIEW.width - REVEAL_PADDING + 1e-9,
    );
  });

  test("never zooms out past the minimum zoom", () => {
    const viewport = revealViewport(
      { ...VIEW, minZoom: 0.5 },
      { x1: -5000, y1: -5000, x2: 5000, y2: 5000 },
    );

    expect(viewport?.zoom).toBe(0.5);
  });
});
