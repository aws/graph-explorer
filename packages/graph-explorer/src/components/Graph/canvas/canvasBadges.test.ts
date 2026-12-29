import cytoscape from "cytoscape";
import {
  describe,
  expect,
  type Mock,
  onTestFinished,
  test,
  vi,
} from "vite-plus/test";

import { createRecordingCanvasContext } from "@/utils/testing";

import { type BadgeRenderer, drawNodeBadges } from "./canvasBadges";

function createViewport(
  nodes: Array<{ id: string; x: number; y: number }>,
  zoom = 1,
) {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    minZoom: 0.01,
    maxZoom: 5,
    zoom,
    layout: { name: "preset", fit: false },
    style: [{ selector: "node", style: { width: 24, height: 24 } }],
    elements: nodes.map(({ id, x, y }) => ({
      group: "nodes",
      data: { id },
      position: { x, y },
    })),
  });
  onTestFinished(() => cy.destroy());
  vi.spyOn(cy, "width").mockReturnValue(800);
  vi.spyOn(cy, "height").mockReturnValue(600);
  return cy;
}

function renderedIds(getNodeBadges: Mock<BadgeRenderer>) {
  return getNodeBadges.mock.calls.map(([data]) => data.id);
}

describe("drawNodeBadges", () => {
  test("passes each visible node's data, bounding box, and zoom level to the renderer", () => {
    const cy = createViewport([{ id: "a", x: 400, y: 300 }]);
    const { context } = createRecordingCanvasContext();
    const getNodeBadges = vi.fn<BadgeRenderer>(() => []);

    drawNodeBadges(cy, context, getNodeBadges);

    expect(getNodeBadges.mock.calls).toStrictEqual([
      [
        cy.$id("a").data(),
        { x: 387, y: 287, width: 26, height: 26 },
        {
          context,
          zoomLevel: "medium",
          body: {
            x: 400,
            y: 300,
            width: 24,
            height: 24,
            shape: "ellipse",
            color: "rgb(153,153,153)",
          },
        },
      ],
    ]);
  });

  test("passes the shape, size, and color the node is drawn with as its body", () => {
    const cy = createViewport([{ id: "a", x: 400, y: 300 }]);
    cy.$id("a").style({
      shape: "round-rectangle",
      "background-color": "#128EE5",
      width: 40,
      height: 30,
    });
    const { context } = createRecordingCanvasContext();
    const getNodeBadges = vi.fn<BadgeRenderer>(() => []);

    drawNodeBadges(cy, context, getNodeBadges);

    expect(
      getNodeBadges.mock.calls.map(([, , { body }]) => body),
    ).toStrictEqual([
      {
        x: 400,
        y: 300,
        width: 40,
        height: 30,
        shape: "round-rectangle",
        color: "rgb(18,142,229)",
      },
    ]);
  });

  test("skips nodes that are not displayed or fully transparent", () => {
    const cy = createViewport([
      { id: "a", x: 400, y: 300 },
      { id: "b", x: 300, y: 300 },
      { id: "c", x: 500, y: 300 },
    ]);
    cy.$id("b").style("display", "none");
    cy.$id("c").style("opacity", 0);
    const { context } = createRecordingCanvasContext();
    const getNodeBadges = vi.fn<BadgeRenderer>(() => []);

    drawNodeBadges(cy, context, getNodeBadges);

    expect(renderedIds(getNodeBadges)).toStrictEqual(["a"]);
  });

  test("draws the badges the renderer returns, except hidden ones", () => {
    const cy = createViewport([{ id: "a", x: 400, y: 300 }]);
    const recording = createRecordingCanvasContext();
    const getNodeBadges = vi.fn<BadgeRenderer>(() => [
      {
        text: "Alice",
        boundingBox: { x: 400, y: 300, width: "auto", height: "auto" },
      },
      {
        text: "Bob",
        hidden: true,
        boundingBox: { x: 400, y: 300, width: "auto", height: "auto" },
      },
    ]);

    drawNodeBadges(cy, recording.context, getNodeBadges);

    const drawnTexts = recording.calls.flatMap(call =>
      call.op === "fillText" ? [call.text] : [],
    );
    expect(drawnTexts).toStrictEqual(["Alice"]);
  });

  test("skips nodes outside the viewport and its margin", () => {
    const cy = createViewport([
      { id: "a", x: 400, y: 300 },
      { id: "b", x: 850, y: 300 },
      { id: "c", x: 900, y: 300 },
      { id: "d", x: 400, y: -100 },
      { id: "e", x: -50, y: 300 },
      { id: "f", x: -100, y: 300 },
      { id: "g", x: 400, y: 650 },
      { id: "h", x: 400, y: 700 },
    ]);
    const { context } = createRecordingCanvasContext();
    const getNodeBadges = vi.fn<BadgeRenderer>(() => []);

    drawNodeBadges(cy, context, getNodeBadges);

    expect(renderedIds(getNodeBadges)).toStrictEqual(["a", "b", "e", "g"]);
  });

  test("culls against the panned and zoomed viewport", () => {
    const cy = createViewport([
      { id: "a", x: 1000, y: 750 },
      { id: "b", x: 400, y: 300 },
      { id: "c", x: 1240, y: 750 },
      { id: "d", x: 1300, y: 750 },
    ]);
    cy.zoom(2);
    cy.pan({ x: -1600, y: -1200 });
    const { context } = createRecordingCanvasContext();
    const getNodeBadges = vi.fn<BadgeRenderer>(() => []);

    drawNodeBadges(cy, context, getNodeBadges);

    expect(renderedIds(getNodeBadges)).toStrictEqual(["a", "c"]);
  });

  test("draws no badges at small zoom", () => {
    const cy = createViewport([{ id: "a", x: 400, y: 300 }], 0.5);
    const { context } = createRecordingCanvasContext();
    const getNodeBadges = vi.fn<BadgeRenderer>(() => []);

    drawNodeBadges(cy, context, getNodeBadges);

    expect(getNodeBadges).not.toHaveBeenCalled();
  });
});
