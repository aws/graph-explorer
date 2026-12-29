// @vitest-environment happy-dom
import type { QueryEngine } from "@shared/types";

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";

import type { IriNamespace, RdfPrefix } from "@/utils/rdf";

import { TooltipProvider } from "@/components";
import { createVertex, getAppStore } from "@/core";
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

describe("NodesTabular shortened IRIs", () => {
  function renderTableWith(queryEngine: QueryEngine, type: string) {
    const state = new DbState();
    state.activeConnection.connection!.queryEngine = queryEngine;
    state.activeSchema.prefixes = [
      {
        prefix: "ont" as RdfPrefix,
        uri: "http://example.org/ont#" as IriNamespace,
      },
    ];
    state.addVertexToGraph(createVertex({ id: "1", types: [type] }));
    const store = getAppStore();
    state.applyTo(store);
    render(
      <TestProvider client={createQueryClient()} store={store}>
        <NodesTabular />
      </TestProvider>,
    );
  }

  test.each<QueryEngine>(["gremlin", "openCypher", "sparql"])(
    "shows the full IRI of a shortened type cell for %s",
    async queryEngine => {
      const user = userEvent.setup();
      renderTableWith(queryEngine, "http://example.org/ont#Person");

      // The type and the default description column both show the type
      await user.hover(screen.getAllByText("ont:Person")[0]);

      expect(await screen.findByRole("tooltip")).toHaveTextContent(
        "http://example.org/ont#Person",
      );
    },
  );

  test.each<QueryEngine>(["gremlin", "openCypher"])(
    "shows no tooltip for a type cell written as ont:Person for %s",
    async queryEngine => {
      const user = userEvent.setup();
      renderTableWith(queryEngine, "ont:Person");

      for (const cell of screen.getAllByText("ont:Person")) {
        await user.hover(cell);
      }

      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    },
  );
});
