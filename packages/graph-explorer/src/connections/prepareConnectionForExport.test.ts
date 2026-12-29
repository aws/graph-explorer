import type { QueryEngine } from "@shared/types";

import { describe, expect, test } from "vite-plus/test";

import type { SchemaStorageModel } from "@/core/StateProvider/schema";

import { createEdgeType, createVertexType } from "@/core/entities";
import {
  createRandomPrefixTypeConfig,
  createRandomSavedConnection,
  createRandomSchema,
  createRandomVertexTypeConfig,
  createSvgIconDataUrl,
} from "@/utils/testing";

import type { SavedConnection } from "./types";

import { parseConnectionFile } from "./parseConnectionFile";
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
      vertices: [
        {
          type,
          displayLabel: "Stale",
          attributes: [attribute],
          color: "#e66412",
        },
      ],
      edges: [],
    });

    expect(result.schema.vertices).toStrictEqual([
      { type, attributes: [{ name: "name", dataType: "String" }] },
    ]);
  });

  test("writes each schema type with only its type, attributes, and total", () => {
    const airport = createVertexType("airport");
    const route = createEdgeType("route");
    // A 3.3 export carried each type's merged style, and an older cached attribute can carry a display label or keys this build doesn't know.
    const codeAttribute = {
      name: "code",
      dataType: "String",
      displayLabel: "Code",
      searchable: true,
    };

    const result = prepareConnectionForExport(createRandomSavedConnection(), {
      vertices: [
        {
          type: airport,
          displayLabel: "Airport",
          attributes: [codeAttribute, { name: "untyped" }],
          total: 3,
          displayNameAttribute: "code",
          longDisplayNameAttribute: "types",
          iconUrl: createSvgIconDataUrl("<svg></svg>"),
          iconImageType: "image/svg+xml",
          color: "#e66412",
          shape: "ellipse",
        },
      ],
      edges: [
        {
          type: route,
          displayLabel: "Route",
          attributes: [{ name: "dist", dataType: "Int" }],
          total: 0,
          displayNameAttribute: "types",
          lineColor: "#e66412",
          targetArrowStyle: "triangle",
        },
      ],
    });

    expect(result.schema.vertices).toStrictEqual([
      {
        type: airport,
        attributes: [{ name: "code", dataType: "String" }, { name: "untyped" }],
        total: 3,
      },
    ]);
    expect(result.schema.edges).toStrictEqual([
      {
        type: route,
        attributes: [{ name: "dist", dataType: "Int" }],
        total: 0,
      },
    ]);
  });

  test.each<QueryEngine>(["gremlin", "openCypher", "sparql"])(
    "keeps prefixes for a %s connection",
    queryEngine => {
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

      expect(result.schema.prefixes).toStrictEqual(schema.prefixes);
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

describe("backward compatibility: prefixes on a property graph export", () => {
  // Before prefixing ran for every query language, the export dropped
  // `schema.prefixes` from a Gremlin or openCypher connection, so those files
  // have no `prefixes` key. Older builds parse `prefixes` with no query
  // language check, so they read the new files too. Do not delete this
  // without a migration.
  test("imports a property graph file written without prefixes", () => {
    const file = {
      id: createConnectionId("88888888-8888-4888-8888-888888888888"),
      displayLabel: "Older openCypher export",
      connection: {
        graphDbUrl: "https://neptune.example.com:8182",
        queryEngine: "openCypher",
        proxyConnection: true,
      },
      schema: { vertices: [], edges: [] },
    };

    expect(parseConnectionFile(file)?.schema.prefixes).toBeUndefined();
  });

  test("imports the prefixes a property graph export now writes", () => {
    const savedConnection = createRandomSavedConnection();
    savedConnection.connection = {
      ...savedConnection.connection!,
      queryEngine: "openCypher",
    };
    const prefix = createRandomPrefixTypeConfig();
    const schema = { ...createRandomSchema(), prefixes: [prefix] };

    const exported = JSON.parse(
      JSON.stringify(prepareConnectionForExport(savedConnection, schema)),
    );

    expect(parseConnectionFile(exported)?.schema.prefixes).toStrictEqual([
      prefix,
    ]);
  });
});
