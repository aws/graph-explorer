// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

import { createEdgeType, getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { NetworkError } from "@/utils";
import {
  DbState,
  FakeExplorer,
  flushPendingAtomUpdates,
  TestProvider,
} from "@/utils/testing";

import { SchemaDiscoveryBoundary } from "./SchemaDiscoveryBoundary";

describe("SchemaDiscoveryBoundary after a failed first sync", () => {
  let explorer: FakeExplorer;

  beforeEach(() => {
    explorer = new FakeExplorer();
  });

  function renderBoundary() {
    // A fresh query client stands in for a browser reload: the query cache
    // is gone, while the Jotai store keeps what localForage persisted.
    return render(
      <TestProvider client={createQueryClient()} store={getAppStore()}>
        <SchemaDiscoveryBoundary>
          <div>Children</div>
        </SchemaDiscoveryBoundary>
      </TestProvider>,
    );
  }

  test("still shows the failure after a reload", async () => {
    const state = new DbState(explorer).withNoActiveSchema();
    state.applyTo(getAppStore());
    vi.spyOn(explorer, "fetchSchema").mockRejectedValue(
      new NetworkError("Bad query", 400, undefined),
    );

    // Session one: the first sync fails and the boundary shows the error.
    const first = renderBoundary();
    expect(
      await screen.findByRole("button", { name: "Retry" }),
    ).toBeInTheDocument();
    await flushPendingAtomUpdates();
    first.unmount();

    // Session two: same persisted state, new query cache.
    renderBoundary();
    await flushPendingAtomUpdates();

    expect(screen.queryByText("No Schema Available")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});

describe("SchemaDiscoveryBoundary after a failed refresh", () => {
  test("shows the edge discovery error over the persisted sync failure", async () => {
    const explorer = new FakeExplorer();
    const state = new DbState(explorer);
    // A refresh failed after an earlier sync, and the edge types it changed
    // left no edge connections behind.
    state.activeSchema = {
      vertices: [],
      edges: [{ type: createEdgeType("knows"), attributes: [] }],
      edgeConnections: undefined,
      lastUpdate: new Date(),
      lastSyncFail: true,
    };
    state.applyTo(getAppStore());
    vi.spyOn(explorer, "fetchEdgeConnections").mockRejectedValue(
      new NetworkError("Edge query broke", 400, undefined),
    );

    render(
      <TestProvider client={createQueryClient()} store={getAppStore()}>
        <SchemaDiscoveryBoundary requireEdgeConnections>
          <div>Children</div>
        </SchemaDiscoveryBoundary>
      </TestProvider>,
    );

    expect(await screen.findByText("Bad Request")).toBeInTheDocument();
    expect(
      screen.queryByText("Synchronization Failed"),
    ).not.toBeInTheDocument();
  });
});
