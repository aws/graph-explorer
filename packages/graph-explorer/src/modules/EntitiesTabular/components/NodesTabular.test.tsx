// @vitest-environment happy-dom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";

import { TooltipProvider } from "@/components";
import { getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { createTestableVertex, DbState, TestProvider } from "@/utils/testing";

import NodesTabular from "./NodesTabular";

const nodeTypes = ["Order(Draft)", "Tag[Legacy]", "v1.2", "Note*", "Plain"];

function renderNodesTable() {
  const state = new DbState();
  state.activeConnection.connection!.queryEngine = "gremlin";
  for (const type of nodeTypes) {
    state.addTestableVertexToGraph(
      createTestableVertex().with({ types: [type] }),
    );
  }
  const store = getAppStore();
  state.applyTo(store);
  render(
    <TestProvider client={createQueryClient()} store={store}>
      <TooltipProvider>
        <NodesTabular />
      </TooltipProvider>
    </TestProvider>,
  );
}

function nodeTypeFilter() {
  return within(
    screen.getByRole("columnheader", { name: "Node Label" }),
  ).getByRole("textbox");
}

function visibleNodeTypes() {
  return nodeTypes.filter(type => screen.queryAllByText(type).length > 0);
}

describe("NodesTabular", () => {
  test.each([
    { typed: "(", expected: ["Order(Draft)"] },
    { typed: "[", expected: ["Tag[Legacy]"] },
    { typed: ".", expected: ["v1.2"] },
    { typed: "*", expected: ["Note*"] },
    { typed: "plain", expected: ["Plain"] },
  ])(
    "filters node types by the literal text $typed",
    async ({ typed, expected }) => {
      const user = userEvent.setup();
      renderNodesTable();
      expect(visibleNodeTypes()).toStrictEqual(nodeTypes);

      await user.click(nodeTypeFilter());
      await user.paste(typed);

      expect(visibleNodeTypes()).toStrictEqual(expected);
    },
  );
});
