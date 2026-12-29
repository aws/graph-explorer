import { describe, expect, test } from "vite-plus/test";

import type { EdgeType, VertexType } from "@/core/entities";
import type {
  EdgeStyleStorage,
  VertexStyleStorage,
} from "@/core/StateProvider/graphStyles";
import type { StylingParseResult } from "@/core/styling";

import { createEdgeType, createVertexType } from "@/core/entities";
import {
  appDefaultVertexStyle,
  resolveEdgeStyle,
  resolveVertexStyle,
} from "@/core/StateProvider/graphStyles";
import { parseStylingPayload } from "@/core/styling";

import { buildStyleImportPlan } from "./styleImportPlan";

function parseResult(
  vertexStyles: Map<VertexType, VertexStyleStorage> = new Map(),
  edgeStyles: Map<EdgeType, EdgeStyleStorage> = new Map(),
): StylingParseResult {
  return { vertexStyles, edgeStyles, droppedFields: [] };
}

describe("buildStyleImportPlan", () => {
  test("classifies a type with no current style as new", () => {
    const type = createVertexType("Airport");
    const incoming: VertexStyleStorage = { type, color: "#abc" };

    const plan = buildStyleImportPlan(
      parseResult(new Map([[type, incoming]])),
      new Map(),
      new Map(),
    );

    expect(plan.items).toStrictEqual([
      {
        kind: "vertex",
        type,
        status: "new",
        incoming,
        incomingStyle: resolveVertexStyle(type, incoming),
        currentStyle: resolveVertexStyle(type),
      },
    ]);
    expect(plan.skippedCount).toBe(0);
  });

  test("classifies a type that already has a user style as existing", () => {
    const type = createVertexType("Airport");
    const current: VertexStyleStorage = { type, color: "#111" };
    const incoming: VertexStyleStorage = { type, color: "#abc" };

    const plan = buildStyleImportPlan(
      parseResult(new Map([[type, incoming]])),
      new Map([[type, current]]),
      new Map(),
    );

    expect(plan.items).toStrictEqual([
      {
        kind: "vertex",
        type,
        status: "existing",
        incoming,
        incomingStyle: resolveVertexStyle(type, incoming),
        currentStyle: resolveVertexStyle(type, current),
      },
    ]);
  });

  test("excludes a type whose incoming style resolves identically to the current style", () => {
    const type = createVertexType("Airport");
    // Storage differs (explicit default vs. omitted) but they resolve the same.
    const current: VertexStyleStorage = {
      type,
      color: appDefaultVertexStyle.color,
    };
    const incoming: VertexStyleStorage = { type };

    const plan = buildStyleImportPlan(
      parseResult(new Map([[type, incoming]])),
      new Map([[type, current]]),
      new Map(),
    );

    expect(plan.items).toStrictEqual([]);
    expect(plan.skippedCount).toBe(1);
  });

  test("keeps actionable types while counting the identical ones as skipped", () => {
    const changed = createVertexType("Airport");
    const unchanged = createVertexType("Country");
    const changedIncoming: VertexStyleStorage = {
      type: changed,
      color: "#abc",
    };

    const plan = buildStyleImportPlan(
      parseResult(
        new Map([
          [changed, changedIncoming],
          // Resolves identically to the current style, so it is skipped.
          [unchanged, { type: unchanged, color: appDefaultVertexStyle.color }],
        ]),
      ),
      new Map([[unchanged, { type: unchanged }]]),
      new Map(),
    );

    expect(plan.items).toStrictEqual([
      {
        kind: "vertex",
        type: changed,
        status: "new",
        incoming: changedIncoming,
        incomingStyle: resolveVertexStyle(changed, changedIncoming),
        currentStyle: resolveVertexStyle(changed),
      },
    ]);
    expect(plan.skippedCount).toBe(1);
  });

  test("includes edge styles alongside vertex styles", () => {
    const edgeType = createEdgeType("route");
    const incoming: EdgeStyleStorage = { type: edgeType, lineColor: "#def" };

    const plan = buildStyleImportPlan(
      parseResult(new Map(), new Map([[edgeType, incoming]])),
      new Map(),
      new Map(),
    );

    expect(plan.items).toStrictEqual([
      {
        kind: "edge",
        type: edgeType,
        status: "new",
        incoming,
        incomingStyle: resolveEdgeStyle(edgeType, incoming),
        currentStyle: resolveEdgeStyle(edgeType),
      },
    ]);
  });

  test("normalizes incoming styles so previews never see unusable colors or retired shapes", () => {
    const vertexType = createVertexType("Airport");
    const edgeType = createEdgeType("route");

    const plan = buildStyleImportPlan(
      parseResult(
        new Map([
          [vertexType, { type: vertexType, color: "", shape: "round-hexagon" }],
        ]),
        new Map([
          [
            edgeType,
            {
              type: edgeType,
              labelColor: "",
              labelBorderColor: "  ",
              lineColor: "#def",
            },
          ],
        ]),
      ),
      new Map(),
      new Map(),
    );

    expect(plan.items).toStrictEqual([
      expect.objectContaining({
        kind: "vertex",
        incoming: { type: vertexType, shape: "hexagon" },
      }),
      expect.objectContaining({
        kind: "edge",
        incoming: { type: edgeType, lineColor: "#def" },
        incomingStyle: resolveEdgeStyle(edgeType, {
          type: edgeType,
          lineColor: "#def",
        }),
      }),
    ]);
  });

  test("clamps an incoming border width above the maximum", () => {
    const type = createVertexType("Airport");

    const plan = buildStyleImportPlan(
      parseResult(new Map([[type, { type, borderWidth: 10 }]])),
      new Map(),
      new Map(),
    );

    expect(plan.items).toStrictEqual([
      expect.objectContaining({
        kind: "vertex",
        incoming: { type, borderWidth: 6 },
      }),
    ]);
  });

  test("excludes a type whose incoming style differs only in background opacity", () => {
    const type = createVertexType("Airport");
    const current: VertexStyleStorage = { type, backgroundOpacity: 0.4 };
    const incoming: VertexStyleStorage = { type, backgroundOpacity: 1 };

    const plan = buildStyleImportPlan(
      parseResult(new Map([[type, incoming]])),
      new Map([[type, current]]),
      new Map(),
    );

    expect(plan).toStrictEqual({ items: [], skippedCount: 1 });
  });

  test("keeps the incoming background opacity of a type that changes how it draws", () => {
    const type = createVertexType("Airport");
    const incoming: VertexStyleStorage = {
      type,
      color: "#abc",
      backgroundOpacity: 1,
    };

    const plan = buildStyleImportPlan(
      parseResult(new Map([[type, incoming]])),
      new Map(),
      new Map(),
    );

    expect(plan.items.map(item => item.incoming)).toStrictEqual([incoming]);
  });

  test("clamps incoming numbers outside their style dialog ranges", () => {
    const type = createVertexType("Airport");
    const edgeType = createEdgeType("route");

    const plan = buildStyleImportPlan(
      parseResult(
        new Map([[type, { type, color: "#abc", backgroundOpacity: 5 }]]),
        new Map([[edgeType, { type: edgeType, lineThickness: 0 }]]),
      ),
      new Map(),
      new Map(),
    );

    expect(plan.items).toStrictEqual([
      expect.objectContaining({
        kind: "vertex",
        incoming: { type, color: "#abc", backgroundOpacity: 1 },
      }),
      expect.objectContaining({
        kind: "edge",
        incoming: { type: edgeType, lineThickness: 0.5 },
      }),
    ]);
  });
});

/**
 * BACKWARD COMPATIBILITY — IMPORTED FILES
 *
 * Older versions exported any number for `backgroundOpacity`, `borderWidth`,
 * `labelBackgroundOpacity`, `labelBorderWidth` and `lineThickness`. Such a
 * file must still import, with each number clamped into its style dialog
 * range, rather than be rejected or reach the dialog as an invalid value.
 *
 * DO NOT delete these tests without confirming no exported styling file can
 * carry a style number outside its range.
 */
describe("backward compatibility: style file numbers outside their ranges", () => {
  test("skips a vertex whose only out-of-range numbers clamp to drawing the default", () => {
    const edgeType = createEdgeType("knows");
    const parsed = parseStylingPayload({
      vertices: { Person: { backgroundOpacity: 5, borderWidth: -1 } },
      edges: { knows: { lineThickness: 0 } },
    });

    const plan = buildStyleImportPlan(parsed, new Map(), new Map());

    // Clamped, Person draws the default: a border width of 0 is the default,
    // and a background opacity no longer changes how a vertex draws.
    expect(plan.skippedCount).toBe(1);
    expect(plan.items.map(item => item.incoming)).toStrictEqual([
      { type: edgeType, lineThickness: 0.5 },
    ]);
  });

  test("imports a file with out-of-range numbers, clamped into their ranges", () => {
    const vertexType = createVertexType("Person");
    const edgeType = createEdgeType("knows");
    const parsed = parseStylingPayload({
      // The color keeps the type in the plan, since a background opacity
      // alone no longer changes how a vertex draws.
      vertices: {
        Person: { color: "#abc", backgroundOpacity: 5, borderWidth: -1 },
      },
      edges: {
        knows: {
          labelBackgroundOpacity: -1,
          labelBorderWidth: 10,
          lineThickness: 0,
        },
      },
    });

    const plan = buildStyleImportPlan(parsed, new Map(), new Map());

    expect(plan.items.map(item => item.incoming)).toStrictEqual([
      {
        type: vertexType,
        color: "#abc",
        backgroundOpacity: 1,
        borderWidth: 0,
      },
      {
        type: edgeType,
        labelBackgroundOpacity: 0,
        labelBorderWidth: 6,
        lineThickness: 0.5,
      },
    ]);
  });
});
