// @vitest-environment happy-dom

import { createRandomName } from "@shared/utils/testing";
import { act } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";

import type { TextTransformer } from "@/hooks";

import {
  createEdgeType,
  createVertexType,
  getAppStore,
  userEdgeStylesAtom,
  userVertexStylesAtom,
} from "@/core";
import { LABELS, SEARCH_TOKENS } from "@/utils";
import {
  createRandomEdgeStyle,
  createRandomEdgeTypeConfig,
  createRandomVertexStyle,
  createRandomVertexTypeConfig,
  DbState,
  renderHookWithState,
} from "@/utils/testing";

import {
  mapToDisplayEdgeTypeConfig,
  mapToDisplayVertexTypeConfig,
  useDisplayEdgeTypeConfig,
  useDisplayEdgeTypeConfigs,
  useDisplayVertexTypeConfig,
  useDisplayVertexTypeConfigs,
  useSearchableAttributes,
} from "./displayTypeConfigs";
import { RDFS_LABEL_URI } from "./sortAttributeByName";

// Simple identity text transformer for testing (non-SPARQL behavior)
const identityTextTransform: TextTransformer = (text: string) => text;

describe("useDisplayVertexTypeConfig", () => {
  it("should use default values when the vertex type is not in the schema", () => {
    const vtConfig = createRandomVertexTypeConfig();

    const { result } = renderHookWithState(() =>
      useDisplayVertexTypeConfig(vtConfig.type),
    );

    expect(result.current.type).toBe(vtConfig.type);
    expect(result.current.displayLabel).toBe(vtConfig.type);
  });

  it("should use missing value string when type is empty", () => {
    const { result } = renderHookWithState(() =>
      useDisplayVertexTypeConfig(createVertexType("")),
    );

    expect(result.current.displayLabel).toBe(LABELS.MISSING_TYPE);
  });

  it("should ignore display label from schema", () => {
    const dbState = new DbState();
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.displayLabel = createRandomName("displayLabel");
    dbState.activeSchema.vertices.push(vtConfig);

    const { result } = renderHookWithState(
      () => useDisplayVertexTypeConfig(vtConfig.type),
      dbState,
    );

    expect(result.current.displayLabel).toBe(vtConfig.type);
  });

  it("should use display label from user style", () => {
    const dbState = new DbState();
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.displayLabel = createRandomName("displayLabel");
    dbState.activeSchema.vertices.push(vtConfig);
    dbState.vertexStyles.set(vtConfig.type, vtConfig);

    const { result } = renderHookWithState(
      () => useDisplayVertexTypeConfig(vtConfig.type),
      dbState,
    );

    expect(result.current.displayLabel).toBe(vtConfig.displayLabel);
  });
});

describe("mapToDisplayVertexTypeConfig", () => {
  it("should map attributes with display labels", () => {
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.attributes = [
      { name: "firstName", dataType: "String" },
      { name: "age", dataType: "Number" },
    ];
    const style = createRandomVertexStyle();

    const result = mapToDisplayVertexTypeConfig(
      vtConfig,
      style.displayLabel,
      identityTextTransform,
    );

    expect(result.attributes).toStrictEqual([
      {
        name: "age",
        displayLabel: "age",
        dataType: "Number",
        isSearchable: false,
      },
      {
        name: "firstName",
        displayLabel: "firstName",
        dataType: "String",
        isSearchable: true,
      },
    ]);
  });

  it("should sort attributes alphabetically by name", () => {
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.attributes = [
      { name: "zebra", dataType: "String" },
      { name: "apple", dataType: "String" },
      { name: "middle", dataType: "String" },
    ];
    const style = createRandomVertexStyle();

    const result = mapToDisplayVertexTypeConfig(
      vtConfig,
      style.displayLabel,
      identityTextTransform,
    );

    expect(result.attributes.map(a => a.name)).toStrictEqual([
      "apple",
      "middle",
      "zebra",
    ]);
  });

  it("should sort rdfs:label as the first attribute", () => {
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.attributes = [
      { name: "zebra", dataType: "String" },
      { name: RDFS_LABEL_URI, dataType: "String" },
      { name: "apple", dataType: "String" },
      { name: "middle", dataType: "String" },
    ];
    const style = createRandomVertexStyle();

    const result = mapToDisplayVertexTypeConfig(
      vtConfig,
      style.displayLabel,
      identityTextTransform,
    );

    expect(result.attributes.map(a => a.name)).toStrictEqual([
      RDFS_LABEL_URI,
      "apple",
      "middle",
      "zebra",
    ]);
  });

  it("should sort rdfs:label first even when it appears last", () => {
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.attributes = [
      { name: "aaa", dataType: "String" },
      { name: "bbb", dataType: "String" },
      { name: "ccc", dataType: "String" },
      { name: RDFS_LABEL_URI, dataType: "String" },
    ];
    const style = createRandomVertexStyle();

    const result = mapToDisplayVertexTypeConfig(
      vtConfig,
      style.displayLabel,
      identityTextTransform,
    );

    expect(result.attributes[0].name).toBe(RDFS_LABEL_URI);
    expect(result.attributes.map(a => a.name)).toStrictEqual([
      RDFS_LABEL_URI,
      "aaa",
      "bbb",
      "ccc",
    ]);
  });

  it("should mark String attributes as searchable by default", () => {
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.attributes = [
      { name: "name", dataType: "String" },
      { name: "email", dataType: "String" },
    ];
    const style = createRandomVertexStyle();

    const result = mapToDisplayVertexTypeConfig(
      vtConfig,
      style.displayLabel,
      identityTextTransform,
    );

    expect(result.attributes).toStrictEqual([
      {
        name: "email",
        displayLabel: "email",
        dataType: "String",
        isSearchable: true,
      },
      {
        name: "name",
        displayLabel: "name",
        dataType: "String",
        isSearchable: true,
      },
    ]);
  });

  it("should mark non-String attributes as not searchable", () => {
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.attributes = [
      { name: "age", dataType: "Number" },
      { name: "active", dataType: "Boolean" },
      { name: "created", dataType: "Date" },
    ];
    const style = createRandomVertexStyle();

    const result = mapToDisplayVertexTypeConfig(
      vtConfig,
      style.displayLabel,
      identityTextTransform,
    );

    expect(result.attributes.every(a => !a.isSearchable)).toBe(true);
  });

  it("should mark non-String attributes as not searchable even when searchable in schema", () => {
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.attributes = [
      { name: "age", dataType: "Number" },
      { name: "active", dataType: "Boolean" },
      { name: "created", dataType: "Date" },
    ];
    const style = createRandomVertexStyle();

    const result = mapToDisplayVertexTypeConfig(
      vtConfig,
      style.displayLabel,
      identityTextTransform,
    );

    expect(result.attributes.every(a => !a.isSearchable)).toBe(true);
  });

  it("should handle attributes without dataType", () => {
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.attributes = [
      { name: "unknown" },
      { name: "name", dataType: "String" },
    ];
    const style = createRandomVertexStyle();

    const result = mapToDisplayVertexTypeConfig(
      vtConfig,
      style.displayLabel,
      identityTextTransform,
    );

    expect(result.attributes).toStrictEqual([
      {
        name: "name",
        displayLabel: "name",
        dataType: "String",
        isSearchable: true,
      },
      {
        name: "unknown",
        displayLabel: "unknown",
        dataType: "«No Type»",
        isSearchable: false,
      },
    ]);
  });

  it("should handle empty attributes array", () => {
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.attributes = [];
    const style = createRandomVertexStyle();

    const result = mapToDisplayVertexTypeConfig(
      vtConfig,
      style.displayLabel,
      identityTextTransform,
    );

    expect(result.attributes).toStrictEqual([]);
  });

  it("should apply custom text transformer to attribute names", () => {
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.attributes = [
      { name: "firstName", dataType: "String" },
      { name: "lastName", dataType: "String" },
      { name: "email", dataType: "String" },
    ];
    const style = createRandomVertexStyle();

    // Custom transformer that uppercases
    const uppercaseTransform: TextTransformer = (text: string) =>
      text.toUpperCase();

    const result = mapToDisplayVertexTypeConfig(
      vtConfig,
      style.displayLabel,
      uppercaseTransform,
    );

    expect(result.attributes.map(a => a.displayLabel)).toStrictEqual([
      "EMAIL",
      "FIRSTNAME",
      "LASTNAME",
    ]);
  });
});

describe("mapToDisplayEdgeTypeConfig", () => {
  it("should sort rdfs:label as the first attribute", () => {
    const etConfig = createRandomEdgeTypeConfig();
    etConfig.attributes = [
      { name: "weight", dataType: "Number" },
      { name: RDFS_LABEL_URI, dataType: "String" },
      { name: "created", dataType: "Date" },
    ];
    const style = createRandomEdgeStyle();

    const result = mapToDisplayEdgeTypeConfig(
      etConfig,
      style.displayLabel,
      identityTextTransform,
    );

    expect(result.attributes.map(a => a.name)).toStrictEqual([
      RDFS_LABEL_URI,
      "created",
      "weight",
    ]);
  });
});

describe("useDisplayEdgeTypeConfig", () => {
  it("should use empty label constant when the type is empty", () => {
    const { result } = renderHookWithState(() =>
      useDisplayEdgeTypeConfig(createEdgeType("")),
    );

    expect(result.current.displayLabel).toBe(LABELS.MISSING_TYPE);
  });

  it("should ignore display label from the config", () => {
    const dbState = new DbState();
    const etConfig = createRandomEdgeTypeConfig();
    etConfig.displayLabel = createRandomName("displayLabel");
    dbState.activeSchema.edges.push(etConfig);

    const { result } = renderHookWithState(
      () => useDisplayEdgeTypeConfig(etConfig.type),
      dbState,
    );

    expect(result.current.displayLabel).toBe(etConfig.type);
  });

  it("should use display label from the user style", () => {
    const dbState = new DbState();
    const etConfig = createRandomEdgeTypeConfig();
    etConfig.displayLabel = createRandomName("displayLabel");
    dbState.activeSchema.edges.push(etConfig);
    dbState.edgeStyles.set(etConfig.type, etConfig);

    const { result } = renderHookWithState(
      () => useDisplayEdgeTypeConfig(etConfig.type),
      dbState,
    );

    expect(result.current.displayLabel).toBe(etConfig.displayLabel);
  });
});

describe("useSearchableAttributes", () => {
  it("should return empty array when no vertex types exist", () => {
    const dbState = new DbState();
    dbState.activeSchema.vertices = [];

    const { result } = renderHookWithState(
      () => useSearchableAttributes(SEARCH_TOKENS.ALL_VERTEX_TYPES),
      dbState,
    );

    expect(result.current).toStrictEqual([]);
  });

  it("should return only searchable attributes for a specific vertex type", () => {
    const dbState = new DbState();
    dbState.activeSchema.vertices = [];
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.attributes = [
      { name: "name", dataType: "String" },
      { name: "age", dataType: "Number" },
      { name: "active", dataType: "Boolean" },
      { name: "created", dataType: "Date" },
    ];
    dbState.activeSchema.vertices.push(vtConfig);

    const { result } = renderHookWithState(
      () => useSearchableAttributes(vtConfig.type),
      dbState,
    );

    expect(result.current).toStrictEqual([
      {
        name: "name",
        displayLabel: "name",
        dataType: "String",
        isSearchable: true,
      },
    ]);
  });

  it("should return empty array when type does not exist", () => {
    const dbState = new DbState();
    dbState.activeSchema.vertices = [];
    const vtConfig = createRandomVertexTypeConfig();
    dbState.activeSchema.vertices.push(vtConfig);

    const { result } = renderHookWithState(
      () => useSearchableAttributes("nonexistent-type"),
      dbState,
    );

    expect(result.current).toStrictEqual([]);
  });

  it("should return searchable attributes from all vertex types when using ALL_VERTEX_TYPES", () => {
    const dbState = new DbState();
    dbState.activeSchema.vertices = [];

    const vtConfig1 = createRandomVertexTypeConfig();
    vtConfig1.attributes = [
      { name: "firstName", dataType: "String" },
      { name: "age", dataType: "Number" },
    ];
    dbState.activeSchema.vertices.push(vtConfig1);

    const vtConfig2 = createRandomVertexTypeConfig();
    vtConfig2.attributes = [
      { name: "lastName", dataType: "String" },
      { name: "active", dataType: "Boolean" },
    ];
    dbState.activeSchema.vertices.push(vtConfig2);

    const { result } = renderHookWithState(
      () => useSearchableAttributes(SEARCH_TOKENS.ALL_VERTEX_TYPES),
      dbState,
    );

    expect(result.current).toStrictEqual([
      {
        name: "firstName",
        displayLabel: "firstName",
        dataType: "String",
        isSearchable: true,
      },
      {
        name: "lastName",
        displayLabel: "lastName",
        dataType: "String",
        isSearchable: true,
      },
    ]);
  });

  it("should deduplicate searchable attributes with the same name across vertex types", () => {
    const dbState = new DbState();
    dbState.activeSchema.vertices = [];

    const vtConfig1 = createRandomVertexTypeConfig();
    vtConfig1.attributes = [
      { name: "sharedAttr", dataType: "String" },
      { name: "uniqueAttr1", dataType: "String" },
    ];
    dbState.activeSchema.vertices.push(vtConfig1);

    const vtConfig2 = createRandomVertexTypeConfig();
    vtConfig2.attributes = [
      { name: "sharedAttr", dataType: "String" },
      { name: "uniqueAttr2", dataType: "String" },
    ];
    dbState.activeSchema.vertices.push(vtConfig2);

    const { result } = renderHookWithState(
      () => useSearchableAttributes(SEARCH_TOKENS.ALL_VERTEX_TYPES),
      dbState,
    );

    expect(result.current).toStrictEqual([
      {
        name: "sharedAttr",
        displayLabel: "sharedAttr",
        dataType: "String",
        isSearchable: true,
      },
      {
        name: "uniqueAttr1",
        displayLabel: "uniqueAttr1",
        dataType: "String",
        isSearchable: true,
      },
      {
        name: "uniqueAttr2",
        displayLabel: "uniqueAttr2",
        dataType: "String",
        isSearchable: true,
      },
    ]);
  });

  it("should sort attributes by display label", () => {
    const dbState = new DbState();
    dbState.activeSchema.vertices = [];
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.attributes = [
      { name: "zebra", dataType: "String" },
      { name: "apple", dataType: "String" },
      { name: "middle", dataType: "String" },
    ];
    dbState.activeSchema.vertices.push(vtConfig);

    const { result } = renderHookWithState(
      () => useSearchableAttributes(vtConfig.type),
      dbState,
    );

    expect(result.current.map(a => a.name)).toStrictEqual([
      "apple",
      "middle",
      "zebra",
    ]);
  });
});

describe("useDisplayVertexTypeConfigs", () => {
  it("keeps every display config when a type's color changes", () => {
    const dbState = new DbState();
    const first = createRandomVertexTypeConfig();
    const second = createRandomVertexTypeConfig();
    dbState.activeSchema.vertices = [first, second];

    const { result } = renderHookWithState(
      () => useDisplayVertexTypeConfigs(),
      dbState,
    );
    const before = result.current;

    act(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(first.type, {
          ...prev.get(first.type),
          color: "#0000ff",
          type: first.type,
        }),
      );
    });

    expect(result.current).toBe(before);
  });

  it("re-sorts the display configs when a display label changes", () => {
    const dbState = new DbState();
    const a = {
      ...createRandomVertexTypeConfig(),
      type: createVertexType("A"),
    };
    const b = {
      ...createRandomVertexTypeConfig(),
      type: createVertexType("B"),
    };
    dbState.activeSchema.vertices = [a, b];

    const { result } = renderHookWithState(
      () => useDisplayVertexTypeConfigs(),
      dbState,
    );

    act(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(a.type, { type: a.type, displayLabel: "Z" }),
      );
    });

    expect(Array.from(result.current.keys())).toStrictEqual([b.type, a.type]);
  });
});

describe("useDisplayEdgeTypeConfigs", () => {
  it("keeps every display config when a type's color changes", () => {
    const dbState = new DbState();
    const first = createRandomEdgeTypeConfig();
    const second = createRandomEdgeTypeConfig();
    dbState.activeSchema.edges = [first, second];

    const { result } = renderHookWithState(
      () => useDisplayEdgeTypeConfigs(),
      dbState,
    );
    const before = result.current;

    act(() => {
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(first.type, {
          ...prev.get(first.type),
          lineColor: "#0000ff",
          type: first.type,
        }),
      );
    });

    expect(result.current).toBe(before);
  });
});
