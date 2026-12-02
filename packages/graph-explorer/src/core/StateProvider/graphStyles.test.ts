// @vitest-environment happy-dom

import { useAtomValue } from "jotai";
import { act } from "react";
import { describe, expect, it } from "vite-plus/test";

import { createEdgeType, createVertexType, getAppStore } from "@/core";
import { DbState, renderHookWithState } from "@/utils/testing";

import {
  appDefaultEdgeStyle,
  appDefaultVertexStyle,
  edgeStyleAtom,
  edgeStyleByTypeAtom,
  type EdgeStyleStorage,
  useEdgeStyling,
  useVertexStyling,
  vertexStyleAtom,
  vertexStyleByTypeAtom,
  type VertexStyleStorage,
} from "./graphStyles";
import { userEdgeStylesAtom, userVertexStylesAtom } from "./storageAtoms";

function createExpectedVertex(existing: VertexStyleStorage) {
  return {
    ...appDefaultVertexStyle,
    ...existing,
  };
}

function createExpectedEdge(existing: EdgeStyleStorage) {
  return {
    ...appDefaultEdgeStyle,
    ...existing,
  };
}

describe("useVertexStyling", () => {
  it("should return defaults when the style does not exist", () => {
    const dbState = new DbState();
    const { result } = renderHookWithState(
      () => useVertexStyling(createVertexType("test")),
      dbState,
    );
    const expected = createExpectedVertex({ type: createVertexType("test") });

    expect(result.current.vertexStyle).toStrictEqual(expected);
  });

  it("should return the vertex style when it exists", () => {
    const dbState = new DbState();
    const style = dbState.addVertexStyle(createVertexType("test"), {
      color: "red",
    });
    const expected = createExpectedVertex(style);

    const { result } = renderHookWithState(
      () => useVertexStyling(createVertexType("test")),
      dbState,
    );

    expect(result.current.vertexStyle).toStrictEqual(expected);
  });

  it("should insert the vertex style when none exist", () => {
    const dbState = new DbState();
    const { result } = renderHookWithState(
      () => useVertexStyling(createVertexType("test")),
      dbState,
    );

    act(() => result.current.setVertexStyle({ color: "red" }));

    expect(result.current.vertexStyle).toStrictEqual(
      createExpectedVertex({ type: createVertexType("test"), color: "red" }),
    );
  });

  it("should update the existing style, merging new styles", () => {
    const dbState = new DbState();
    const { result } = renderHookWithState(
      () => useVertexStyling(createVertexType("test")),
      dbState,
    );

    act(() =>
      result.current.setVertexStyle({ color: "red", borderColor: "green" }),
    );
    act(() => result.current.setVertexStyle({ borderColor: "blue" }));

    expect(result.current.vertexStyle).toStrictEqual(
      createExpectedVertex({
        type: createVertexType("test"),
        color: "red",
        borderColor: "blue",
      }),
    );
  });

  it("should reset the vertex style", () => {
    const dbState = new DbState();
    dbState.addVertexStyle(createVertexType("test"), { borderColor: "blue" });

    const { result } = renderHookWithState(
      () => useVertexStyling(createVertexType("test")),
      dbState,
    );

    act(() => result.current.resetVertexStyle());

    expect(result.current.vertexStyle).toStrictEqual(
      createExpectedVertex({ type: createVertexType("test") }),
    );
  });

  it("should not affect other vertex styles when updating", () => {
    const dbState = new DbState();
    dbState.addVertexStyle(createVertexType("type1"), { color: "red" });
    dbState.addVertexStyle(createVertexType("type2"), { color: "blue" });

    const { result } = renderHookWithState(
      () => useVertexStyling(createVertexType("type1")),
      dbState,
    );

    act(() => result.current.setVertexStyle({ borderColor: "green" }));

    // Check that type1 was updated
    expect(result.current.vertexStyle).toStrictEqual(
      createExpectedVertex({
        type: createVertexType("type1"),
        color: "red",
        borderColor: "green",
      }),
    );

    // Check that type2 was not affected by getting its hook
    const { result: result2 } = renderHookWithState(
      () => useVertexStyling(createVertexType("type2")),
      dbState,
    );
    expect(result2.current.vertexStyle).toStrictEqual(
      createExpectedVertex({
        type: createVertexType("type2"),
        color: "blue",
      }),
    );
  });

  it("should not affect other vertex styles when resetting", () => {
    const dbState = new DbState();
    dbState.addVertexStyle(createVertexType("type1"), { color: "red" });
    dbState.addVertexStyle(createVertexType("type2"), { color: "blue" });

    const { result } = renderHookWithState(
      () => useVertexStyling(createVertexType("type1")),
      dbState,
    );

    act(() => result.current.resetVertexStyle());

    expect(result.current.vertexStyle).toStrictEqual(
      createExpectedVertex({ type: createVertexType("type1") }),
    );

    // Check that type2 still exists
    const { result: result2 } = renderHookWithState(
      () => useVertexStyling(createVertexType("type2")),
      dbState,
    );
    expect(result2.current.vertexStyle).toStrictEqual(
      createExpectedVertex({
        type: createVertexType("type2"),
        color: "blue",
      }),
    );
  });

  it("should handle empty style updates", () => {
    const dbState = new DbState();
    const { result } = renderHookWithState(
      () => useVertexStyling(createVertexType("test")),
      dbState,
    );

    act(() => result.current.setVertexStyle({}));

    expect(result.current.vertexStyle).toStrictEqual(
      createExpectedVertex({ type: createVertexType("test") }),
    );
  });
  it("saves only the draft fields that differ from the defaults", () => {
    const dbState = new DbState();
    const vertexType = createVertexType("test");
    const { result } = renderHookWithState(
      () => useVertexStyling(vertexType),
      dbState,
    );

    act(() =>
      result.current.saveVertexStyle({
        ...appDefaultVertexStyle,
        color: "#ff0000",
      }),
    );

    expect(
      getAppStore().get(userVertexStylesAtom).get(vertexType),
    ).toStrictEqual({ type: vertexType, color: "#ff0000" });
  });

  it("keeps stored fields the draft does not edit", () => {
    const dbState = new DbState();
    const vertexType = createVertexType("test");
    dbState.addVertexStyle(vertexType, {
      displayLabel: "People",
      color: "#00ff00",
    });
    const { result } = renderHookWithState(
      () => useVertexStyling(vertexType),
      dbState,
    );

    act(() => result.current.saveVertexStyle(appDefaultVertexStyle));

    expect(
      getAppStore().get(userVertexStylesAtom).get(vertexType),
    ).toStrictEqual({ type: vertexType, displayLabel: "People" });
  });

  it("deletes the entry when the draft equals the defaults", () => {
    const dbState = new DbState();
    const vertexType = createVertexType("test");
    dbState.addVertexStyle(vertexType, { borderColor: "blue" });
    const { result } = renderHookWithState(
      () => useVertexStyling(vertexType),
      dbState,
    );

    act(() => result.current.saveVertexStyle(appDefaultVertexStyle));

    expect(getAppStore().get(userVertexStylesAtom).has(vertexType)).toBe(false);
  });

  it("does not affect other types when saving", () => {
    const dbState = new DbState();
    const type1 = createVertexType("type1");
    const type2 = createVertexType("type2");
    dbState.addVertexStyle(type1, { color: "red" });
    dbState.addVertexStyle(type2, { color: "blue" });
    const { result } = renderHookWithState(
      () => useVertexStyling(type1),
      dbState,
    );

    act(() =>
      result.current.saveVertexStyle({
        ...appDefaultVertexStyle,
        borderColor: "green",
      }),
    );

    expect(getAppStore().get(userVertexStylesAtom).get(type2)).toStrictEqual({
      type: type2,
      color: "blue",
    });
  });
});

describe("useEdgeStyling", () => {
  it("should return defaults when the style does not exist", () => {
    const dbState = new DbState();
    const { result } = renderHookWithState(
      () => useEdgeStyling(createEdgeType("test")),
      dbState,
    );

    expect(result.current.edgeStyle).toStrictEqual(
      createExpectedEdge({ type: createEdgeType("test") }),
    );
  });

  it("should return the edge style when it exists", () => {
    const dbState = new DbState();
    const style = dbState.addEdgeStyle(createEdgeType("test"), {
      lineColor: "red",
    });
    const { result } = renderHookWithState(
      () => useEdgeStyling(createEdgeType("test")),
      dbState,
    );

    expect(result.current.edgeStyle).toStrictEqual(createExpectedEdge(style));
  });

  it("should insert the edge style when none exist", () => {
    const dbState = new DbState();
    const { result } = renderHookWithState(
      () => useEdgeStyling(createEdgeType("test")),
      dbState,
    );

    act(() => result.current.setEdgeStyle({ lineColor: "red" }));

    expect(result.current.edgeStyle).toStrictEqual(
      createExpectedEdge({
        type: createEdgeType("test"),
        lineColor: "red",
      }),
    );
  });

  it("should update the existing style, merging new styles", () => {
    const dbState = new DbState();
    const { result } = renderHookWithState(
      () => useEdgeStyling(createEdgeType("test")),
      dbState,
    );

    act(() =>
      result.current.setEdgeStyle({ lineColor: "red", labelColor: "green" }),
    );
    act(() => result.current.setEdgeStyle({ labelColor: "blue" }));

    expect(result.current.edgeStyle).toStrictEqual(
      createExpectedEdge({
        type: createEdgeType("test"),
        lineColor: "red",
        labelColor: "blue",
      }),
    );
  });

  it("should reset the edge style", () => {
    const dbState = new DbState();
    const { result } = renderHookWithState(
      () => useEdgeStyling(createEdgeType("test")),
      dbState,
    );

    act(() => result.current.setEdgeStyle({ labelColor: "blue" }));
    act(() => result.current.resetEdgeStyle());

    expect(result.current.edgeStyle).toStrictEqual(
      createExpectedEdge({ type: createEdgeType("test") }),
    );
  });

  it("should not affect other edge styles when updating", () => {
    const dbState = new DbState();
    dbState.addEdgeStyle(createEdgeType("type1"), { lineColor: "red" });
    dbState.addEdgeStyle(createEdgeType("type2"), { lineColor: "blue" });

    const { result } = renderHookWithState(
      () => useEdgeStyling(createEdgeType("type1")),
      dbState,
    );

    act(() => result.current.setEdgeStyle({ labelColor: "green" }));

    // Check that type1 was updated
    expect(result.current.edgeStyle).toStrictEqual(
      createExpectedEdge({
        type: createEdgeType("type1"),
        lineColor: "red",
        labelColor: "green",
      }),
    );

    // Check that type2 was not affected
    const { result: result2 } = renderHookWithState(
      () => useEdgeStyling(createEdgeType("type2")),
      dbState,
    );
    expect(result2.current.edgeStyle).toStrictEqual(
      createExpectedEdge({
        type: createEdgeType("type2"),
        lineColor: "blue",
      }),
    );
  });

  it("should not affect other edge styles when resetting", () => {
    const dbState = new DbState();
    dbState.addEdgeStyle(createEdgeType("type1"), { lineColor: "red" });
    dbState.addEdgeStyle(createEdgeType("type2"), { lineColor: "blue" });

    const { result } = renderHookWithState(
      () => useEdgeStyling(createEdgeType("type1")),
      dbState,
    );

    act(() => result.current.resetEdgeStyle());

    expect(result.current.edgeStyle).toStrictEqual(
      createExpectedEdge({ type: createEdgeType("type1") }),
    );

    // Check that type2 still exists
    const { result: result2 } = renderHookWithState(
      () => useEdgeStyling(createEdgeType("type2")),
      dbState,
    );
    expect(result2.current.edgeStyle).toStrictEqual(
      createExpectedEdge({
        type: createEdgeType("type2"),
        lineColor: "blue",
      }),
    );
  });

  it("should handle empty style updates", () => {
    const dbState = new DbState();
    const { result } = renderHookWithState(
      () => useEdgeStyling(createEdgeType("test")),
      dbState,
    );

    act(() => result.current.setEdgeStyle({}));

    expect(result.current.edgeStyle).toStrictEqual(
      createExpectedEdge({ type: createEdgeType("test") }),
    );
  });
  it("saves only the draft fields that differ from the defaults", () => {
    const dbState = new DbState();
    const edgeType = createEdgeType("test");
    const { result } = renderHookWithState(
      () => useEdgeStyling(edgeType),
      dbState,
    );

    act(() =>
      result.current.saveEdgeStyle({
        ...appDefaultEdgeStyle,
        lineColor: "#ff0000",
      }),
    );

    expect(getAppStore().get(userEdgeStylesAtom).get(edgeType)).toStrictEqual({
      type: edgeType,
      lineColor: "#ff0000",
    });
  });

  it("keeps stored fields the draft does not edit", () => {
    const dbState = new DbState();
    const edgeType = createEdgeType("test");
    dbState.addEdgeStyle(edgeType, {
      displayLabel: "Knows",
      lineColor: "#00ff00",
    });
    const { result } = renderHookWithState(
      () => useEdgeStyling(edgeType),
      dbState,
    );

    act(() => result.current.saveEdgeStyle(appDefaultEdgeStyle));

    expect(getAppStore().get(userEdgeStylesAtom).get(edgeType)).toStrictEqual({
      type: edgeType,
      displayLabel: "Knows",
    });
  });

  it("deletes the entry when the draft equals the defaults", () => {
    const dbState = new DbState();
    const edgeType = createEdgeType("test");
    dbState.addEdgeStyle(edgeType, { lineColor: "blue" });
    const { result } = renderHookWithState(
      () => useEdgeStyling(edgeType),
      dbState,
    );

    act(() => result.current.saveEdgeStyle(appDefaultEdgeStyle));

    expect(getAppStore().get(userEdgeStylesAtom).has(edgeType)).toBe(false);
  });

  it("does not affect other types when saving", () => {
    const dbState = new DbState();
    const type1 = createEdgeType("type1");
    const type2 = createEdgeType("type2");
    dbState.addEdgeStyle(type1, { lineColor: "red" });
    dbState.addEdgeStyle(type2, { lineColor: "blue" });
    const { result } = renderHookWithState(
      () => useEdgeStyling(type1),
      dbState,
    );

    act(() =>
      result.current.saveEdgeStyle({
        ...appDefaultEdgeStyle,
        labelColor: "green",
      }),
    );

    expect(getAppStore().get(userEdgeStylesAtom).get(type2)).toStrictEqual({
      type: type2,
      lineColor: "blue",
    });
  });
});

describe("useDeferredAtom integration", () => {
  it("should handle multiple rapid updates correctly", () => {
    const dbState = new DbState();
    const { result } = renderHookWithState(
      () => useVertexStyling(createVertexType("test")),
      dbState,
    );

    // Simulate rapid updates that might happen in real usage
    act(() => {
      result.current.setVertexStyle({ color: "red" });
      result.current.setVertexStyle({ borderColor: "blue" });
      result.current.setVertexStyle({ shape: "ellipse" });
    });

    expect(result.current.vertexStyle).toStrictEqual(
      createExpectedVertex({
        type: createVertexType("test"),
        color: "red",
        borderColor: "blue",
        shape: "ellipse",
      }),
    );
  });

  it("should handle deferred atom updates correctly", () => {
    const dbState = new DbState();
    const { result } = renderHookWithState(
      () => useVertexStyling(createVertexType("test")),
      dbState,
    );

    // Test that the deferred atom pattern works with the hook
    act(() => result.current.setVertexStyle({ color: "red" }));

    // The hook should immediately reflect the change in its local state
    expect(result.current.vertexStyle).toStrictEqual(
      createExpectedVertex({
        type: createVertexType("test"),
        color: "red",
      }),
    );

    // Test that subsequent updates work correctly
    act(() => result.current.setVertexStyle({ borderColor: "blue" }));

    expect(result.current.vertexStyle).toStrictEqual(
      createExpectedVertex({
        type: createVertexType("test"),
        color: "red",
        borderColor: "blue",
      }),
    );
  });
});

describe("vertexStyleAtom", () => {
  it("should return stored styles for a known type", () => {
    const dbState = new DbState();
    const vertexType = createVertexType("Person");
    dbState.addVertexStyle(vertexType, { color: "#ff0000" });

    const { result } = renderHookWithState(
      () => useAtomValue(vertexStyleAtom),
      dbState,
    );

    expect(result.current.get(vertexType)).toStrictEqual(
      createExpectedVertex({ type: vertexType, color: "#ff0000" }),
    );
  });

  it("should return defaults for an unknown type", () => {
    const dbState = new DbState();
    const vertexType = createVertexType("Unknown");

    const { result } = renderHookWithState(
      () => useAtomValue(vertexStyleAtom),
      dbState,
    );

    expect(result.current.get(vertexType)).toStrictEqual(
      createExpectedVertex({ type: vertexType }),
    );
  });
});

describe("edgeStyleAtom", () => {
  it("should return stored styles for a known type", () => {
    const dbState = new DbState();
    const edgeType = createEdgeType("KNOWS");
    dbState.addEdgeStyle(edgeType, { lineColor: "#00ff00" });

    const { result } = renderHookWithState(
      () => useAtomValue(edgeStyleAtom),
      dbState,
    );

    expect(result.current.get(edgeType)).toStrictEqual(
      createExpectedEdge({ type: edgeType, lineColor: "#00ff00" }),
    );
  });

  it("should return defaults for an unknown type", () => {
    const dbState = new DbState();
    const edgeType = createEdgeType("Unknown");

    const { result } = renderHookWithState(
      () => useAtomValue(edgeStyleAtom),
      dbState,
    );

    expect(result.current.get(edgeType)).toStrictEqual(
      createExpectedEdge({ type: edgeType }),
    );
  });
});

describe("vertexStyleByTypeAtom", () => {
  it("keeps a type's resolved style when another type's style changes", () => {
    const dbState = new DbState();
    const person = createVertexType("Person");
    const company = createVertexType("Company");
    dbState.addVertexStyle(person, { color: "#ff0000" });
    dbState.addVertexStyle(company, { color: "#00ff00" });

    const { result } = renderHookWithState(
      () => useAtomValue(vertexStyleByTypeAtom(person)),
      dbState,
    );
    const before = result.current;

    act(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(company, {
          ...prev.get(company),
          color: "#0000ff",
          type: company,
        }),
      );
    });

    expect(result.current).toBe(before);
  });

  it("resolves a new style when the type's own style changes", () => {
    const dbState = new DbState();
    const person = createVertexType("Person");
    dbState.addVertexStyle(person, { color: "#ff0000" });

    const { result } = renderHookWithState(
      () => useAtomValue(vertexStyleByTypeAtom(person)),
      dbState,
    );

    act(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(person, {
          ...prev.get(person),
          color: "#0000ff",
          type: person,
        }),
      );
    });

    expect(result.current.color).toBe("#0000ff");
  });
});

describe("edgeStyleByTypeAtom", () => {
  it("keeps a type's resolved style when another type's style changes", () => {
    const dbState = new DbState();
    const knows = createEdgeType("KNOWS");
    const worksAt = createEdgeType("WORKS_AT");
    dbState.addEdgeStyle(knows, { lineColor: "#ff0000" });
    dbState.addEdgeStyle(worksAt, { lineColor: "#00ff00" });

    const { result } = renderHookWithState(
      () => useAtomValue(edgeStyleByTypeAtom(knows)),
      dbState,
    );
    const before = result.current;

    act(() => {
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(worksAt, {
          ...prev.get(worksAt),
          lineColor: "#0000ff",
          type: worksAt,
        }),
      );
    });

    expect(result.current).toBe(before);
  });

  it("resolves a new style when the type's own style changes", () => {
    const dbState = new DbState();
    const knows = createEdgeType("KNOWS");
    dbState.addEdgeStyle(knows, { lineColor: "#ff0000" });

    const { result } = renderHookWithState(
      () => useAtomValue(edgeStyleByTypeAtom(knows)),
      dbState,
    );

    act(() => {
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(knows, {
          ...prev.get(knows),
          lineColor: "#0000ff",
          type: knows,
        }),
      );
    });

    expect(result.current.lineColor).toBe("#0000ff");
  });
});
