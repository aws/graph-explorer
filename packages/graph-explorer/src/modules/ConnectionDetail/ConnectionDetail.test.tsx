// @vitest-environment happy-dom
import type { ConnectionConfig } from "@shared/types";

import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vite-plus/test";

import { TooltipProvider } from "@/components";
import { getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, TestProvider } from "@/utils/testing";

import ConnectionDetail from "./ConnectionDetail";

function renderDetail(connection: ConnectionConfig) {
  const state = new DbState();
  state.activeConnection = { ...state.activeConnection, connection };
  const store = getAppStore();
  state.applyTo(store);

  render(
    <TestProvider client={createQueryClient()} store={store}>
      <TooltipProvider>
        <ConnectionDetail connection={state.activeConnection} />
      </TooltipProvider>
    </TestProvider>,
  );
}

describe("ConnectionDetail", () => {
  test.each([
    { name: "direct", route: { proxyConnection: false } },
    { name: "proxy", route: {} },
  ])("shows no route mark on a $name connection", ({ route }) => {
    renderDetail({ graphDbUrl: "https://my-neptune:8182", ...route });

    // Proves the query below fails on absence rather than an unrendered panel
    expect(screen.getByText("https://my-neptune:8182")).toBeInTheDocument();
    expect(screen.queryByText(/Direct from browser/)).toBeNull();
  });

  // The value is clamped to two lines, so the full URL has to stay reachable
  test("offers the full database URL on hover", () => {
    const graphDbUrl = `https://my-neptune:8182/${"segment/".repeat(20)}`;
    renderDetail({ graphDbUrl });

    expect(
      screen.getByTitle(graphDbUrl.replace(/\/$/, "")),
    ).toBeInTheDocument();
  });

  test("shows that the last sync failed after a reload", () => {
    const state = new DbState();
    // A failed first sync persists only the failure, not the error.
    state.activeSchema = { vertices: [], edges: [], lastSyncFail: true };
    const store = getAppStore();
    state.applyTo(store);

    render(
      <TestProvider client={createQueryClient()} store={store}>
        <TooltipProvider>
          <ConnectionDetail connection={state.activeConnection} />
        </TooltipProvider>
      </TestProvider>,
    );

    expect(screen.queryByText("No Schema Available")).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Retry" }).length,
    ).toBeGreaterThan(0);
  });
});
