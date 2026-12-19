import { describe, expect, test } from "vite-plus/test";

import {
  clipRect,
  containsPoint,
  fitTransform,
  growToMinimumSize,
  nodeBounds,
  panCenteredOn,
  toMinimapRect,
  toModelPoint,
} from "./minimapGeometry";

const minimapSize = { width: 200, height: 140 };

describe("nodeBounds", () => {
  test("spans every node's box, not only its center", () => {
    expect(
      nodeBounds([
        { x: 0, y: 0, width: 20, height: 10 },
        { x: 100, y: 50, width: 40, height: 40 },
      ]),
    ).toStrictEqual({ x1: -10, y1: -5, x2: 120, y2: 70 });
  });

  test("is the node's own box for a single node", () => {
    expect(nodeBounds([{ x: 30, y: 40, width: 24, height: 24 }])).toStrictEqual(
      { x1: 18, y1: 28, x2: 42, y2: 52 },
    );
  });

  test("is null without nodes", () => {
    expect(nodeBounds([])).toBeNull();
  });
});

describe("fitTransform", () => {
  test("fits the wider side inside the padding and centers the other", () => {
    const transform = fitTransform(
      { x1: 0, y1: 0, x2: 400, y2: 100 },
      minimapSize,
      10,
    );

    expect(transform).toStrictEqual({
      scale: 0.45,
      offsetX: 10,
      offsetY: 47.5,
    });
    expect(
      toMinimapRect({ x1: 0, y1: 0, x2: 400, y2: 100 }, transform),
    ).toStrictEqual({ x: 10, y: 47.5, width: 180, height: 45 });
  });

  test("fits the taller side when the graph is taller than the minimap", () => {
    expect(
      fitTransform({ x1: -50, y1: -100, x2: 50, y2: 100 }, minimapSize, 10),
    ).toStrictEqual({ scale: 0.6, offsetX: 100, offsetY: 70 });
  });

  test("fits a single node", () => {
    const bounds = nodeBounds([{ x: 30, y: 40, width: 20, height: 20 }]);

    expect(bounds && fitTransform(bounds, minimapSize, 10)).toStrictEqual({
      scale: 6,
      offsetX: -80,
      offsetY: -170,
    });
  });

  test("gives zero-size bounds a finite scale, centered on the point", () => {
    const transform = fitTransform(
      { x1: 5, y1: 5, x2: 5, y2: 5 },
      minimapSize,
      10,
    );

    expect(Number.isFinite(transform.scale)).toBe(true);
    expect(
      toMinimapRect({ x1: 5, y1: 5, x2: 5, y2: 5 }, transform),
    ).toStrictEqual({ x: 100, y: 70, width: 0, height: 0 });
  });
});

describe("toModelPoint", () => {
  test("inverts the transform", () => {
    const transform = { scale: 0.5, offsetX: 10, offsetY: 20 };

    expect(toModelPoint({ x: 60, y: 70 }, transform)).toStrictEqual({
      x: 100,
      y: 100,
    });
  });
});

describe("clipRect", () => {
  const canvas = { x: 0, y: 0, ...minimapSize };

  test("keeps a rect that fits", () => {
    const rect = { x: 20, y: 30, width: 50, height: 40 };

    expect(clipRect(rect, canvas)).toStrictEqual(rect);
  });

  test("clips a viewport larger than the graph to the canvas", () => {
    const transform = fitTransform(
      { x1: 0, y1: 0, x2: 100, y2: 100 },
      minimapSize,
      10,
    );
    const zoomedOutViewport = toMinimapRect(
      { x1: -1000, y1: -1000, x2: 1100, y2: 1100 },
      transform,
    );

    expect(clipRect(zoomedOutViewport, canvas)).toStrictEqual(canvas);
  });

  test("clips the part past one edge", () => {
    expect(
      clipRect({ x: 150, y: -20, width: 100, height: 60 }, canvas),
    ).toStrictEqual({ x: 150, y: 0, width: 50, height: 40 });
  });

  test("is null when the rect is outside", () => {
    expect(
      clipRect({ x: 300, y: 0, width: 50, height: 50 }, canvas),
    ).toBeNull();
  });
});

describe("growToMinimumSize", () => {
  test("grows a view smaller than the minimum around its center", () => {
    expect(
      growToMinimumSize({ x: 50, y: 40, width: 0.4, height: 0.2 }, 8),
    ).toStrictEqual({ x: 46.2, y: 36.1, width: 8, height: 8 });
  });

  test("grows only the side that is too short", () => {
    expect(
      growToMinimumSize({ x: 10, y: 40, width: 30, height: 2 }, 8),
    ).toStrictEqual({ x: 10, y: 37, width: 30, height: 8 });
  });

  test("keeps a view already larger than the minimum", () => {
    const rect = { x: 10, y: 20, width: 30, height: 40 };
    expect(growToMinimumSize(rect, 8)).toStrictEqual(rect);
  });
});

describe("containsPoint", () => {
  const rect = { x: 10, y: 10, width: 20, height: 20 };

  test("includes the inside and the edges", () => {
    expect(containsPoint(rect, { x: 20, y: 20 })).toBe(true);
    expect(containsPoint(rect, { x: 10, y: 30 })).toBe(true);
  });

  test("excludes a point outside", () => {
    expect(containsPoint(rect, { x: 31, y: 20 })).toBe(false);
  });
});

describe("panCenteredOn", () => {
  test("puts the model point at the viewport center", () => {
    const zoom = 2;
    const viewport = { width: 800, height: 600 };
    const pan = panCenteredOn({ x: 100, y: 50 }, zoom, viewport);

    expect(pan).toStrictEqual({ x: 200, y: 200 });
    // Cytoscape renders a model point at `model * zoom + pan`.
    expect(100 * zoom + pan.x).toBe(viewport.width / 2);
    expect(50 * zoom + pan.y).toBe(viewport.height / 2);
  });
});
