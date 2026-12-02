import type { QueryEngine } from "@shared/types";

import { describe, expect, test } from "vite-plus/test";

import type { SchemaStorageModel } from "@/core/StateProvider/schema";
import type { VertexTypeConfig } from "@/core/StateProvider/typeConfigTypes";

import { createVertexType } from "@/core/entities";
import {
  defaultEdgeTypeConfig,
  defaultVertexTypeConfig,
  patchToRemoveDisplayLabel,
} from "@/core/StateProvider/typeConfigs";
import {
  createRandomPrefixTypeConfig,
  createRandomSavedConnection,
  createRandomSchema,
  createRandomVertexTypeConfig,
} from "@/utils/testing";

import type { SavedConnection } from "./types";

import { prepareConnectionForExport } from "./prepareConnectionForExport";
import { createConnectionId } from "./types";

/** Sorts the configs by type name */
function byType(a: VertexTypeConfig, b: VertexTypeConfig) {
  return a.type.localeCompare(b.type);
}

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

  test("lays each schema type over its defaults, removes display labels, and sorts vertex types", () => {
    const schema = createRandomSchema();

    const result = prepareConnectionForExport(
      createRandomSavedConnection(),
      schema,
    );

    expect(result.schema.vertices).toEqual(
      schema.vertices
        .map(v => ({ ...defaultVertexTypeConfig, ...v }))
        .map(patchToRemoveDisplayLabel)
        .toSorted(byType),
    );
    expect(result.schema.edges).toEqual(
      schema.edges
        .map(e => ({ ...defaultEdgeTypeConfig, ...e }))
        .map(patchToRemoveDisplayLabel),
    );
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
