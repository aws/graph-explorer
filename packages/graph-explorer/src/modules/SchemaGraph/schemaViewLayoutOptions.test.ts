import { describe, expect, it } from "vite-plus/test";

import {
  DRAFT_LAYOUT_VERTEX_TYPE_LIMIT,
  schemaViewLayoutOptions,
} from "./schemaViewLayoutOptions";

describe("schemaViewLayoutOptions", () => {
  it("keeps fCoSE's default options at the limit", () => {
    expect(
      schemaViewLayoutOptions("F_COSE", DRAFT_LAYOUT_VERTEX_TYPE_LIMIT),
    ).toStrictEqual({});
  });

  it("runs fCoSE draft without animation above the limit", () => {
    expect(
      schemaViewLayoutOptions("F_COSE", DRAFT_LAYOUT_VERTEX_TYPE_LIMIT + 1),
    ).toStrictEqual({
      additionalLayoutsConfig: { F_COSE: { name: "fcose", quality: "draft" } },
      useAnimation: false,
    });
  });

  it("keeps other layout algorithms' options above the limit", () => {
    expect(
      schemaViewLayoutOptions("DAGRE_LR", DRAFT_LAYOUT_VERTEX_TYPE_LIMIT + 1),
    ).toStrictEqual({});
  });

  it("returns one options object for every large schema so the layout does not rerun", () => {
    expect(schemaViewLayoutOptions("F_COSE", 5_000)).toBe(
      schemaViewLayoutOptions("F_COSE", 10_000),
    );
  });
});
