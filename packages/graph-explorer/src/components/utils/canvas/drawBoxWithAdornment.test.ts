import { describe, expect, test } from "vite-plus/test";

import { createRecordingCanvasContext } from "@/utils/testing";

import drawBoxWithAdornment, {
  type DrawBoxWithAdornmentOptions,
} from "./drawBoxWithAdornment";

const boundingBox = {
  x: 100,
  y: 50,
  width: "auto",
  height: "auto",
} as const;

const nameBadge: DrawBoxWithAdornmentOptions = {
  anchor: "center",
  fontSize: 7,
  maxWidth: 50,
  borderRadius: 2,
  backgroundColor: "rgba(29,37,49,0.6)",
  color: "#ffffff",
  paddingTop: 2,
  paddingRight: 2,
  paddingBottom: 2,
  paddingLeft: 2,
};

function record(options: DrawBoxWithAdornmentOptions) {
  const recording = createRecordingCanvasContext();
  drawBoxWithAdornment(recording.context, boundingBox, options);
  return recording;
}

describe("drawBoxWithAdornment", () => {
  test("draws a text badge that fits", () => {
    const recording = record({ ...nameBadge, text: "Alice" });

    expect(recording.calls).toStrictEqual([
      { op: "beginPath" },
      { op: "moveTo", x: 91.25, y: 50 },
      { op: "arcTo", x1: 110.75, y1: 50, x2: 110.75, y2: 61, radius: 2 },
      { op: "arcTo", x1: 110.75, y1: 61, x2: 89.25, y2: 61, radius: 2 },
      { op: "arcTo", x1: 89.25, y1: 61, x2: 89.25, y2: 50, radius: 2 },
      { op: "arcTo", x1: 89.25, y1: 50, x2: 110.75, y2: 50, radius: 2 },
      { op: "closePath" },
      { op: "fill", fillStyle: "rgba(29,37,49,0.6)" },
      { op: "fill", fillStyle: "rgba(29,37,49,0.6)" },
      {
        op: "fillText",
        text: "Alice",
        x: 100,
        y: 55.5,
        font: ' 7px -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", sans-serif',
        fillStyle: "#ffffff",
        textAlign: "center",
        textBaseline: "middle",
      },
    ]);
  });

  test("truncates text wider than the max width", () => {
    const recording = record({
      ...nameBadge,
      text: "A much longer display name",
    });

    expect(recording.calls).toStrictEqual([
      { op: "beginPath" },
      { op: "moveTo", x: 75, y: 50 },
      { op: "arcTo", x1: 127, y1: 50, x2: 127, y2: 61, radius: 2 },
      { op: "arcTo", x1: 127, y1: 61, x2: 73, y2: 61, radius: 2 },
      { op: "arcTo", x1: 73, y1: 61, x2: 73, y2: 50, radius: 2 },
      { op: "arcTo", x1: 73, y1: 50, x2: 127, y2: 50, radius: 2 },
      { op: "closePath" },
      { op: "fill", fillStyle: "rgba(29,37,49,0.6)" },
      { op: "fill", fillStyle: "rgba(29,37,49,0.6)" },
      {
        op: "fillText",
        text: "A much long...",
        x: 100,
        y: 55.5,
        font: ' 7px -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", sans-serif',
        fillStyle: "#ffffff",
        textAlign: "center",
        textBaseline: "middle",
      },
    ]);
  });

  test("draws a title above the text", () => {
    const recording = record({
      ...nameBadge,
      maxWidth: 80,
      text: "Alice",
      title: "Person",
    });

    expect(recording.calls).toStrictEqual([
      { op: "beginPath" },
      { op: "moveTo", x: 89.5, y: 50 },
      { op: "arcTo", x1: 112.5, y1: 50, x2: 112.5, y2: 68, radius: 2 },
      { op: "arcTo", x1: 112.5, y1: 68, x2: 87.5, y2: 68, radius: 2 },
      { op: "arcTo", x1: 87.5, y1: 68, x2: 87.5, y2: 50, radius: 2 },
      { op: "arcTo", x1: 87.5, y1: 50, x2: 112.5, y2: 50, radius: 2 },
      { op: "closePath" },
      { op: "fill", fillStyle: "rgba(29,37,49,0.6)" },
      { op: "fill", fillStyle: "rgba(29,37,49,0.6)" },
      {
        op: "fillText",
        text: "Alice",
        x: 100,
        y: 67,
        font: ' 7px -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", sans-serif',
        fillStyle: "#ffffff",
        textAlign: "center",
        textBaseline: "bottom",
      },
      {
        op: "fillText",
        text: "Person",
        x: 100,
        y: 52,
        font: 'bold 5px -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", sans-serif',
        fillStyle: "#ffffff",
        textAlign: "center",
        textBaseline: "top",
      },
    ]);
  });

  test("draws a count badge", () => {
    const recording = record({
      text: "12",
      anchor: "center",
      fontSize: 5,
      borderRadius: 4,
      backgroundColor: "rgba(29,37,49,0.6)",
      color: "#ffffff",
      paddingLeft: 3,
      paddingRight: 3,
    });

    expect(recording.calls).toStrictEqual([
      { op: "beginPath" },
      { op: "moveTo", x: 97, y: 50 },
      { op: "arcTo", x1: 105.5, y1: 50, x2: 105.5, y2: 55, radius: 2.5 },
      { op: "arcTo", x1: 105.5, y1: 55, x2: 94.5, y2: 55, radius: 2.5 },
      { op: "arcTo", x1: 94.5, y1: 55, x2: 94.5, y2: 50, radius: 2.5 },
      { op: "arcTo", x1: 94.5, y1: 50, x2: 105.5, y2: 50, radius: 2.5 },
      { op: "closePath" },
      { op: "fill", fillStyle: "rgba(29,37,49,0.6)" },
      { op: "fill", fillStyle: "rgba(29,37,49,0.6)" },
      {
        op: "fillText",
        text: "12",
        x: 100,
        y: 52.5,
        font: ' 5px -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", sans-serif',
        fillStyle: "#ffffff",
        textAlign: "center",
        textBaseline: "middle",
      },
    ]);
  });
});
