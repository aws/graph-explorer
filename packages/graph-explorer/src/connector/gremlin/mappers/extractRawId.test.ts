import { describe, expect, it } from "vite-plus/test";

import { extractRawId } from "./extractRawId";

describe("extractRawId", () => {
  it("returns a string id as is", () => {
    expect(extractRawId("v1")).toBe("v1");
  });

  it("returns the number inside a g:Int64 id", () => {
    expect(extractRawId({ "@type": "g:Int64", "@value": 42 })).toBe(42);
  });

  it("returns the relation id inside a JanusGraph id", () => {
    expect(
      extractRawId({
        "@type": "janusgraph:RelationIdentifier",
        "@value": { relationId: "4r-8-1" },
      }),
    ).toBe("4r-8-1");
  });
});
