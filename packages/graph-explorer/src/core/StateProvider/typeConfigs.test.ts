// @vitest-environment happy-dom

import { createRandomName } from "@shared/utils/testing";
import { act } from "@testing-library/react";
import { useAtomValue } from "jotai";
import { describe, expect, it, test } from "vite-plus/test";

import { createEdgeType, createVertexType } from "@/core/entities";
import {
  createRandomVertexTypeConfig,
  DbState,
  renderHookWithState,
} from "@/utils/testing";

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
  patchToRemoveDisplayLabel,
  vertexTypeConfigSelector,
} from "./typeConfigs";

describe("patchToRemoveDisplayLabel", () => {
  it("should remove displayLabel", () => {
    const config = createRandomVertexTypeConfig();
    config.displayLabel = createRandomName("displayLabel");
    config.attributes.forEach(a =>
      Object.assign(a, { displayLabel: createRandomName("displayLabel") }),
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
    config.attributes.forEach(a =>
      Object.assign(a, { displayLabel: createRandomName("displayLabel") }),
    );
    const originalDisplayLabel = config.displayLabel;
    const originalAttrDisplayLabels = config.attributes.map(a =>
      "displayLabel" in a ? a.displayLabel : undefined,
    );

    patchToRemoveDisplayLabel(config);

    expect(config.displayLabel).toBe(originalDisplayLabel);
    config.attributes.forEach((a, i) => {
      expect("displayLabel" in a ? a.displayLabel : undefined).toBe(
        originalAttrDisplayLabels[i],
      );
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
