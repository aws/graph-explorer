import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { createEdgeType, type EdgeType } from "@/core/entities";
import { logger } from "@/utils";

import type { EdgeStyleStorage } from "./graphStyles";

import { transformEdgeStyles } from "./edgeStylesTransform";

function edgeMap(
  entries: Array<[string, Omit<EdgeStyleStorage, "type">]>,
): Map<EdgeType, EdgeStyleStorage> {
  return new Map(
    entries.map(([name, fields]) => {
      const type = createEdgeType(name);
      return [type, { ...fields, type }];
    }),
  );
}

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * A hand-edited or restored file could have stored a value that is not a
 * color; it is dropped at load and the app default applies.
 *
 * DO NOT delete or weaken these tests without confirming that no stored edge
 * style can hold a value that is not a color.
 */
describe("backward compatibility: edge colors in storage", () => {
  beforeEach(() => {
    vi.spyOn(logger, "warn").mockImplementation(() => {});
  });

  it.each([
    ["labelColor", "url(http://other.example/x.svg#p)"],
    ["labelBorderColor", "var(--x)"],
    ["lineColor", "not a color"],
    ["lineColor", "#fff\uD800"],
  ] as const)("drops an unusable %s of %j", (field, value) => {
    const styles = edgeMap([["knows", { [field]: value, lineThickness: 3 }]]);

    const stored = transformEdgeStyles(styles).get(createEdgeType("knows"));

    expect(stored).toStrictEqual({
      type: createEdgeType("knows"),
      lineThickness: 3,
    });
  });

  // Older versions stored imported colors as written, padding included.
  it("trims a padded color without a warning", () => {
    const styles = edgeMap([["knows", { labelColor: " #fff " }]]);

    const stored = transformEdgeStyles(styles).get(createEdgeType("knows"));

    expect(stored).toStrictEqual({
      type: createEdgeType("knows"),
      labelColor: "#fff",
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("warns with the start of an unusable color", () => {
    const value = `url(http://other.example/${"x".repeat(200)})`;
    const styles = edgeMap([["knows", { lineColor: value }]]);

    transformEdgeStyles(styles);

    expect(logger.warn).toBeCalledWith(
      `[edge-styles] Unsupported color "${value.slice(0, 100)}" in lineColor for type "knows", using the default`,
    );
  });

  it("drops a blank color without a warning", () => {
    const styles = edgeMap([["knows", { lineColor: "" }]]);

    expect(
      transformEdgeStyles(styles).get(createEdgeType("knows")),
    ).toStrictEqual({ type: createEdgeType("knows") });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("passes usable colors through by reference", () => {
    const styles = edgeMap([
      ["knows", { lineColor: "#b3b3b3", labelColor: "rgb(1, 2, 3)" }],
    ]);

    expect(transformEdgeStyles(styles)).toBe(styles);
  });

  it("leaves other edge types alone", () => {
    const styles = edgeMap([
      ["knows", { lineColor: "var(--x)" }],
      ["likes", { lineColor: "#FF0000" }],
    ]);

    const result = transformEdgeStyles(styles);

    expect(result.get(createEdgeType("likes"))).toBe(
      styles.get(createEdgeType("likes")),
    );
  });
});

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * Older versions let a styling file store any label opacity, label border
 * width, or line thickness, which the edge style dialog then rejected on Save.
 * Each is clamped into its range at load time via a ReadTransform.
 *
 * DO NOT delete these tests without confirming no stored or importable edge
 * style can carry a number outside its range.
 */
describe("backward compatibility: edge numbers outside their ranges in storage", () => {
  it.each([
    ["labelBackgroundOpacity", 2, 1],
    ["labelBackgroundOpacity", -1, 0],
    ["labelBorderWidth", -2, 0],
    ["labelBorderWidth", 10, 6],
    ["lineThickness", 0, 0.5],
    ["lineThickness", 100, 64],
  ] as const)("clamps a stored %s of %s to %s", (field, value, expected) => {
    const styles = edgeMap([["knows", { [field]: value, lineColor: "#fff" }]]);

    expect(
      transformEdgeStyles(styles).get(createEdgeType("knows")),
    ).toStrictEqual({
      type: createEdgeType("knows"),
      [field]: expected,
      lineColor: "#fff",
    });
  });

  it("returns the same reference when every number is in range", () => {
    const styles = edgeMap([
      [
        "knows",
        { labelBackgroundOpacity: 0.7, labelBorderWidth: 0, lineThickness: 1 },
      ],
    ]);

    expect(transformEdgeStyles(styles)).toBe(styles);
  });
});
