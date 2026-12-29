// @vitest-environment happy-dom

import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vite-plus/test";

import type { VertexDetailsResponse } from "@/connector";

import { TooltipProvider } from "@/components";
import {
  activeGraphSessionAtom,
  getAppStore,
  graphViewLayoutAlgorithmAtom,
  type GraphSessionStorageModel,
  nodesAtom,
} from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { useAddToGraph, useRemoveFromGraph } from "@/hooks";
import { createRandomVertex, DbState, TestProvider } from "@/utils/testing";

import { GraphViewerEmptyState } from "./GraphViewerEmptyState";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup() {
  const dbState = new DbState();
  const previous = [createRandomVertex(), createRandomVertex()];
  const fetch = deferred<VertexDetailsResponse>();
  vi.mocked(dbState.explorer.vertexDetails).mockReturnValue(fetch.promise);
  const store = getAppStore();
  dbState.applyTo(store);
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({
    ...queryClient.getDefaultOptions(),
    queries: { ...queryClient.getDefaultOptions().queries, retry: false },
  });
  const session: GraphSessionStorageModel = {
    vertices: new Set(previous.map(v => v.id)),
    edges: new Set(),
    layout: "CONCENTRIC",
  };
  store.set(nodesAtom, new Map());
  store.set(activeGraphSessionAtom, session);

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <TestProvider client={queryClient} store={store}>
      <TooltipProvider>{children}</TooltipProvider>
    </TestProvider>
  );
  const hooks = renderHook(
    () => ({ add: useAddToGraph(), remove: useRemoveFromGraph() }),
    { wrapper },
  );
  return { store, previous, session, fetch, wrapper, hooks };
}

const restoreButton = () =>
  screen.queryByRole("button", { name: "Restore Previous Session" });

describe("GraphViewerEmptyState restore", () => {
  it("offers the session again when the restore loads nothing", async () => {
    const { fetch, wrapper } = setup();
    const user = userEvent.setup();
    render(<GraphViewerEmptyState />, { wrapper });

    await user.click(restoreButton()!);
    act(() => fetch.resolve({ vertices: [] }));
    await waitFor(() => expect(restoreButton()).not.toBeDisabled());

    expect(restoreButton()).toBeInTheDocument();
  });

  it("saves the chosen layout after an add during a failed restore", async () => {
    const { store, fetch, wrapper, hooks } = setup();
    const user = userEvent.setup();
    const view = render(<GraphViewerEmptyState />, { wrapper });

    await user.click(restoreButton()!);
    await act(async () => {
      await hooks.result.current.add({ vertices: [createRandomVertex()] });
    });
    view.unmount();
    await act(async () => {
      fetch.reject(new Error("database unavailable"));
      await fetch.promise.catch(() => undefined);
    });
    await act(async () => {});

    act(() => store.set(graphViewLayoutAlgorithmAtom, "DAGRE_LR"));

    expect(store.get(activeGraphSessionAtom)?.layout).toBe("DAGRE_LR");
  });

  it("does not show an enabled Restore button while a restore is pending", async () => {
    const { fetch, wrapper, hooks } = setup();
    const user = userEvent.setup();
    const first = render(<GraphViewerEmptyState />, { wrapper });

    await user.click(restoreButton()!);
    // Adding a node fills the canvas, so the Graph View drops the empty state
    const added = createRandomVertex();
    await act(async () => {
      await hooks.result.current.add({ vertices: [added] });
    });
    first.unmount();
    // Removing it empties the canvas, so the empty state mounts again
    act(() => hooks.result.current.remove({ vertices: [added.id] }));
    render(<GraphViewerEmptyState />, { wrapper });

    const button = restoreButton();
    expect(button === null || button.hasAttribute("disabled")).toBe(true);

    fetch.resolve({ vertices: [] });
  });
});
