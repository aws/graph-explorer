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

describe("useForgetNodesOutsideSession", () => {
  test("forgets nodes that are not in the session", () => {
    const { state, ids } = stateWithTwoVertices();
    const knownNodeIds = new Set<string>([...ids, "gone"]);

    renderHookWithState(
      () => useForgetNodesOutsideSession(knownNodeIds),
      state,
    );

    expect(knownNodeIds).toStrictEqual(new Set(ids));
  });

  test("forgets a node removed from the graph", () => {
    const { state, ids } = stateWithTwoVertices();
    const knownNodeIds = new Set<string>(ids);
    renderHookWithState(
      () => useForgetNodesOutsideSession(knownNodeIds),
      state,
    );

    act(() => getAppStore().set(nodesAtom, toNodeMap([state.vertices[0]])));

    expect(knownNodeIds).toStrictEqual(new Set([ids[0]]));
  });
});
