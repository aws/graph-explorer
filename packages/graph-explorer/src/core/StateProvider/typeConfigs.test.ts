// @vitest-environment happy-dom

import { createRandomName } from "@shared/utils/testing";
import { act } from "@testing-library/react";
import { useAtomValue } from "jotai";
import { describe, expect, it, test } from "vite-plus/test";

import type { NormalizedConnection, SavedConnection } from "@/connections";

import { createEdgeType, createVertexType } from "@/core/entities";
import {
  createRandomEdgeTypeConfig,
  createRandomSavedConnection,
  createRandomSchema,
  createRandomVertexTypeConfig,
  DbState,
  renderHookWithState,
} from "@/utils/testing";

import type { SchemaStorageModel } from "./schema";
import type { MergedConfiguration, VertexTypeConfig } from "./typeConfigTypes";

import { getAppStore } from "./appStore";
import {
  savedConnectionsAtom,
  userEdgeStylesAtom,
  userVertexStylesAtom,
} from "./storageAtoms";
import {
  defaultEdgeTypeConfig,
  defaultVertexTypeConfig,
  edgeTypeConfigSelector,
  getDefaultEdgeTypeConfig,
  getDefaultVertexTypeConfig,
  mergeConfiguration,
  mergedConfigurationSelector,
  patchToRemoveDisplayLabel,
  vertexTypeConfigSelector,
} from "./typeConfigs";

/** The default empty connection values when no value is provided. */
const defaultEmptyConnection: NormalizedConnection = {
  graphDbUrl: "",
  queryEngine: "gremlin",
  awsAuthEnabled: false,
};

describe("mergedConfiguration", () => {
  it("should produce empty defaults when empty object is passed", () => {
    const config = {} as SavedConnection;
    const result = mergeConfiguration(null, config);

    expect(result).toEqual({
      connection: defaultEmptyConnection,
      schema: {
        edges: [],
        vertices: [],
        totalEdges: 0,
        totalVertices: 0,
      },
    });
  });

  it("should produce empty schema when no schema provided", () => {
    const config = createRandomSavedConnection();
    const result = mergeConfiguration(null, config);

    expect(result).toEqual({
      ...config,
      connection: {
        ...defaultEmptyConnection,
        ...config.connection,
      },
      schema: {
        edges: [],
        vertices: [],
        totalEdges: 0,
        totalVertices: 0,
      },
    } satisfies MergedConfiguration);
  });

  it("should use schema when provided", () => {
    const config = createRandomSavedConnection();
    const schema = createRandomSchema();
    const result = mergeConfiguration(schema, config);

    const expectedSchema = {
      ...schema,
      vertices: schema.vertices
        .map(v => ({
          ...defaultVertexTypeConfig,
          ...v,
        }))
        .map(patchToRemoveDisplayLabel)
        .toSorted(byType),
      edges: schema.edges
        .map(e => ({
          ...defaultEdgeTypeConfig,
          ...e,
        }))
        .map(patchToRemoveDisplayLabel),
      edgeConnections: schema.edgeConnections,
    } satisfies SchemaStorageModel;

    expect(result.schema?.vertices).toEqual(expectedSchema.vertices);
    expect(result.schema?.edges).toEqual(expectedSchema.edges);
    expect(result.schema?.edgeConnections).toEqual(
      expectedSchema.edgeConnections,
    );
    expect(result.schema).toEqual(expectedSchema);
    expect(result).toEqual({
      ...config,
      connection: {
        ...defaultEmptyConnection,
        ...config.connection,
        graphDbUrl: config.connection?.graphDbUrl ?? "",
      },
      schema: expectedSchema,
    } satisfies MergedConfiguration);
  });

  it("should have undefined vertex display label when not provided", () => {
    const config = createRandomSavedConnection();
    const schema = createRandomSchema();

    const vtConfig = createRandomVertexTypeConfig();
    delete vtConfig.displayLabel;
    schema.vertices = [vtConfig];

    const result = mergeConfiguration(schema, config);

    const actualVtConfig = result.schema?.vertices.find(
      v => v.type === vtConfig.type,
    );

    expect(actualVtConfig?.displayLabel).toBeUndefined();
  });

  it("should have undefined edge display label when not provided", () => {
    const config: SavedConnection = createRandomSavedConnection();
    const schema = createRandomSchema();

    const etConfig = createRandomEdgeTypeConfig();
    delete etConfig.displayLabel;
    schema.edges = [etConfig];

    const result = mergeConfiguration(schema, config);

    const actualEtConfig = result.schema?.edges.find(
      e => e.type === etConfig.type,
    );

    expect(actualEtConfig?.displayLabel).toBeUndefined();
  });

  it("should ignore a schema embedded on the stored config and use the active schema", () => {
    // A legacy stored config may carry an embedded schema (the field that was
    // removed from SavedConnection). The merge must source its schema solely
    // from the active schema argument, never from the stored config.
    const staleVertex = createRandomVertexTypeConfig();
    staleVertex.type = createVertexType("StaleType");
    const staleSchema = createRandomSchema();
    staleSchema.vertices = [staleVertex];

    const config = {
      ...createRandomSavedConnection(),
      schema: staleSchema,
    } as SavedConnection & { schema: SchemaStorageModel };

    const activeVertex = createRandomVertexTypeConfig();
    activeVertex.type = createVertexType("ActiveType");
    const activeSchema = createRandomSchema();
    activeSchema.vertices = [activeVertex];

    const result = mergeConfiguration(activeSchema, config);

    expect(result.schema.vertices.map(v => v.type)).toEqual([
      createVertexType("ActiveType"),
    ]);
  });
});

/** Sorts the configs by type name */
function byType(a: VertexTypeConfig, b: VertexTypeConfig) {
  return a.type.localeCompare(b.type);
}

describe("patchToRemoveDisplayLabel", () => {
  it("should remove displayLabel", () => {
    const config = createRandomVertexTypeConfig();
    config.displayLabel = createRandomName("displayLabel");
    config.attributes.forEach(
      a => ((a as any).displayLabel = createRandomName("displayLabel")),
    );
    const result = patchToRemoveDisplayLabel(config);

    expect(result).not.toHaveProperty("displayLabel");
    for (const attr of result.attributes) {
      expect(attr).not.toHaveProperty("displayLabel");
    }
  });

  it("should not mutate the original config", () => {
    const config = createRandomVertexTypeConfig();
    config.displayLabel = createRandomName("displayLabel");
    config.attributes.forEach(
      a => ((a as any).displayLabel = createRandomName("displayLabel")),
    );
    const originalDisplayLabel = config.displayLabel;
    const originalAttrDisplayLabels = config.attributes.map(a =>
      "displayLabel" in a ? a.displayLabel : undefined,
    );

    patchToRemoveDisplayLabel(config);

    expect(config.displayLabel).toBe(originalDisplayLabel);
    config.attributes.forEach((a, i) => {
      expect((a as any).displayLabel).toBe(originalAttrDisplayLabels[i]);
    });
  });
});

describe("getDefaultVertexTypeConfig", () => {
  test("should return default config with given type", () => {
    const result = getDefaultVertexTypeConfig(createVertexType("Person"));
    expect(result).toStrictEqual({
      ...defaultVertexTypeConfig,
      type: createVertexType("Person"),
    });
  });
});

describe("getDefaultEdgeTypeConfig", () => {
  test("should return default config with given type", () => {
    const result = getDefaultEdgeTypeConfig(createEdgeType("knows"));
    expect(result).toStrictEqual({
      ...defaultEdgeTypeConfig,
      type: createEdgeType("knows"),
    });
  });
});

describe("mergedConfigurationSelector", () => {
  it("keeps its value when a user style changes", () => {
    const dbState = new DbState();
    const vertexType = createVertexType("Person");
    const edgeType = createEdgeType("KNOWS");

    const { result } = renderHookWithState(
      () => useAtomValue(mergedConfigurationSelector),
      dbState,
    );
    const before = result.current;

    act(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(vertexType, { type: vertexType, color: "#0000ff" }),
      );
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(edgeType, { type: edgeType, lineColor: "#0000ff" }),
      );
    });

    expect(result.current).toBe(before);
  });
});

describe("vertexTypeConfigSelector", () => {
  it("gives the schema type with defaults and without display labels", () => {
    const dbState = new DbState();
    const type = createVertexType("Person");
    const attribute = {
      name: "name",
      dataType: "String",
      displayLabel: "Stale",
    };
    dbState.activeSchema.vertices = [
      { type, displayLabel: "Stale", attributes: [attribute] },
    ];

    const { result } = renderHookWithState(
      () => useAtomValue(vertexTypeConfigSelector(type)),
      dbState,
    );

    expect(result.current).toStrictEqual({
      ...defaultVertexTypeConfig,
      type,
      attributes: [{ name: "name", dataType: "String" }],
    });
  });

  it("gives the default config for a type the schema lacks", () => {
    const type = createVertexType("Missing");

    const { result } = renderHookWithState(
      () => useAtomValue(vertexTypeConfigSelector(type)),
      new DbState(),
    );

    expect(result.current).toStrictEqual(getDefaultVertexTypeConfig(type));
  });

  it("gives the default config when no connection is active", () => {
    const dbState = new DbState().withNoActiveConnection();
    const type = createVertexType("Person");
    dbState.activeSchema.vertices = [
      { type, displayLabel: "Stale", attributes: [{ name: "name" }] },
    ];

    const { result } = renderHookWithState(
      () => useAtomValue(vertexTypeConfigSelector(type)),
      dbState,
    );

    expect(result.current).toStrictEqual(getDefaultVertexTypeConfig(type));
  });
  it("keeps its value when a user style changes", () => {
    const dbState = new DbState();
    const type = createVertexType("Person");
    dbState.activeSchema.vertices = [{ type, attributes: [] }];

    const { result } = renderHookWithState(
      () => useAtomValue(vertexTypeConfigSelector(type)),
      dbState,
    );
    const before = result.current;

    act(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(type, { type, color: "#0000ff" }),
      );
    });

    expect(result.current).toBe(before);
  });

  it("keeps its value when the saved connection changes", () => {
    const dbState = new DbState();
    const type = createVertexType("Person");
    dbState.activeSchema.vertices = [{ type, attributes: [] }];

    const { result } = renderHookWithState(
      () => useAtomValue(vertexTypeConfigSelector(type)),
      dbState,
    );
    const before = result.current;

    act(() => {
      getAppStore().set(savedConnectionsAtom, prev =>
        new Map(prev).set(dbState.activeConnection.id, {
          ...dbState.activeConnection,
          displayLabel: "Renamed",
        }),
      );
    });

    expect(result.current).toBe(before);
  });
});

describe("edgeTypeConfigSelector", () => {
  it("gives the schema type with defaults and without display labels", () => {
    const dbState = new DbState();
    const type = createEdgeType("knows");
    const attribute = {
      name: "since",
      dataType: "Date",
      displayLabel: "Stale",
    };
    dbState.activeSchema.edges = [
      { type, displayLabel: "Stale", attributes: [attribute] },
    ];

    const { result } = renderHookWithState(
      () => useAtomValue(edgeTypeConfigSelector(type)),
      dbState,
    );

    expect(result.current).toStrictEqual({
      ...defaultEdgeTypeConfig,
      type,
      attributes: [{ name: "since", dataType: "Date" }],
    });
  });

  it("gives the default config for a type the schema lacks", () => {
    const type = createEdgeType("Missing");

    const { result } = renderHookWithState(
      () => useAtomValue(edgeTypeConfigSelector(type)),
      new DbState(),
    );

    expect(result.current).toStrictEqual(getDefaultEdgeTypeConfig(type));
  });

  it("keeps its value when a user style changes", () => {
    const dbState = new DbState();
    const type = createEdgeType("knows");
    dbState.activeSchema.edges = [{ type, attributes: [] }];

    const { result } = renderHookWithState(
      () => useAtomValue(edgeTypeConfigSelector(type)),
      dbState,
    );
    const before = result.current;

    act(() => {
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(type, { type, lineColor: "#0000ff" }),
      );
    });

    expect(result.current).toBe(before);
  });

  it("keeps its value when the saved connection changes", () => {
    const dbState = new DbState();
    const type = createEdgeType("knows");
    dbState.activeSchema.edges = [{ type, attributes: [] }];

    const { result } = renderHookWithState(
      () => useAtomValue(edgeTypeConfigSelector(type)),
      dbState,
    );
    const before = result.current;

    act(() => {
      getAppStore().set(savedConnectionsAtom, prev =>
        new Map(prev).set(dbState.activeConnection.id, {
          ...dbState.activeConnection,
          displayLabel: "Renamed",
        }),
      );
    });

    expect(result.current).toBe(before);
  });
});
