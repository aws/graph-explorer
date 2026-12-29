// @vitest-environment happy-dom
import { act, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  createEdgeType,
  createVertexType,
  type EdgeConnection,
  schemaAtom,
} from "@/core";
import { getAppStore } from "@/core/StateProvider/appStore";
import { NetworkError } from "@/utils";
import {
  DbState,
  FakeExplorer,
  flushPendingAtomUpdates,
  renderHookWithState,
} from "@/utils/testing";

import { useCancelSchemaSync, useSchemaSync } from "./useSchemaSync";

const person = createVertexType("Person");
const company = createVertexType("Company");
const knows = createEdgeType("knows");
const worksAt = createEdgeType("worksAt");

const knowsConnection: EdgeConnection = {
  sourceVertexType: person,
  edgeType: knows,
  targetVertexType: person,
};
const worksAtConnection: EdgeConnection = {
  sourceVertexType: person,
  edgeType: worksAt,
  targetVertexType: company,
};

function persistedSchema(state: DbState) {
  return getAppStore().get(schemaAtom).get(state.activeConnection.id);
}

describe("edge connection state across schema refresh", () => {
  let explorer: FakeExplorer;

  beforeEach(() => {
    explorer = new FakeExplorer();
  });

  it("refreshes edge connections for the edge types the refreshed schema returned", async () => {
    // Persisted from an earlier sync: only `knows` existed.
    const state = new DbState(explorer);
    state.activeSchema = {
      vertices: [{ type: person, attributes: [] }],
      edges: [{ type: knows, attributes: [] }],
      edgeConnections: [knowsConnection],
      lastUpdate: new Date(),
      lastSyncFail: false,
    };

    // The database now has `worksAt` instead of `knows`.
    vi.spyOn(explorer, "fetchSchema").mockResolvedValue({
      vertices: [
        { type: person, attributes: [] },
        { type: company, attributes: [] },
      ],
      edges: [{ type: worksAt, attributes: [] }],
    });
    let settledEdgeRequests = 0;
    const fetchEdgeConnections = vi
      .spyOn(explorer, "fetchEdgeConnections")
      .mockImplementation(async ({ edgeTypes }) => {
        try {
          if (edgeTypes.includes(knows)) {
            // The request for the old edge types answers last.
            await new Promise(resolve => setTimeout(resolve, 50));
            return { edgeConnections: [knowsConnection] };
          }
          return { edgeConnections: [worksAtConnection] };
        } finally {
          settledEdgeRequests++;
        }
      });

    const { result } = renderHookWithState(() => useSchemaSync(), state);
    await flushPendingAtomUpdates();

    await act(async () => {
      await result.current.refreshSchema();
    });
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    // Let every edge request the refresh started finish writing.
    await waitFor(() =>
      expect(settledEdgeRequests).toBe(fetchEdgeConnections.mock.calls.length),
    );
    await flushPendingAtomUpdates();

    expect(persistedSchema(state)?.edgeConnections).toStrictEqual([
      worksAtConnection,
    ]);
    expect(fetchEdgeConnections).not.toHaveBeenCalledWith(
      { edgeTypes: [knows] },
      expect.anything(),
    );
  });

  it("keeps the stored edge connections in step with the query after Cancel Sync during edge discovery", async () => {
    const state = new DbState(explorer);
    state.activeSchema = {
      vertices: [{ type: person, attributes: [] }],
      edges: [{ type: knows, attributes: [] }],
      edgeConnections: [knowsConnection],
      lastUpdate: new Date(),
      lastSyncFail: false,
    };

    // Same edge types as before, so the edge query key does not change.
    vi.spyOn(explorer, "fetchSchema").mockResolvedValue({
      vertices: [{ type: person, attributes: [] }],
      edges: [{ type: knows, attributes: [] }],
    });
    const fetchEdgeConnections = vi
      .spyOn(explorer, "fetchEdgeConnections")
      // Never answers, so the sync is still in its edge phase when cancelled.
      .mockImplementation(() => new Promise(() => {}));

    const { result } = renderHookWithState(
      () => ({ sync: useSchemaSync(), cancel: useCancelSchemaSync() }),
      state,
    );
    await flushPendingAtomUpdates();

    let refresh: Promise<void> | undefined;
    act(() => {
      refresh = result.current.sync.refreshSchema();
    });
    await waitFor(() => expect(fetchEdgeConnections).toHaveBeenCalled());

    await act(async () => {
      await result.current.cancel();
      await refresh;
    });
    await waitFor(() => expect(result.current.sync.isFetching).toBe(false));
    await flushPendingAtomUpdates();

    // The query cache and the stored schema must agree on the edge connections.
    expect(persistedSchema(state)?.edgeConnections).toStrictEqual(
      result.current.sync.edgeDiscoveryQuery.data,
    );
  });

  it("keeps the stored edge connections in step with the query after Cancel Sync when the edge types return to an earlier set", async () => {
    const state = new DbState(explorer);
    state.activeSchema = {
      vertices: [{ type: person, attributes: [] }],
      edges: [{ type: knows, attributes: [] }],
      edgeConnections: [knowsConnection],
      lastUpdate: new Date(),
      lastSyncFail: false,
    };

    const fetchSchema = vi.spyOn(explorer, "fetchSchema");
    const fetchEdgeConnections = vi.spyOn(explorer, "fetchEdgeConnections");

    const { result } = renderHookWithState(
      () => ({ sync: useSchemaSync(), cancel: useCancelSchemaSync() }),
      state,
    );
    await flushPendingAtomUpdates();

    // The edge types change to `worksAt`; the `knows` query stays cached.
    fetchSchema.mockResolvedValue({
      vertices: [
        { type: person, attributes: [] },
        { type: company, attributes: [] },
      ],
      edges: [{ type: worksAt, attributes: [] }],
    });
    fetchEdgeConnections.mockResolvedValue({
      edgeConnections: [worksAtConnection],
    });
    await act(async () => {
      await result.current.sync.refreshSchema();
    });
    await waitFor(() => expect(result.current.sync.isFetching).toBe(false));
    await flushPendingAtomUpdates();

    // They change back to `knows`, and the user cancels during edge discovery.
    fetchSchema.mockResolvedValue({
      vertices: [{ type: person, attributes: [] }],
      edges: [{ type: knows, attributes: [] }],
    });
    fetchEdgeConnections.mockClear();
    // Never answers, so the sync is still in its edge phase when cancelled.
    fetchEdgeConnections.mockImplementation(() => new Promise(() => {}));

    let refresh: Promise<void> | undefined;
    act(() => {
      refresh = result.current.sync.refreshSchema();
    });
    await waitFor(() => expect(fetchEdgeConnections).toHaveBeenCalled());

    await act(async () => {
      await result.current.cancel();
      await refresh;
    });
    await waitFor(() => expect(result.current.sync.isFetching).toBe(false));
    await flushPendingAtomUpdates();

    expect(persistedSchema(state)?.edgeConnections).toStrictEqual(
      result.current.sync.edgeDiscoveryQuery.data,
    );
  });

  it("keeps the stored edge connections in step with the query after Cancel Sync when exploring had added an edge type", async () => {
    const explored = createEdgeType("explored");
    const state = new DbState(explorer);
    // Exploring merged `explored` into the stored schema; the synced schema
    // the edge query is keyed on has only `knows`.
    state.activeSchema = {
      vertices: [{ type: person, attributes: [] }],
      edges: [{ type: knows, attributes: [] }],
      edgeConnections: [knowsConnection],
      lastUpdate: new Date(),
      lastSyncFail: false,
    };

    vi.spyOn(explorer, "fetchSchema").mockResolvedValue({
      vertices: [{ type: person, attributes: [] }],
      edges: [{ type: knows, attributes: [] }],
    });
    const fetchEdgeConnections = vi
      .spyOn(explorer, "fetchEdgeConnections")
      // Never answers, so the sync is still in its edge phase when cancelled.
      .mockImplementation(() => new Promise(() => {}));

    const { result } = renderHookWithState(
      () => ({ sync: useSchemaSync(), cancel: useCancelSchemaSync() }),
      state,
    );
    await flushPendingAtomUpdates();
    act(() => {
      getAppStore().set(schemaAtom, prev => {
        const id = state.activeConnection.id;
        const updated = new Map(prev);
        const existing = prev.get(id)!;
        updated.set(id, {
          ...existing,
          edges: [...existing.edges, { type: explored, attributes: [] }],
        });
        return updated;
      });
    });

    let refresh: Promise<void> | undefined;
    act(() => {
      refresh = result.current.sync.refreshSchema();
    });
    await waitFor(() => expect(fetchEdgeConnections).toHaveBeenCalled());

    await act(async () => {
      await result.current.cancel();
      await refresh;
    });
    await waitFor(() => expect(result.current.sync.isFetching).toBe(false));
    await flushPendingAtomUpdates();

    expect(persistedSchema(state)?.edgeConnections).toStrictEqual(
      result.current.sync.edgeDiscoveryQuery.data,
    );
  });

  it("refreshes edge connections for the stored edge types when the schema refresh fails", async () => {
    const state = new DbState(explorer);
    state.activeSchema = {
      vertices: [{ type: person, attributes: [] }],
      edges: [{ type: knows, attributes: [] }],
      edgeConnections: undefined,
      // The last edge discovery failed, so nothing fetches edges on mount.
      lastEdgeConnectionSyncFail: true,
      lastUpdate: new Date(),
      lastSyncFail: false,
    };
    vi.spyOn(explorer, "fetchSchema").mockRejectedValue(
      new NetworkError("Schema summary failed", 500, undefined),
    );
    vi.spyOn(explorer, "fetchEdgeConnections").mockResolvedValue({
      edgeConnections: [knowsConnection],
    });

    const { result } = renderHookWithState(() => useSchemaSync(), state);
    await flushPendingAtomUpdates();

    await act(async () => {
      await result.current.refreshSchema();
    });
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    await flushPendingAtomUpdates();

    const stored = persistedSchema(state);
    expect(stored?.lastSyncFail).toBe(true);
    expect(stored?.edgeConnections).toStrictEqual([knowsConnection]);
    expect(stored?.lastEdgeConnectionSyncFail).toBe(false);
  });
});
