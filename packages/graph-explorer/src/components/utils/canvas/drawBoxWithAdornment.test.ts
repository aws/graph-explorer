import { createRandomName } from "@shared/utils/testing";
import { describe, expect, test } from "vite-plus/test";

import {
  createRecordingCanvasContext,
  type RecordingCanvasContext,
} from "@/utils/testing";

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

function drawnTexts(recording: RecordingCanvasContext) {
  return recording.calls.flatMap(call =>
    call.op === "fillText" ? [call.text] : [],
  );
}

function drawnFonts(recording: RecordingCanvasContext) {
  return recording.calls.flatMap(call =>
    call.op === "fillText" ? [call.font] : [],
  );
}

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

  test("draws a halo around the border, under the fill", () => {
    const recording = record({
      text: "12",
      anchor: "center",
      fontSize: 5,
      borderRadius: 4,
      backgroundColor: "#ffffff",
      borderColor: "#0079cf",
      borderWidth: 0.5,
      color: "#0079cf",
      paddingLeft: 3,
      paddingRight: 3,
      haloColor: "#eef2ff",
      haloWidth: 0.75,
    });

    expect(recording.calls).toStrictEqual([
      { op: "beginPath" },
      { op: "moveTo", x: 97, y: 50 },
      { op: "arcTo", x1: 105.5, y1: 50, x2: 105.5, y2: 55, radius: 2.5 },
      { op: "arcTo", x1: 105.5, y1: 55, x2: 94.5, y2: 55, radius: 2.5 },
      { op: "arcTo", x1: 94.5, y1: 55, x2: 94.5, y2: 50, radius: 2.5 },
      { op: "arcTo", x1: 94.5, y1: 50, x2: 105.5, y2: 50, radius: 2.5 },
      { op: "closePath" },
      { op: "stroke", strokeStyle: "#eef2ff", lineWidth: 2 },
      { op: "fill", fillStyle: "#ffffff" },
      { op: "stroke", strokeStyle: "#0079cf", lineWidth: 0.5 },
      { op: "fill", fillStyle: "#ffffff" },
      { op: "stroke", strokeStyle: "#0079cf", lineWidth: 0.5 },
      {
        op: "fillText",
        text: "12",
        x: 100,
        y: 52.5,
        font: ' 5px -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", sans-serif',
        fillStyle: "#0079cf",
        textAlign: "center",
        textBaseline: "middle",
      },
    ]);
  });

  test("draws no halo without a halo width", () => {
    const recording = record({
      ...nameBadge,
      text: "Alice",
      haloColor: "#eef2ff",
    });

    expect(recording.calls.filter(call => call.op === "stroke")).toStrictEqual(
      [],
    );
  });

  test("draws text in the font weight, which wins over bold", () => {
    const weighted = drawnFonts(
      record({ ...nameBadge, text: "Alice", fontWeight: 600 }),
    );
    const weightedBold = drawnFonts(
      record({ ...nameBadge, text: "Alice", fontWeight: 600, bold: true }),
    );

    expect({ weighted, weightedBold }).toStrictEqual({
      weighted: [
        '600 7px -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", sans-serif',
      ],
      weightedBold: [
        '600 7px -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", sans-serif',
      ],
    });
  });

  test("widens a box to its min width around the centered text", () => {
    const recording = record({
      text: "3",
      anchor: "center",
      fontSize: 4,
      borderRadius: 4,
      backgroundColor: "#ffffff",
      paddingLeft: 1,
      paddingRight: 1,
      paddingTop: 2,
      paddingBottom: 2,
      minWidth: 8,
    });

    expect(
      recording.calls.filter(
        call =>
          call.op === "moveTo" || call.op === "arcTo" || call.op === "fillText",
      ),
    ).toStrictEqual([
      { op: "moveTo", x: 100, y: 50 },
      { op: "arcTo", x1: 104, y1: 50, x2: 104, y2: 58, radius: 4 },
      { op: "arcTo", x1: 104, y1: 58, x2: 96, y2: 58, radius: 4 },
      { op: "arcTo", x1: 96, y1: 58, x2: 96, y2: 50, radius: 4 },
      { op: "arcTo", x1: 96, y1: 50, x2: 104, y2: 50, radius: 4 },
      {
        op: "fillText",
        text: "3",
        x: 100,
        y: 54,
        font: ' 4px -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", sans-serif',
        fillStyle: "rgba(255, 255, 255)",
        textAlign: "center",
        textBaseline: "middle",
      },
    ]);
  });

  test("keeps a box wider than its min width as is", () => {
    const narrow = record({ ...nameBadge, text: "Alice" });
    const withMinWidth = record({ ...nameBadge, text: "Alice", minWidth: 8 });

    expect(withMinWidth.calls).toStrictEqual(narrow.calls);
  });

  test("sets the font once for text and once more for a title", () => {
    const textOnly = record({ ...nameBadge, text: createRandomName("text") });
    const withTitle = record({
      ...nameBadge,
      text: createRandomName("text"),
      title: createRandomName("title"),
    });

    expect([textOnly.fontSets, withTitle.fontSets]).toStrictEqual([1, 2]);
  });

  test("measures each text once across frames", () => {
    const recording = createRecordingCanvasContext();
    const options = {
      ...nameBadge,
      text: createRandomName("text"),
      title: createRandomName("title"),
    };
    drawBoxWithAdornment(recording.context, boundingBox, options);
    recording.measuredTexts.length = 0;

    drawBoxWithAdornment(recording.context, boundingBox, options);

    expect(recording.measuredTexts).toStrictEqual([]);
  });

  test("measures the same text again in a different font", () => {
    const text = createRandomName("text");
    record({ ...nameBadge, text, fontSize: 5 });

    const otherFont = record({ ...nameBadge, text, fontSize: 7 });

    expect(otherFont.measuredTexts).toContain(text);
  });

  test("truncates each text once across frames", () => {
    const recording = createRecordingCanvasContext();
    const options = {
      ...nameBadge,
      text: createRandomName("a much longer display name"),
    };
    drawBoxWithAdornment(recording.context, boundingBox, options);
    const firstDrawMeasured = [...recording.measuredTexts];
    const drawnText = drawnTexts(recording)[0];
    recording.measuredTexts.length = 0;

    drawBoxWithAdornment(recording.context, boundingBox, options);

    expect(drawnText).not.toBe(options.text);
    expect(firstDrawMeasured).toContain(drawnText);
    expect(recording.measuredTexts).toStrictEqual([]);
  });

  test("measures a truncation step again when it is drawn as its own text", () => {
    const recording = createRecordingCanvasContext();
    const text = createRandomName("a much longer display name");
    drawBoxWithAdornment(recording.context, boundingBox, {
      ...nameBadge,
      text,
    });
    const firstStep = recording.measuredTexts[1];
    recording.measuredTexts.length = 0;

    drawBoxWithAdornment(recording.context, boundingBox, {
      ...nameBadge,
      text: firstStep,
    });

    expect(recording.measuredTexts).toContain(firstStep);
  });

  test("truncates the same text again for a wider max width", () => {
    const text = createRandomName("a much longer display name");
    const narrow = drawnTexts(record({ ...nameBadge, text, maxWidth: 50 }))[0];

    const wide = drawnTexts(record({ ...nameBadge, text, maxWidth: 80 }))[0];

    expect(wide.length).toBeGreaterThan(narrow.length);
  });

  test("truncates the same text again in a different font", () => {
    const text = createRandomName("a much longer display name");
    const small = drawnTexts(record({ ...nameBadge, text, fontSize: 5 }))[0];

    const large = drawnTexts(record({ ...nameBadge, text, fontSize: 7 }))[0];

    expect(large.length).toBeLessThan(small.length);
  });

  test("measures a cached text again once its font's cache is full", () => {
    const recording = createRecordingCanvasContext();
    const options = { ...nameBadge, fontSize: 9 };
    const first = createRandomName("first");
    drawBoxWithAdornment(recording.context, boundingBox, {
      ...options,
      text: first,
    });
    for (let i = 0; i < 50_000; i++) {
      drawBoxWithAdornment(recording.context, boundingBox, {
        ...options,
        text: `${i}`,
      });
    }
    recording.calls.length = 0;
    recording.measuredTexts.length = 0;

    drawBoxWithAdornment(recording.context, boundingBox, {
      ...options,
      text: first,
    });

    expect(recording.measuredTexts).toContain(first);
  });

  test("truncates a cached text again once its font's truncation cache is full", () => {
    const recording = createRecordingCanvasContext();
    const options = { ...nameBadge, fontSize: 11 };
    const first = createRandomName("a much longer display name");
    drawBoxWithAdornment(recording.context, boundingBox, {
      ...options,
      text: first,
    });
    const truncated = drawnTexts(recording)[0];
    for (let i = 0; i < 50_000; i++) {
      drawBoxWithAdornment(recording.context, boundingBox, {
        ...options,
        text: `${i} a much longer display name`,
      });
      recording.calls.length = 0;
      recording.measuredTexts.length = 0;
    }

    drawBoxWithAdornment(recording.context, boundingBox, {
      ...options,
      text: first,
    });

    expect(truncated).not.toBe(first);
    expect(recording.measuredTexts).toContain(truncated);
  });
});
