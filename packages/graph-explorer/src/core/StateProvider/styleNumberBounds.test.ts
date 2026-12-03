import { describe, expect, it } from "vite-plus/test";

import {
  clampStyleNumbers,
  styleNumberInputBounds,
  styleNumberSchema,
  type StyleNumberField,
} from "./styleNumberBounds";

const OUT_OF_RANGE: [StyleNumberField, number, number][] = [
  ["backgroundOpacity", 5, 1],
  ["backgroundOpacity", -0.5, 0],
  ["borderWidth", 7, 6],
  ["borderWidth", -1, 0],
  ["labelBackgroundOpacity", 2, 1],
  ["labelBackgroundOpacity", -1, 0],
  ["labelBorderWidth", -2, 0],
  ["labelBorderWidth", 7, 6],
  ["lineThickness", 0, 0.5],
  ["lineThickness", 0.25, 0.5],
  ["lineThickness", 65, 64],
];

const IN_RANGE: [StyleNumberField, number, number][] = [
  ["backgroundOpacity", 0.4, 0.4],
  ["borderWidth", 6, 6],
  ["borderWidth", 0.5, 0.5],
  ["labelBorderWidth", 6, 6],
  ["lineThickness", 0.5, 0.5],
  ["lineThickness", 64, 64],
];

describe("clampStyleNumbers", () => {
  it.each([...OUT_OF_RANGE, ...IN_RANGE])(
    "clamps %s of %s to %s",
    (field, value, expected) => {
      const entry: Partial<Record<StyleNumberField, number>> = {
        [field]: value,
      };

      expect(clampStyleNumbers(entry, [field])[field]).toBe(expected);
    },
  );

  it("returns the same reference when every number is in range", () => {
    const entry = { backgroundOpacity: 0.5, borderWidth: 2 };

    expect(clampStyleNumbers(entry, ["backgroundOpacity", "borderWidth"])).toBe(
      entry,
    );
  });

  it("leaves fields it is not given alone", () => {
    const entry = { backgroundOpacity: 5, color: "#fff" };

    expect(clampStyleNumbers(entry, ["backgroundOpacity"])).toStrictEqual({
      backgroundOpacity: 1,
      color: "#fff",
    });
  });
});

describe("styleNumberSchema", () => {
  it.each(OUT_OF_RANGE)("rejects %s of %s", (field, value) => {
    expect(styleNumberSchema(field).safeParse(value).success).toBe(false);
  });

  it.each(OUT_OF_RANGE)("accepts %s of %s once clamped", (field, value) => {
    const entry: Partial<Record<StyleNumberField, number>> = {
      [field]: value,
    };
    const clamped = clampStyleNumbers(entry, [field])[field];

    expect(styleNumberSchema(field).safeParse(clamped).success).toBe(true);
  });
});

describe("styleNumberInputBounds", () => {
  it.each<[StyleNumberField, { min: number; max: number }]>([
    ["backgroundOpacity", { min: 0, max: 1 }],
    ["borderWidth", { min: 0, max: 6 }],
    ["labelBackgroundOpacity", { min: 0, max: 1 }],
    ["labelBorderWidth", { min: 0, max: 6 }],
    ["lineThickness", { min: 0.5, max: 64 }],
  ])("gives %s the input limits %o", (field, expected) => {
    expect(styleNumberInputBounds(field)).toStrictEqual(expected);
  });
});
