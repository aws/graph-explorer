import cytoscape from "cytoscape";
import { describe, expect, onTestFinished, test } from "vite-plus/test";

import { createRecordingCanvasContext } from "@/utils/testing";

import {
  drawMinimapGraph,
  drawMinimapViewport,
  type MinimapGraph,
  readMinimapGraph,
} from "./minimapGraph";

function createGraph(elements: cytoscape.ElementDefinition[]) {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    layout: { name: "preset", fit: false },
    style: [
      {
        selector: "node",
        style: {
          width: 20,
          height: 20,
          "background-color": "#ff0000",
          label: "a very long label that boundingBox() would measure",
        },
      },
      { selector: "node.blue", style: { "background-color": "#0000ff" } },
      { selector: "node.big", style: { width: 60, height: 40 } },
      { selector: ".hidden", style: { display: "none" } },
    ],
    elements,
  });
  onTestFinished(() => cy.destroy());
  return cy;
}

function node(id: string, x: number, y: number, classes = "") {
  return { group: "nodes" as const, data: { id }, position: { x, y }, classes };
}

function edge(id: string, source: string, target: string, classes = "") {
  return { group: "edges" as const, data: { id, source, target }, classes };
}

describe("readMinimapGraph", () => {
  test("reads visible nodes by color and the edges between them", () => {
    const cy = createGraph([
      node("a", 0, 0),
      node("b", 100, 0, "blue"),
      node("c", 200, 50, "big"),
      edge("ab", "a", "b"),
      edge("bc", "b", "c"),
    ]);

    expect(readMinimapGraph(cy)).toStrictEqual({
      bounds: { x1: -10, y1: -10, x2: 230, y2: 70 },
      nodesByColor: new Map([
        [
          "rgb(255,0,0)",
          [
            { x: 0, y: 0, width: 20, height: 20 },
            { x: 200, y: 50, width: 60, height: 40 },
          ],
        ],
        ["rgb(0,0,255)", [{ x: 100, y: 0, width: 20, height: 20 }]],
      ]),
      edges: [
        { x1: 0, y1: 0, x2: 100, y2: 0 },
        { x1: 100, y1: 0, x2: 200, y2: 50 },
      ],
    });
  });

  test("skips hidden nodes, their edges, hidden edges, and loops", () => {
    const cy = createGraph([
      node("a", 0, 0),
      node("b", 100, 0),
      node("hidden", 5000, 5000, "hidden"),
      edge("ab", "a", "b", "hidden"),
      edge("toHidden", "a", "hidden"),
      edge("loop", "a", "a"),
    ]);

    expect(readMinimapGraph(cy)).toStrictEqual({
      bounds: { x1: -10, y1: -10, x2: 110, y2: 10 },
      nodesByColor: new Map([
        [
          "rgb(255,0,0)",
          [
            { x: 0, y: 0, width: 20, height: 20 },
            { x: 100, y: 0, width: 20, height: 20 },
          ],
        ],
      ]),
      edges: [],
    });
  });

  test("has no bounds when every node is hidden", () => {
    const cy = createGraph([node("a", 0, 0, "hidden")]);

    expect(readMinimapGraph(cy).bounds).toBeNull();
  });
});

describe("drawMinimapGraph", () => {
  const transform = { scale: 0.5, offsetX: 10, offsetY: 20 };

  test("strokes each edge, then fills each color's nodes at once", () => {
    const graph: MinimapGraph = {
      bounds: null,
      nodesByColor: new Map([
        [
          "red",
          [
            { x: 0, y: 0, width: 20, height: 20 },
            { x: 100, y: 0, width: 20, height: 20 },
          ],
        ],
        ["blue", [{ x: 0, y: 100, width: 40, height: 30 }]],
      ]),
      edges: [
        { x1: 0, y1: 0, x2: 100, y2: 0 },
        { x1: 0, y1: 0, x2: 0, y2: 100 },
      ],
    };
    const { context, calls } = createRecordingCanvasContext();

    drawMinimapGraph(context, graph, transform, "gray");

    expect(calls).toStrictEqual([
      { op: "beginPath" },
      { op: "moveTo", x: 10, y: 20 },
      { op: "lineTo", x: 60, y: 20 },
      { op: "stroke", strokeStyle: "gray", lineWidth: 1 },
      { op: "beginPath" },
      { op: "moveTo", x: 10, y: 20 },
      { op: "lineTo", x: 10, y: 70 },
      { op: "stroke", strokeStyle: "gray", lineWidth: 1 },
      { op: "beginPath" },
      { op: "moveTo", x: 15, y: 20 },
      { op: "arc", x: 10, y: 20, radius: 5 },
      { op: "moveTo", x: 65, y: 20 },
      { op: "arc", x: 60, y: 20, radius: 5 },
      { op: "fill", fillStyle: "red" },
      { op: "beginPath" },
      { op: "moveTo", x: 20, y: 70 },
      { op: "arc", x: 10, y: 70, radius: 10 },
      { op: "fill", fillStyle: "blue" },
    ]);
    expect(context.globalAlpha).toBe(1);
  });

  test("keeps a node that scales below a pixel visible", () => {
    const graph: MinimapGraph = {
      bounds: null,
      nodesByColor: new Map([["red", [{ x: 0, y: 0, width: 2, height: 2 }]]]),
      edges: [],
    };
    const { context, calls } = createRecordingCanvasContext();

    drawMinimapGraph(
      context,
      graph,
      { scale: 0.01, offsetX: 0, offsetY: 0 },
      "gray",
    );

    expect(calls).toContainEqual({ op: "arc", x: 0, y: 0, radius: 1 });
  });
});

describe("drawMinimapViewport", () => {
  test("tints and outlines the rect in one color", () => {
    const { context, calls } = createRecordingCanvasContext();

    drawMinimapViewport(
      context,
      { x: 10, y: 20, width: 30, height: 40 },
      { color: "black", halo: "white" },
    );

    expect(calls).toStrictEqual([
      {
        op: "fillRect",
        x: 10,
        y: 20,
        width: 30,
        height: 40,
        fillStyle: "black",
      },
      {
        op: "strokeRect",
        x: 10,
        y: 20,
        width: 30,
        height: 40,
        strokeStyle: "white",
        lineWidth: 3.5,
      },
      {
        op: "strokeRect",
        x: 10,
        y: 20,
        width: 30,
        height: 40,
        strokeStyle: "black",
        lineWidth: 1.5,
      },
    ]);
    expect(context.globalAlpha).toBe(1);
  });
});
