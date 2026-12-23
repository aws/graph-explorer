import { describe, expect, it, vi } from "vite-plus/test";

import { ClientLoggerConnector } from "@/connector/LoggerConnector";
import { globalMockFetch } from "@/connector/testUtils/globalMockFetch";
import mockGremlinFetch from "@/connector/testUtils/mockGremlinFetch";

import fetchSchema from ".";

describe("Gremlin > fetchSchema", () => {
  it("Should return an inferred schema", async () => {
    globalMockFetch(
      "vertices-labels-and-counts.json",
      "vertices-schema.json",
      "edges-labels-and-counts.json",
      "edges-schema.json",
    );
    const schemaResponse = await fetchSchema(
      mockGremlinFetch(),
      new ClientLoggerConnector(),
    );

    expect(schemaResponse).toStrictEqual({
      totalEdges: 57538,
      totalVertices: 3747,
      vertices: [
        {
          type: "continent",
          total: 7,
          attributes: [
            {
              name: "code",
              dataType: "String",
            },
            {
              name: "type",
              dataType: "String",
            },
            {
              name: "desc",
              dataType: "String",
            },
          ],
        },
        {
          type: "country",
          total: 237,
          attributes: [
            {
              name: "code",
              dataType: "String",
            },
            {
              name: "type",
              dataType: "String",
            },
            {
              name: "desc",
              dataType: "String",
            },
          ],
        },
        {
          type: "airport",
          total: 3503,
          attributes: [
            {
              name: "country",
              dataType: "String",
            },
            {
              name: "longest",
              dataType: "Number",
            },
            {
              name: "code",
              dataType: "String",
            },
            {
              name: "city",
              dataType: "String",
            },
            {
              name: "elev",
              dataType: "Number",
            },
            {
              name: "icao",
              dataType: "String",
            },
            {
              name: "lon",
              dataType: "Number",
            },
            {
              name: "runways",
              dataType: "Number",
            },
            {
              name: "region",
              dataType: "String",
            },
            {
              name: "type",
              dataType: "String",
            },
            {
              name: "lat",
              dataType: "Number",
            },
            {
              name: "desc",
              dataType: "String",
            },
            {
              name: "active",
              dataType: "Boolean",
            },
          ],
        },
      ],
      edges: [
        {
          type: "contains",
          total: 7006,
          attributes: [],
        },
        {
          type: "route",
          total: 50532,
          attributes: [
            {
              name: "dist",
              dataType: "Number",
            },
          ],
        },
      ],
    });
  });

  it("Should count every label of multi-label vertices", async () => {
    const mapResponse = (map: Record<string, unknown>) => ({
      result: {
        data: { "@value": [{ "@value": Object.entries(map).flat() }] },
      },
    });
    const sample = { "@value": { id: "1", label: "A::B" } };
    const gremlinFetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        mapResponse({ A: { "@value": 5 }, "A::B": { "@value": 3 } }),
      )
      .mockResolvedValueOnce(mapResponse({ A: sample }))
      .mockResolvedValueOnce(mapResponse({}));

    const schema = await fetchSchema(
      gremlinFetchFn,
      new ClientLoggerConnector(),
    );

    expect(schema).toStrictEqual({
      totalVertices: 8,
      vertices: [
        { type: "A", attributes: [], total: 8 },
        { type: "B", attributes: [], total: 3 },
      ],
      totalEdges: 0,
      edges: [],
    });
  });
});
