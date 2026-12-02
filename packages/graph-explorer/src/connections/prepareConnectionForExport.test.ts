import type { QueryEngine } from "@shared/types";

import { describe, expect, test } from "vite-plus/test";

import type { SchemaStorageModel } from "@/core/StateProvider/schema";

import { createEdgeType, createVertexType } from "@/core/entities";
import {
  createRandomPrefixTypeConfig,
  createRandomSavedConnection,
  createRandomSchema,
  createRandomVertexTypeConfig,
} from "@/utils/testing";

import type { SavedConnection } from "./types";

import { prepareConnectionForExport } from "./prepareConnectionForExport";
import { createConnectionId } from "./types";

describe("prepareConnectionForExport", () => {
  test("applies the connection defaults when the connection has none", () => {
    const result = prepareConnectionForExport(
      { id: createConnectionId("66666666-6666-4666-8666-666666666666") },
      undefined,
    );

    expect(result.connection).toEqual({
      graphDbUrl: "",
      queryEngine: "gremlin",
      awsAuthEnabled: false,
    });
  });

  test("keeps only each schema type's own fields, removes display labels, and sorts vertex types", () => {
    const person = createVertexType("person");
    const airport = createVertexType("airport");
    const route = createEdgeType("route");
    // Old versions cached display labels on attributes, which the type no longer has.
    const nameAttribute = {
      name: "name",
      dataType: "String",
      displayLabel: "Name",
    };
    const codeAttribute = {
      name: "code",
      dataType: "String",
      displayLabel: "Code",
    };
    const distAttribute = {
      name: "dist",
      dataType: "Number",
      displayLabel: "Distance",
    };

    const result = prepareConnectionForExport(createRandomSavedConnection(), {
      vertices: [
        {
          type: person,
          displayLabel: "Person",
          attributes: [nameAttribute],
        },
        {
          type: airport,
          displayLabel: "Airport",
          attributes: [codeAttribute],
        },
      ],
      edges: [
        {
          type: route,
          displayLabel: "Route",
          attributes: [distAttribute],
        },
      ],
    });

    expect(result.schema.vertices).toStrictEqual([
      { type: airport, attributes: [{ name: "code", dataType: "String" }] },
      { type: person, attributes: [{ name: "name", dataType: "String" }] },
    ]);
    expect(result.schema.edges).toStrictEqual([
      { type: route, attributes: [{ name: "dist", dataType: "Number" }] },
    ]);
  });

  test("writes a schema type without style fields or display labels", () => {
    const type = createVertexType("person");
    const attribute = {
      name: "name",
      dataType: "String",
      displayLabel: "Stale",
    };

    const result = prepareConnectionForExport(createRandomSavedConnection(), {
      vertices: [{ type, displayLabel: "Stale", attributes: [attribute] }],
      edges: [],
    });

    expect(result.schema.vertices).toStrictEqual([
      { type, attributes: [{ name: "name", dataType: "String" }] },
    ]);
  });

  test.each<{ queryEngine: QueryEngine; keepsPrefixes: boolean }>([
    { queryEngine: "gremlin", keepsPrefixes: false },
    { queryEngine: "openCypher", keepsPrefixes: false },
    { queryEngine: "sparql", keepsPrefixes: true },
  ])(
    "keeps prefixes only for a SPARQL connection ($queryEngine)",
    ({ queryEngine, keepsPrefixes }) => {
      const savedConnection = createRandomSavedConnection();
      savedConnection.connection = {
        ...savedConnection.connection!,
        queryEngine,
      };
      const schema = {
        ...createRandomSchema(),
        prefixes: [createRandomPrefixTypeConfig()],
      };

      const result = prepareConnectionForExport(savedConnection, schema);

      expect(result.schema.prefixes).toEqual(
        keepsPrefixes ? schema.prefixes : undefined,
      );
    },
  );

  test("ignores a schema embedded on the stored connection", () => {
    // A legacy stored connection may carry an embedded schema (the field that
    // was removed from SavedConnection). The export must source its schema
    // solely from the schema argument, never from the stored connection.
    const staleVertex = createRandomVertexTypeConfig();
    staleVertex.type = createVertexType("StaleType");
    const staleSchema = createRandomSchema();
    staleSchema.vertices = [staleVertex];

    const savedConnection = {
      ...createRandomSavedConnection(),
      schema: staleSchema,
    } as SavedConnection & { schema: SchemaStorageModel };

    const activeVertex = createRandomVertexTypeConfig();
    activeVertex.type = createVertexType("ActiveType");
    const activeSchema = createRandomSchema();
    activeSchema.vertices = [activeVertex];

    const result = prepareConnectionForExport(savedConnection, activeSchema);

    expect(result.schema.vertices.map(v => v.type)).toEqual([
      createVertexType("ActiveType"),
    ]);
  });
});
