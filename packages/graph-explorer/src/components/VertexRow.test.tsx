// @vitest-environment happy-dom

import type { QueryEngine } from "@shared/types";

import { render, screen } from "@testing-library/react";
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

import { VertexRow } from "./VertexRow";

function VertexRowOf({ vertex }: { vertex: Vertex }) {
  return <VertexRow vertex={useDisplayVertexFromVertex(vertex)} />;
}

function renderRow(vertex: Vertex, queryEngine: QueryEngine) {
  const state = new DbState();
  state.activeConnection.connection!.queryEngine = queryEngine;
  state.activeSchema.prefixes = [
    {
      prefix: "ont" as RdfPrefix,
      uri: "http://example.org/ont#" as IriNamespace,
    },
  ];
  // The default style names the row by its ID and describes it by its types
  state.vertexStyles = new Map();
  const store = getAppStore();
  state.applyTo(store);
  render(
    <TestProvider client={createQueryClient()} store={store}>
      <VertexRowOf vertex={vertex} />
    </TestProvider>,
  );
}

const alice = createVertex({
  id: "http://example.org/ont#alice",
  types: ["http://example.org/ont#Person"],
});

describe("VertexRow", () => {
  test("keeps the title text when it splits the types from the name", () => {
    renderRow(alice, "sparql");

    const title = screen.getByText("ont:alice").parentElement;
    expect(title?.textContent).toBe("ont:Person\u00A0\u203A ont:alice");
  });

  test.each([
    { shown: "ont:alice", iri: "http://example.org/ont#alice" },
    { shown: "ont:Person", iri: "http://example.org/ont#Person" },
  ])("shows the full IRI when $shown is hovered", async ({ shown, iri }) => {
    const user = userEvent.setup();
    renderRow(alice, "sparql");

    // The title and the subtitle both show the types; hover the title's
    await user.hover(screen.getAllByText(shown)[0]);

    expect(await screen.findByRole("tooltip")).toHaveTextContent(iri);
  });

  test.each<QueryEngine>(["gremlin", "openCypher"])(
    "shows no tooltip for names written as prefixed names for %s",
    async queryEngine => {
      const user = userEvent.setup();
      renderRow(
        createVertex({ id: "ont:alice", types: ["ont:Person"] }),
        queryEngine,
      );

      for (const name of [
        ...screen.getAllByText("ont:alice"),
        ...screen.getAllByText("ont:Person"),
      ]) {
        await user.hover(name);
      }

      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    },
  );
});
