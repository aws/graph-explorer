// @vitest-environment happy-dom

import { act, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";

import type { VertexDetailsResponse } from "@/connector";

import { getAppStore, nodesAtom } from "@/core";
import useResetState from "@/core/StateProvider/useResetState";
import { useAddToGraph, useClearGraph } from "@/hooks";
import { createRandomVertex, DbState } from "@/utils/testing";
import { renderHookWithState } from "@/utils/testing/renderHookWithJotai";

import type { GraphSessionStorageModel } from "./storage";

import { activeGraphSessionAtom } from "./storage";
import { useAvailablePreviousSession } from "./useAvailablePreviousSession";
import { useRestoreGraphSession } from "./useRestoreGraphSession";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Starts the restore and lets its mutation function begin, as a click does. */
async function startRestore(
  restore: ReturnType<typeof useRestoreGraphSession>,
  session: GraphSessionStorageModel,
) {
  await act(async () => {
    restore.mutate(session);
    await Promise.resolve();
  });
}

function setup() {
  const dbState = new DbState();
  const previous = [createRandomVertex(), createRandomVertex()];
  const fetch = deferred<VertexDetailsResponse>();
  vi.mocked(dbState.explorer.vertexDetails).mockReturnValue(fetch.promise);

  const { result } = renderHookWithState(
    () => ({
      restore: useRestoreGraphSession(),
      addToGraph: useAddToGraph(),
      clearGraph: useClearGraph(),
      resetState: useResetState(),
      previousSession: useAvailablePreviousSession(),
    }),
    dbState,
  );
  const store = getAppStore();

  // The previous session is stored, but the canvas starts empty
  const session: GraphSessionStorageModel = {
    vertices: new Set(previous.map(v => v.id)),
    edges: new Set(),
  };
  act(() => {
    store.set(nodesAtom, new Map());
    store.set(activeGraphSessionAtom, session);
  });

  return { result, store, previous, session, fetch };
}

describe("useRestoreGraphSession while the restore is pending", () => {
  it("keeps the previous session when a node is added and the restore fails", async () => {
    const { result, store, previous, session, fetch } = setup();
    const added = createRandomVertex();

    await startRestore(result.current.restore, session);
    await act(async () => {
      await result.current.addToGraph({ vertices: [added] });
    });
    act(() => {
      fetch.reject(new Error("database unavailable"));
    });
    await waitFor(() => expect(result.current.restore.isError).toBe(true));

    expect(store.get(activeGraphSessionAtom)?.vertices).toStrictEqual(
      new Set([previous[0].id, previous[1].id, added.id]),
    );
  });

  it("does not re-add the session after the graph is cleared", async () => {
    const { result, store, previous, session, fetch } = setup();

    await startRestore(result.current.restore, session);
    act(() => {
      result.current.clearGraph();
    });
    act(() => {
      fetch.resolve({ vertices: previous });
    });
    await waitFor(() => expect(result.current.restore.isPending).toBe(false));

    expect(store.get(nodesAtom)).toStrictEqual(new Map());
    expect(store.get(activeGraphSessionAtom)).toBeNull();
  });

  it("keeps the restored session and the added node when the restore succeeds", async () => {
    const { result, store, previous, session, fetch } = setup();
    const added = createRandomVertex();

    await startRestore(result.current.restore, session);
    await act(async () => {
      await result.current.addToGraph({ vertices: [added] });
    });
    act(() => {
      fetch.resolve({ vertices: previous });
    });
    await waitFor(() => expect(result.current.restore.isSuccess).toBe(true));

    const expected = new Set([previous[0].id, previous[1].id, added.id]);
    expect(new Set(store.get(nodesAtom).keys())).toStrictEqual(expected);
    expect(store.get(activeGraphSessionAtom)?.vertices).toStrictEqual(expected);
  });

  it("offers the session again when the restore fails on an untouched canvas", async () => {
    const { result, session, fetch } = setup();

    await startRestore(result.current.restore, session);
    act(() => {
      fetch.reject(new Error("database unavailable"));
    });
    await waitFor(() => expect(result.current.restore.isError).toBe(true));

    expect(result.current.previousSession?.vertices).toStrictEqual(
      session.vertices,
    );
  });

  it("drops the restore when the state resets, such as on a connection switch", async () => {
    const { result, store, previous, session, fetch } = setup();

    await startRestore(result.current.restore, session);
    act(() => {
      result.current.resetState();
    });
    act(() => {
      fetch.resolve({ vertices: previous });
    });
    await waitFor(() => expect(result.current.restore.isPending).toBe(false));

    expect(store.get(nodesAtom)).toStrictEqual(new Map());
    expect(store.get(activeGraphSessionAtom)?.vertices).toStrictEqual(
      session.vertices,
    );
  });
});

describe("useClearGraph", () => {
  it("dismisses the previous session offer", () => {
    const { result } = setup();
    expect(result.current.previousSession).not.toBeNull();

    act(() => {
      result.current.clearGraph();
    });

    expect(result.current.previousSession).toBeNull();
  });
});
