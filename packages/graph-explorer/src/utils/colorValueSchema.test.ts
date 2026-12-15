import { describe, expect, test } from "vite-plus/test";

import { colorValueSchema } from "./colorValueSchema";

describe("colorValueSchema", () => {
  test("accepts and trims a color", () => {
    expect(colorValueSchema.parse(" #ff0000 ")).toBe("#ff0000");
  });

  test("accepts a blank color", () => {
    expect(colorValueSchema.parse("")).toBe("");
  });

  test("rejects a value that is not a color", () => {
    expect(colorValueSchema.safeParse("url(x)").success).toBe(false);
  });
});
