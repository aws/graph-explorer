// @vitest-environment happy-dom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";

import { TooltipProvider } from "@/components";
import { getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import {
  edgesOutOfFocusIdsAtom,
  edgesTableFiltersAtom,
} from "@/core/StateProvider/edges";
import {
  nodesOutOfFocusIdsAtom,
  nodesTableFiltersAtom,
} from "@/core/StateProvider/nodes";
import {
  createTestableEdge,
  createTestableVertex,
  DbState,
  TestProvider,
} from "@/utils/testing";

import EntitiesTabular from "./EntitiesTabular";

function renderEntitiesTable(state: DbState) {
  state.activeConnection.connection!.queryEngine = "gremlin";
  const store = getAppStore();
  state.applyTo(store);
  const view = render(
    <TestProvider client={createQueryClient()} store={store}>
      <TooltipProvider>
        <EntitiesTabular />
      </TooltipProvider>
    </TestProvider>,
  );
  return { store, ...view };
}

function columnFilter(columnName: string) {
  return within(
    screen.getByRole("columnheader", { name: new RegExp(`^${columnName}`) }),
  ).getByRole("textbox");
}

describe("EntitiesTabular", () => {
  test("resetting the vertex table filters brings every vertex back into focus", async () => {
    const user = userEvent.setup();
    const kept = createTestableVertex().with({ types: ["Kept"] });
    const left = createTestableVertex().with({ types: ["Left"] });
    const state = new DbState();
    state.addTestableVertexToGraph(kept);
    state.addTestableVertexToGraph(left);
    const { store } = renderEntitiesTable(state);

    await user.click(columnFilter("Node Label"));
    await user.paste("Kept");
    expect(store.get(nodesOutOfFocusIdsAtom)).toStrictEqual(
      new Set([left.asVertex().id]),
    );

    await user.click(
      screen.getByRole("button", { name: "Reset sorting and filters" }),
    );

    expect(columnFilter("Node Label")).toHaveValue("");
    expect(store.get(nodesOutOfFocusIdsAtom)).toStrictEqual(new Set());
    expect(store.get(nodesTableFiltersAtom)).toStrictEqual([]);
  });

  test("resetting the edge table filters brings every edge back into focus", async () => {
    const user = userEvent.setup();
    const kept = createTestableEdge().with({ type: "kept" });
    const left = createTestableEdge().with({ type: "left" });
    const state = new DbState();
    state.addTestableEdgeToGraph(kept);
    state.addTestableEdgeToGraph(left);
    const { store } = renderEntitiesTable(state);

    // The table picker is the first combobox in the panel header.
    await user.click(screen.getAllByRole("combobox")[0]);
    await user.click(screen.getByRole("option", { name: "All Edges" }));

    await user.click(columnFilter("Edge Label"));
    await user.paste("kept");
    expect(store.get(edgesOutOfFocusIdsAtom)).toStrictEqual(
      new Set([left.asEdge().id]),
    );

    await user.click(
      screen.getByRole("button", { name: "Reset sorting and filters" }),
    );

    expect(columnFilter("Edge Label")).toHaveValue("");
    expect(store.get(edgesOutOfFocusIdsAtom)).toStrictEqual(new Set());
    expect(store.get(edgesTableFiltersAtom)).toStrictEqual([]);
  });

  test("reopening the Table View after a reset shows no filter", async () => {
    const user = userEvent.setup();
    const state = new DbState();
    state.addTestableVertexToGraph(
      createTestableVertex().with({ types: ["Kept"] }),
    );
    state.addTestableVertexToGraph(
      createTestableVertex().with({ types: ["Left"] }),
    );
    const { store, unmount } = renderEntitiesTable(state);

    await user.click(columnFilter("Node Label"));
    await user.paste("Kept");
    await user.click(
      screen.getByRole("button", { name: "Reset sorting and filters" }),
    );
    unmount();

    render(
      <TestProvider client={createQueryClient()} store={store}>
        <TooltipProvider>
          <EntitiesTabular />
        </TooltipProvider>
      </TestProvider>,
    );

    expect(columnFilter("Node Label")).toHaveValue("");
    expect(screen.getAllByText("Left").length).toBeGreaterThan(0);
  });
});
