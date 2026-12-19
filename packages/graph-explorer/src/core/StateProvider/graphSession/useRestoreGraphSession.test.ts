// @vitest-environment happy-dom

import { act } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import * as Connector from "@/connector";
import { edgesAtom, getAppStore, nodesAtom } from "@/core";
import {
  createRandomEntities,
  createRandomGraphViewLayout,
  createRandomVertex,
  DbState,
  FakeExplorer,
} from "@/utils/testing";
import { renderHookWithState } from "@/utils/testing/renderHookWithJotai";

import type { GraphSessionStorageModel } from "./storage";

import { graphViewLayoutAlgorithmAtom } from "./graphViewLayoutAlgorithm";
import { activeGraphSessionAtom } from "./storage";
import { useAvailablePreviousSession } from "./useAvailablePreviousSession";
import { useRestoreGraphSession } from "./useRestoreGraphSession";

function fetchResultWith(
  entities: Connector.FetchEntityDetailsResult["entities"],
): Connector.FetchEntityDetailsResult {
  return {
    entities,
    counts: { notFound: { vertices: 0, edges: 0, total: 0 } },
  };
}

describe("useRestoreGraphSession", () => {
  it("restores the session's entities and its layout", async () => {
    const entities = createRandomEntities();
    vi.spyOn(Connector, "fetchEntityDetails").mockResolvedValue(
      fetchResultWith({ vertices: entities.vertices, edges: entities.edges }),
    );
    vi.spyOn(Connector, "notifyOnIncompleteRestoration").mockImplementation(
      () => undefined,
    );

    const dbState = new DbState().withGraphViewLayout({
      ...createRandomGraphViewLayout(),
      layoutAlgorithm: "DAGRE_LR",
    });
    const { result } = renderHookWithState(
      () => useRestoreGraphSession(),
      dbState,
    );
    const store = getAppStore();

    const session: GraphSessionStorageModel = {
      vertices: new Set(entities.vertices.map(v => v.id)),
      edges: new Set(entities.edges.map(e => e.id)),
      layout: "CONCENTRIC",
    };

    await act(async () => {
      await result.current.mutateAsync(session);
    });

    expect(store.get(graphViewLayoutAlgorithmAtom)).toBe("CONCENTRIC");
    expect(new Set(store.get(nodesAtom).keys())).toStrictEqual(
      session.vertices,
    );
    expect(new Set(store.get(edgesAtom).keys())).toStrictEqual(session.edges);
    expect(store.get(activeGraphSessionAtom)?.layout).toBe("CONCENTRIC");
  });

  it("stops offering a session when all its entities are gone", async () => {
    const session: GraphSessionStorageModel = {
      vertices: new Set([createRandomVertex().id]),
      edges: new Set(),
      layout: "CONCENTRIC",
    };
    const { result } = renderHookWithState(
      () => ({
        restore: useRestoreGraphSession(),
        previous: useAvailablePreviousSession(),
      }),
      new DbState(new FakeExplorer()),
    );
    const store = getAppStore();
    act(() => {
      store.set(activeGraphSessionAtom, session);
    });
    expect(result.current.previous).toStrictEqual(session);

    await act(async () => {
      const restored = await result.current.restore.mutateAsync(session);
      expect(restored.counts.notFound).toStrictEqual({
        vertices: 1,
        edges: 0,
        total: 1,
      });
    });

    expect(result.current.previous).toBeNull();
    expect(store.get(activeGraphSessionAtom)).toStrictEqual({
      vertices: new Set(),
      edges: new Set(),
      layout: "CONCENTRIC",
    });
  });

  it("keeps the current layout when the session has none", async () => {
    vi.spyOn(Connector, "fetchEntityDetails").mockResolvedValue(
      fetchResultWith({ vertices: [], edges: [] }),
    );
    vi.spyOn(Connector, "notifyOnIncompleteRestoration").mockImplementation(
      () => undefined,
    );

    const dbState = new DbState().withGraphViewLayout({
      ...createRandomGraphViewLayout(),
      layoutAlgorithm: "DAGRE_LR",
    });
    const { result } = renderHookWithState(
      () => useRestoreGraphSession(),
      dbState,
    );
    const store = getAppStore();

    const legacySession: GraphSessionStorageModel = {
      vertices: new Set(),
      edges: new Set(),
    };

    await act(async () => {
      await result.current.mutateAsync(legacySession);
    });

    expect(store.get(graphViewLayoutAlgorithmAtom)).toBe("DAGRE_LR");
  });

  it("keeps the layout and saved session when the restore fetch fails", async () => {
    const dbState = new DbState().withGraphViewLayout({
      ...createRandomGraphViewLayout(),
      layoutAlgorithm: "DAGRE_LR",
    });
    const { result } = renderHookWithState(
      () => useRestoreGraphSession(),
      dbState,
    );
    const store = getAppStore();

    vi.spyOn(Connector, "fetchEntityDetails").mockRejectedValue(
      new Error("fetch failed"),
    );

    const session: GraphSessionStorageModel = {
      vertices: new Set([createRandomVertex().id]),
      edges: new Set(),
      layout: "CONCENTRIC",
    };

    act(() => {
      store.set(activeGraphSessionAtom, session);
    });

    await act(async () => {
      await expect(result.current.mutateAsync(session)).rejects.toThrow(
        "fetch failed",
      );
    });

    expect(store.get(activeGraphSessionAtom)).toStrictEqual(session);
    expect(store.get(graphViewLayoutAlgorithmAtom)).toBe("DAGRE_LR");
  });
});
