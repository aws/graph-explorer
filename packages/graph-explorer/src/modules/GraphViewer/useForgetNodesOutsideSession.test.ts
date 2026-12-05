// @vitest-environment happy-dom
import { act } from "@testing-library/react";
import { describe, expect, test } from "vite-plus/test";

import {
  createRenderedVertexId,
  getAppStore,
  nodesAtom,
  toNodeMap,
} from "@/core";
import { DbState, renderHookWithState } from "@/utils/testing";

import { useForgetNodesOutsideSession } from "./useForgetNodesOutsideSession";

function stateWithTwoVertices() {
  const state = new DbState();
  state.createVertexInGraph();
  state.createVertexInGraph();
  const ids = state.vertices.map(vertex => createRenderedVertexId(vertex.id));
  return { state, ids };
}

function memoryOf(ids: string[]) {
  return {
    knownNodeIds: new Set(ids),
    positions: new Map(ids.map(id => [id, { x: 0, y: 0 }])),
  };
}

describe("useForgetNodesOutsideSession", () => {
  test("forgets nodes that are not in the session", () => {
    const { state, ids } = stateWithTwoVertices();
    const { knownNodeIds, positions } = memoryOf([...ids, "gone"]);

    renderHookWithState(
      () => useForgetNodesOutsideSession(knownNodeIds, positions),
      state,
    );

    expect([...knownNodeIds]).toStrictEqual(ids);
    expect([...positions.keys()]).toStrictEqual(ids);
  });

  test("forgets a node removed from the graph", () => {
    const { state, ids } = stateWithTwoVertices();
    const { knownNodeIds, positions } = memoryOf(ids);
    renderHookWithState(
      () => useForgetNodesOutsideSession(knownNodeIds, positions),
      state,
    );

    act(() => getAppStore().set(nodesAtom, toNodeMap([state.vertices[0]])));

    expect([...knownNodeIds]).toStrictEqual([ids[0]]);
    expect([...positions.keys()]).toStrictEqual([ids[0]]);
  });
});
