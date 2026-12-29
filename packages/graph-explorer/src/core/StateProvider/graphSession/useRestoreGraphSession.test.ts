// @vitest-environment happy-dom

import { useQueryClient } from "@tanstack/react-query";
import { waitFor } from "@testing-library/react";
import { act } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import type { VertexDetailsResponse } from "@/connector";

import { useActivateConnection } from "@/connections";
import * as Connector from "@/connector";
import { vertexDetailsQuery } from "@/connector";
import {
  activeConnectionIdAtom,
  allGraphSessionsAtom,
  edgesAtom,
  getAppStore,
  nodesAtom,
  schemaAtom,
} from "@/core";
import {
  createRandomEntities,
  createRandomGraphViewLayout,
  createRandomSavedConnection,
  createRandomSchema,
  createTestableEdge,
  createTestableVertex,
  DbState,
  FakeExplorer,
} from "@/utils/testing";
import { renderHookWithState } from "@/utils/testing/renderHookWithJotai";

import type { GraphSessionStorageModel } from "./storage";

import { graphViewLayoutAlgorithmAtom } from "./graphViewLayoutAlgorithm";
import { activeGraphSessionAtom } from "./storage";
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

  it("leaves the layout unchanged when the restore fetch fails", async () => {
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
      vertices: new Set(),
      edges: new Set(),
      layout: "CONCENTRIC",
    };

    await act(async () => {
      await expect(result.current.mutateAsync(session)).rejects.toThrow(
        "fetch failed",
      );
    });

    expect(store.get(graphViewLayoutAlgorithmAtom)).toBe("DAGRE_LR");
  });
});

describe("useRestoreGraphSession across a connection switch", () => {
  it("keeps connection A's restored entities off connection B", async () => {
    const explorerA = new FakeExplorer();
    const connectionB = createRandomSavedConnection();
    const dbState = new DbState(explorerA).addInactiveConnection(connectionB);

    const vertexA = createTestableVertex();
    const neighborA = createTestableVertex();
    const edgeA = createTestableEdge()
      .withSource(vertexA)
      .withTarget(neighborA);
    explorerA.addTestableEdge(edgeA);

    // Hold connection A's vertex details response until the test releases it
    const response = deferred<VertexDetailsResponse>();
    vi.spyOn(explorerA, "vertexDetails").mockImplementation(
      () => response.promise,
    );

    const { result } = renderHookWithState(
      () => ({
        restore: useRestoreGraphSession(),
        activateConnection: useActivateConnection(),
      }),
      dbState,
    );
    const store = getAppStore();

    // Connection B has its own schema, so a leak into it is observable
    const schemaB = createRandomSchema();
    store.set(schemaAtom, prev => new Map(prev).set(connectionB.id, schemaB));

    const sessionA: GraphSessionStorageModel = {
      vertices: new Set([vertexA.id, neighborA.id]),
      edges: new Set([edgeA.id]),
    };

    act(() => {
      result.current.restore.mutate(sessionA);
    });
    await waitFor(() => expect(explorerA.vertexDetails).toHaveBeenCalled());

    act(() => {
      result.current.activateConnection(connectionB.id);
    });
    expect(store.get(activeConnectionIdAtom)).toBe(connectionB.id);

    act(() => {
      response.resolve({
        vertices: [vertexA.asVertex(), neighborA.asVertex()],
      });
    });
    await waitFor(() => expect(result.current.restore.isPending).toBe(false));

    expect.soft(store.get(nodesAtom)).toStrictEqual(new Map());
    expect.soft(store.get(edgesAtom)).toStrictEqual(new Map());
    expect
      .soft(store.get(allGraphSessionsAtom).get(connectionB.id))
      .toBeUndefined();
    expect
      .soft(store.get(schemaAtom).get(connectionB.id))
      .toStrictEqual(schemaB);
  });

  it("keeps connection A's vertex details out of connection B's query cache", async () => {
    const explorerA = new FakeExplorer();
    const connectionB = createRandomSavedConnection();
    const dbState = new DbState(explorerA).addInactiveConnection(connectionB);

    const vertexA = createTestableVertex();
    const neighborA = createTestableVertex();
    const edgeA = createTestableEdge()
      .withSource(vertexA)
      .withTarget(neighborA);
    explorerA.addTestableEdge(edgeA);

    // Hold connection A's vertex details response until the test releases it
    const response = deferred<VertexDetailsResponse>();
    vi.spyOn(explorerA, "vertexDetails").mockImplementation(
      () => response.promise,
    );

    const { result } = renderHookWithState(
      () => ({
        restore: useRestoreGraphSession(),
        activateConnection: useActivateConnection(),
        client: useQueryClient(),
      }),
      dbState,
    );
    const store = getAppStore();

    // Connection B has its own schema, so a leak into it is observable
    const schemaB = createRandomSchema();
    store.set(schemaAtom, prev => new Map(prev).set(connectionB.id, schemaB));

    const sessionA: GraphSessionStorageModel = {
      vertices: new Set([vertexA.id, neighborA.id]),
      edges: new Set([edgeA.id]),
    };

    act(() => {
      result.current.restore.mutate(sessionA);
    });
    await waitFor(() => expect(explorerA.vertexDetails).toHaveBeenCalled());

    act(() => {
      result.current.activateConnection(connectionB.id);
    });
    expect(store.get(activeConnectionIdAtom)).toBe(connectionB.id);

    act(() => {
      response.resolve({
        vertices: [vertexA.asVertex(), neighborA.asVertex()],
      });
    });
    await waitFor(() => expect(result.current.restore.isPending).toBe(false));

    // Let the query function, orphaned by the switch, finish its writes
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(
      result.current.client.getQueryData(
        vertexDetailsQuery(vertexA.id).queryKey,
      ),
    ).toBeUndefined();
  });
});

/** A promise the test resolves by hand, to hold a database response. */
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>(r => {
    resolve = r;
  });
  return { promise, resolve };
}
