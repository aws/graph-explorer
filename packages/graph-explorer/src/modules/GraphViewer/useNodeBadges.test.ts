// @vitest-environment happy-dom

import { renderHook } from "@testing-library/react";
import cytoscape from "cytoscape";
import { describe, expect, onTestFinished, test, vi } from "vite-plus/test";

import { drawNodeBadges } from "@/components/Graph/canvas/canvasBadges";
import {
  createRenderedVertexId,
  createVertexId,
  createVertexType,
  type RenderedVertex,
  type RenderedVertexId,
} from "@/core";
import {
  createRecordingCanvasContext,
  type RecordedCanvasCall,
} from "@/utils/testing";

import useNodeBadges from "./useNodeBadges";

const CANVAS_COLOR = "oklch(0.966 0.016 262.77)";

type NodeOptions = {
  neighborCount?: number;
  shape?: cytoscape.Css.NodeShape;
  color?: string;
  width?: number;
  height?: number;
};

function nodeData(neighborCount: number): RenderedVertex["data"] {
  const vertexId = createVertexId("v1");
  return {
    id: createRenderedVertexId(vertexId),
    type: createVertexType("airport"),
    vertexId,
    displayName: "DFW",
    displayTypes: "Airport",
    neighborCount,
  };
}

/** A node at (400, 300) on an 800x600 viewport, at a zoom that draws badges. */
function createNode({
  neighborCount = 12,
  shape = "ellipse",
  color = "#128EE5",
  width = 24,
  height = 24,
}: NodeOptions = {}) {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    minZoom: 0.01,
    maxZoom: 5,
    layout: { name: "preset", fit: false },
    style: [
      {
        selector: "node",
        style: { shape, "background-color": color, width, height },
      },
    ],
    elements: [
      {
        group: "nodes",
        data: nodeData(neighborCount),
        position: { x: 400, y: 300 },
      },
    ],
  });
  onTestFinished(() => cy.destroy());
  vi.spyOn(cy, "width").mockReturnValue(800);
  vi.spyOn(cy, "height").mockReturnValue(600);
  return cy;
}

function getRenderer(outOfFocusIds: Set<RenderedVertexId> = new Set()) {
  const { result } = renderHook(() => useNodeBadges());
  return result.current(outOfFocusIds);
}

type DrawnBadge = {
  text: string;
  center: { x: number; y: number };
  size: { width: number; height: number };
  fills: string[];
  strokes: Array<{ strokeStyle: string; lineWidth: number }>;
  textColor: string;
  font: string;
};

/** Each badge drawn: its text, the center of its box, and the styles it painted. */
function drawnBadges(calls: RecordedCanvasCall[]): DrawnBadge[] {
  const badges: DrawnBadge[] = [];
  let corners: Array<{ x: number; y: number }> = [];
  let fills: string[] = [];
  let strokes: DrawnBadge["strokes"] = [];
  for (const call of calls) {
    if (call.op === "beginPath") {
      corners = [];
      fills = [];
      strokes = [];
    } else if (call.op === "arcTo") {
      corners.push({ x: call.x1, y: call.y1 });
    } else if (call.op === "fill") {
      fills.push(call.fillStyle);
    } else if (call.op === "stroke") {
      strokes.push({
        strokeStyle: call.strokeStyle,
        lineWidth: call.lineWidth,
      });
    } else if (call.op === "fillText") {
      const xs = corners.map(corner => corner.x);
      const ys = corners.map(corner => corner.y);
      badges.push({
        text: call.text,
        center: {
          x: (Math.min(...xs) + Math.max(...xs)) / 2,
          y: (Math.min(...ys) + Math.max(...ys)) / 2,
        },
        size: {
          width: Math.max(...xs) - Math.min(...xs),
          height: Math.max(...ys) - Math.min(...ys),
        },
        fills,
        strokes,
        textColor: call.fillStyle,
        font: call.font,
      });
    }
  }
  return badges;
}

function drawCountChip(options: NodeOptions = {}) {
  const cy = createNode(options);
  const recording = createRecordingCanvasContext();
  drawNodeBadges(cy, recording.context, getRenderer());
  return drawnBadges(recording.calls).find(
    badge => badge.text === String(options.neighborCount ?? 12),
  );
}

describe("useNodeBadges", () => {
  test("labels the node with its name, and its types at large zoom", () => {
    const { context } = createRecordingCanvasContext();
    const renderer = getRenderer();
    const body = {
      x: 400,
      y: 300,
      width: 24,
      height: 24,
      shape: "ellipse",
      color: "rgb(18,142,229)",
    };
    const boundingBox = { x: 387, y: 287, width: 26, height: 26 };

    const [medium] = renderer(nodeData(12), boundingBox, {
      context,
      zoomLevel: "medium",
      body,
    });
    const [large] = renderer(nodeData(12), boundingBox, {
      context,
      zoomLevel: "large",
      body,
    });

    const nameBadge = {
      text: "DFW",
      hidden: false,
      anchor: "center",
      fontSize: 7,
      borderRadius: 2,
      backgroundColor: "rgba(29,37,49,0.6)",
      paddingLeft: 2,
      paddingRight: 2,
      paddingBottom: 2,
      paddingTop: 2,
      boundingBox: { x: 400, y: 307, width: "auto", height: "auto" },
    };
    expect({ medium, large }).toStrictEqual({
      medium: { ...nameBadge, title: undefined, maxWidth: 50 },
      large: { ...nameBadge, title: "Airport", maxWidth: 80 },
    });
  });

  // Where cytoscape's canvas outline meets the ray toward the box's top-right corner, from nodeShapes.test.ts.
  test.each([
    { shape: "ellipse", width: 24, height: 24, x: 8.4853, y: -8.4853 },
    { shape: "rectangle", width: 24, height: 24, x: 12, y: -12 },
    { shape: "diamond", width: 24, height: 24, x: 6, y: -6 },
    { shape: "cut-rectangle", width: 24, height: 24, x: 8, y: -8 },
    { shape: "round-rectangle", width: 80, height: 40, x: 36.8, y: -18.4 },
  ] as const)(
    "centers the count chip on the $shape outline at the top-right",
    ({ shape, width, height, x, y }) => {
      const chip = drawCountChip({ shape, width, height });

      expect(chip?.center.x).toBeCloseTo(400 + x, 3);
      expect(chip?.center.y).toBeCloseTo(300 + y, 3);
    },
  );

  test("draws the count on a white chip in a shade of the default vertex color that reaches 4.5:1", () => {
    const chip = drawCountChip({ color: "#128EE5" });

    expect(
      chip && {
        text: chip.text,
        fills: chip.fills,
        strokes: chip.strokes,
        textColor: chip.textColor,
        font: chip.font,
      },
    ).toStrictEqual({
      text: "12",
      fills: ["#ffffff", "#ffffff"],
      strokes: [
        { strokeStyle: CANVAS_COLOR, lineWidth: 2 },
        { strokeStyle: "#0079CF", lineWidth: 0.5 },
        { strokeStyle: "#0079CF", lineWidth: 0.5 },
      ],
      textColor: "#0079CF",
      font: '600 4.5px -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", sans-serif',
    });
  });

  test("draws a one-digit count as a circle and a longer one as a pill", () => {
    const oneDigit = drawCountChip({ neighborCount: 3 });
    const threeDigits = drawCountChip({ neighborCount: 241 });

    expect(oneDigit?.size.width).toBe(oneDigit?.size.height);
    expect(threeDigits?.size.width).toBeGreaterThan(
      threeDigits?.size.height ?? Infinity,
    );
  });

  test("draws the count in a dark vertex color as is", () => {
    const chip = drawCountChip({ color: "#4B0082" });

    expect({
      textColor: chip?.textColor,
      border: chip?.strokes.at(-1)?.strokeStyle,
    }).toStrictEqual({ textColor: "rgb(75,0,130)", border: "rgb(75,0,130)" });
  });

  test("hides the count chip when the node has no unfetched neighbors", () => {
    const cy = createNode({ neighborCount: 0 });
    const recording = createRecordingCanvasContext();

    drawNodeBadges(cy, recording.context, getRenderer());

    expect(drawnBadges(recording.calls).map(badge => badge.text)).toStrictEqual(
      ["DFW"],
    );
  });

  test("hides both badges when the node is out of focus", () => {
    const cy = createNode();
    const recording = createRecordingCanvasContext();

    drawNodeBadges(
      cy,
      recording.context,
      getRenderer(new Set([createRenderedVertexId(createVertexId("v1"))])),
    );

    expect(drawnBadges(recording.calls)).toStrictEqual([]);
  });
});
