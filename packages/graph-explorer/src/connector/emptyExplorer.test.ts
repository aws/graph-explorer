import { describe, expect, test } from "vite-plus/test";

import { createRandomVertexId } from "@/utils/testing";

import { emptyExplorer } from "./emptyExplorer";

describe("emptyExplorer", () => {
  test("should return empty results for all methods", async () => {
    expect(await emptyExplorer.fetchSchema()).toStrictEqual({
      totalVertices: 0,
      vertices: [],
      totalEdges: 0,
      edges: [],
    });
    expect(
      await emptyExplorer.fetchVertexCountsByType({ label: "Person" }),
    ).toStrictEqual({
      total: 0,
    });
    expect(
      await emptyExplorer.fetchNeighbors({ vertexId: createRandomVertexId() }),
    ).toStrictEqual({
      vertices: [],
      edges: [],
    });
    expect(await emptyExplorer.neighborCounts({ vertexIds: [] })).toStrictEqual(
      {
        counts: [],
      },
    );
    expect(await emptyExplorer.keywordSearch({})).toStrictEqual({
      vertices: [],
    });
    expect(await emptyExplorer.vertexDetails({ vertexIds: [] })).toStrictEqual({
      vertices: [],
    });
    expect(await emptyExplorer.edgeDetails({ edgeIds: [] })).toStrictEqual({
      edges: [],
    });
    expect(await emptyExplorer.rawQuery({ query: "" })).toStrictEqual({
      results: [],
      rawResponse: null,
    });
    expect(
      await emptyExplorer.fetchEdgeConnections({ edgeTypes: [] }),
    ).toStrictEqual({
      edgeConnections: [],
    });
  });
});
