import cytoscape from "cytoscape";
import { describe, expect, it } from "vite-plus/test";

import { SHAPE_STYLES } from "@/core";

import { getTopRightOutlinePoint, resolveShapeGeometry } from "./nodeShapes";

describe("resolveShapeGeometry", () => {
  const SIZE = 96;

  describe("sharp polygons", () => {
    it.each([
      "triangle",
      "rectangle",
      "square",
      "pentagon",
      "hexagon",
      "heptagon",
      "octagon",
      "diamond",
      "star",
      "vee",
      "rhomboid",
      "tag",
      "concave-hexagon",
    ])("%s resolves to a polygon with valid points", shape => {
      const result = resolveShapeGeometry(shape, SIZE);
      expect.assert(result.type === "polygon");
      expect(result.points.length).toBeGreaterThan(0);
      const points = result.points;
      const coords = points.split(" ").map(p => p.split(",").map(Number));
      for (const [x, y] of coords) {
        expect(x).toBeGreaterThanOrEqual(-0.01);
        expect(x).toBeLessThanOrEqual(SIZE + 0.01);
        expect(y).toBeGreaterThanOrEqual(-0.01);
        expect(y).toBeLessThanOrEqual(SIZE + 0.01);
      }
    });
  });

  describe("round polygons", () => {
    it.each([
      "round-triangle",
      "round-pentagon",
      "round-hexagon",
      "round-heptagon",
      "round-octagon",
      "round-diamond",
      "round-tag",
    ])("%s resolves to a round-polygon with arcs", shape => {
      const result = resolveShapeGeometry(shape, SIZE);
      expect.assert(result.type === "round-polygon");
      expect(result.path).toMatch(/^M /);
      expect(result.path).toMatch(/ Z$/);
      expect(result.path).toMatch(/ A /);
    });
  });

  describe("round-rectangle", () => {
    it.each(["round-rectangle", "roundrectangle"])(
      "%s resolves to round-rectangle",
      shape => {
        const result = resolveShapeGeometry(shape, SIZE);
        expect.assert(result.type === "round-rectangle");
        expect(result.path).toMatch(/^M /);
        expect(result.path).toMatch(/ A /);
      },
    );
  });

  describe("cut-rectangle", () => {
    it("resolves with chamfered corners", () => {
      const result = resolveShapeGeometry("cut-rectangle", SIZE);
      expect.assert(result.type === "cut-rectangle");
      expect(result.path).toMatch(/^M /);
      expect(result.path).toMatch(/ Z$/);
      expect(result.path).not.toMatch(/ A /);
    });
  });

  describe("barrel", () => {
    it("resolves with quadratic curves", () => {
      const result = resolveShapeGeometry("barrel", SIZE);
      expect.assert(result.type === "barrel");
      expect(result.path).toMatch(/^M /);
      expect(result.path).toMatch(/ Q /);
    });
  });

  describe("ellipse", () => {
    it("resolves for ellipse and unknown shapes", () => {
      expect(resolveShapeGeometry("ellipse", SIZE).type).toBe("ellipse");
      expect(resolveShapeGeometry("unknown-shape", SIZE).type).toBe("ellipse");
    });
  });

  describe("all SHAPE_STYLES values produce geometry", () => {
    const ALL_SHAPES = [
      "rectangle",
      "roundrectangle",
      "ellipse",
      "triangle",
      "pentagon",
      "hexagon",
      "heptagon",
      "octagon",
      "star",
      "barrel",
      "diamond",
      "vee",
      "rhomboid",
      "tag",
      "round-rectangle",
      "round-triangle",
      "round-diamond",
      "round-pentagon",
      "round-hexagon",
      "round-heptagon",
      "round-octagon",
      "round-tag",
      "cut-rectangle",
      "concave-hexagon",
    ];

    it.each(ALL_SHAPES)("%s resolves without error", shape => {
      const result = resolveShapeGeometry(shape, SIZE);
      expect(result).toBeDefined();
      expect(result.type).toBeTruthy();
    });
  });
});

type Point = { x: number; y: number };

type PathCommand =
  | { op: "moveTo" | "lineTo"; x: number; y: number }
  | { op: "quadraticCurveTo"; cpx: number; cpy: number; x: number; y: number }
  | { op: "beginPath" | "closePath" };

type PathRecorder = {
  [Op in PathCommand["op"]]: (...args: number[]) => void;
};

/** The internals of cytoscape's canvas renderer that serve as the oracle. */
type CanvasRendererInternals = {
  registerNodeShapes(): void;
  nodeShapes: Record<
    string,
    {
      intersectLine(
        nodeX: number,
        nodeY: number,
        width: number,
        height: number,
        x: number,
        y: number,
        padding: number,
        cornerRadius: "auto",
        rs: object,
      ): number[];
    }
  >;
  drawBarrelPath(
    context: PathRecorder,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void;
};

function isRendererClass(
  value: unknown,
): value is { prototype: CanvasRendererInternals } {
  return typeof value === "function" && "registerNodeShapes" in value.prototype;
}

/** The canvas renderer's prototype, whose shape geometry needs no canvas. */
function createCanvasRenderer(): CanvasRendererInternals {
  const Renderer = cytoscape("renderer", "canvas");
  expect.assert(isRendererClass(Renderer));
  const renderer: CanvasRendererInternals = Object.create(Renderer.prototype);
  renderer.registerNodeShapes();
  return renderer;
}

/** The crossing nearest the center among those on the top-right side. */
function nearestCrossing(coordinates: number[]): Point {
  const crossings: Point[] = [];
  for (let i = 0; i < coordinates.length; i += 2) {
    if (coordinates[i] > 0) {
      crossings.push({ x: coordinates[i], y: coordinates[i + 1] });
    }
  }
  expect(crossings.length).toBeGreaterThan(0);
  return crossings.reduce((nearest, crossing) =>
    Math.hypot(crossing.x, crossing.y) < Math.hypot(nearest.x, nearest.y)
      ? crossing
      : nearest,
  );
}

function recordPath(draw: (context: PathRecorder) => void): PathCommand[] {
  const commands: PathCommand[] = [];
  draw({
    beginPath: () => commands.push({ op: "beginPath" }),
    closePath: () => commands.push({ op: "closePath" }),
    moveTo: (x, y) => commands.push({ op: "moveTo", x, y }),
    lineTo: (x, y) => commands.push({ op: "lineTo", x, y }),
    quadraticCurveTo: (cpx, cpy, x, y) =>
      commands.push({ op: "quadraticCurveTo", cpx, cpy, x, y }),
  });
  return commands;
}

/** Distance from `point` to the path, sampling each segment and curve finely. */
function distanceToPath(point: Point, commands: PathCommand[]): number {
  const SAMPLES = 10_000;
  let start: Point = { x: 0, y: 0 };
  let current: Point = { x: 0, y: 0 };
  let distance = Infinity;
  const sample = (at: (t: number) => Point) => {
    for (let i = 0; i <= SAMPLES; i++) {
      const p = at(i / SAMPLES);
      distance = Math.min(distance, Math.hypot(p.x - point.x, p.y - point.y));
    }
  };
  const line = (from: Point, to: Point) =>
    sample(t => ({
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
    }));
  for (const command of commands) {
    if (command.op === "moveTo") {
      start = current = { x: command.x, y: command.y };
    } else if (command.op === "lineTo") {
      line(current, command);
      current = { x: command.x, y: command.y };
    } else if (command.op === "quadraticCurveTo") {
      const from = current;
      sample(t => ({
        x:
          (1 - t) ** 2 * from.x +
          2 * t * (1 - t) * command.cpx +
          t ** 2 * command.x,
        y:
          (1 - t) ** 2 * from.y +
          2 * t * (1 - t) * command.cpy +
          t ** 2 * command.y,
      }));
      current = { x: command.x, y: command.y };
    } else if (command.op === "closePath") {
      line(current, start);
      current = start;
    }
  }
  return distance;
}

describe("getTopRightOutlinePoint", () => {
  const renderer = createCanvasRenderer();
  // 24x24 is the app's node size. 80x40 reaches the round-rectangle radius cap, and 480x320 the round-polygon radius and barrel offset caps.
  const SIZES = [
    [24, 24],
    [80, 40],
    [480, 320],
  ] as const;
  // toBeCloseTo with 1 digit allows less than 0.05 on each axis.
  const DIGITS = 1;

  it.each(
    SHAPE_STYLES.filter(shape => shape !== "barrel").flatMap(shape =>
      SIZES.map(([width, height]) => [shape, width, height] as const),
    ),
  )(
    "%s at %ix%i sits where cytoscape's ray toward the box corner crosses the outline",
    (shape, width, height) => {
      const expected = nearestCrossing(
        renderer.nodeShapes[shape].intersectLine(
          0,
          0,
          width,
          height,
          10 * width,
          -10 * height,
          0,
          "auto",
          {},
        ),
      );

      const point = getTopRightOutlinePoint(shape, width, height);

      expect(point.x).toBeCloseTo(expected.x, DIGITS);
      expect(point.y).toBeCloseTo(expected.y, DIGITS);
    },
  );

  // Cytoscape's barrel intersectLine approximates each curve with three chords and a different control point, so it misses the drawn curve by about 0.15 at 24x24.
  it.each(SIZES)(
    "barrel at %ix%i sits on the outline cytoscape draws, toward the box corner",
    (width, height) => {
      const drawn = recordPath(context =>
        renderer.drawBarrelPath(context, 0, 0, width, height),
      );

      const point = getTopRightOutlinePoint("barrel", width, height);

      expect(point.x).toBeGreaterThan(0);
      expect(point.y * width).toBeCloseTo(-point.x * height, 6);
      expect(distanceToPath(point, drawn)).toBeLessThan(0.05);
    },
  );

  it("places an unknown shape on the ellipse", () => {
    expect(getTopRightOutlinePoint("unknown-shape", 80, 40)).toStrictEqual(
      getTopRightOutlinePoint("ellipse", 80, 40),
    );
  });
});
