// @vitest-environment happy-dom

import type { QueryEngine } from "@shared/types";

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";

import type { IriNamespace, RdfPrefix } from "@/utils/rdf";

import {
  createVertex,
  getAppStore,
  useDisplayVertexFromVertex,
  type Vertex,
} from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, TestProvider } from "@/utils/testing";

import NodeDetail from "./NodeDetail";

function NodeDetailOf({ vertex }: { vertex: Vertex }) {
  return <NodeDetail node={useDisplayVertexFromVertex(vertex)} />;
}

function renderNodeDetail(vertex: Vertex, queryEngine: QueryEngine) {
  const state = new DbState();
  state.activeConnection.connection!.queryEngine = queryEngine;
  state.activeSchema.prefixes = [
    {
      prefix: "ont" as RdfPrefix,
      uri: "http://example.org/ont#" as IriNamespace,
    },
  ];
  const store = getAppStore();
  state.applyTo(store);
  render(
    <TestProvider client={createQueryClient()} store={store}>
      <NodeDetailOf vertex={vertex} />
    </TestProvider>,
  );
}

/** The details row whose label is the given text. */
function detailRow(label: string) {
  return screen.getByText(label).closest("li")!;
}

describe("NodeDetail", () => {
  test.each([
    {
      row: "Resource Id",
      shown: "ont:alice",
      iri: "http://example.org/ont#alice",
    },
    { row: "Class", shown: "ont:Person", iri: "http://example.org/ont#Person" },
    { row: "ont:name", shown: "ont:name", iri: "http://example.org/ont#name" },
  ])(
    "shows the full IRI behind $shown in the $row row",
    async ({ row, shown, iri }) => {
      const user = userEvent.setup();
      renderNodeDetail(
        createVertex({
          id: "http://example.org/ont#alice",
          types: ["http://example.org/ont#Person"],
          attributes: { "http://example.org/ont#name": "Alice" },
        }),
        "sparql",
      );

      await user.hover(within(detailRow(row)).getByText(shown));

      expect(await screen.findByRole("tooltip")).toHaveTextContent(iri);
    },
  );

  test.each<QueryEngine>(["gremlin", "openCypher"])(
    "shows no tooltip for a label written as ont:Person for %s",
    async queryEngine => {
      const user = userEvent.setup();
      renderNodeDetail(
        createVertex({
          id: "1",
          types: ["ont:Person"],
          attributes: { "ont:name": "Alice" },
        }),
        queryEngine,
      );

      await user.hover(within(detailRow("Node Label")).getByText("ont:Person"));
      await user.hover(screen.getByText("ont:name"));

      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    },
  );
});
