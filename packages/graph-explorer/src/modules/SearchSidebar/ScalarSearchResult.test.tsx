// @vitest-environment happy-dom

import type { QueryEngine } from "@shared/types";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";

import { createResultScalar } from "@/connector/entities";
import { getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, TestProvider } from "@/utils/testing";

import { type DisplayScalar, ScalarSearchResult } from "./ScalarSearchResult";

function renderScalar(
  queryEngine: QueryEngine,
  value: string,
  iris: Pick<DisplayScalar, "nameIri" | "valueIri"> = {},
) {
  const state = new DbState();
  state.activeConnection.connection!.queryEngine = queryEngine;
  state.activeSchema.prefixes = [];
  const store = getAppStore();
  state.applyTo(store);

  render(
    <ScalarSearchResult
      scalar={{ ...createResultScalar({ name: "website", value }), ...iris }}
      level={0}
    />,
    {
      wrapper: ({ children }) => (
        <TestProvider client={createQueryClient()} store={store}>
          {children}
        </TestProvider>
      ),
    },
  );
}

describe("ScalarSearchResult", () => {
  test.each<QueryEngine>(["gremlin", "openCypher"])(
    "shows a URL value as written for %s",
    queryEngine => {
      renderScalar(queryEngine, "http://www.google.com/search");

      expect(
        screen.getByText("http://www.google.com/search"),
      ).toBeInTheDocument();
    },
  );

  test("shortens an IRI value for SPARQL", () => {
    renderScalar("sparql", "http://www.google.com/search");

    expect(screen.getByText("beth:search")).toBeInTheDocument();
  });

  test("shows the full IRI of a value SPARQL shortened", async () => {
    const user = userEvent.setup();
    renderScalar("sparql", "http://www.google.com/search");

    await user.hover(screen.getByText("beth:search"));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "http://www.google.com/search",
    );
  });

  test.each([
    { part: "name", hovered: "website", iri: "http://example.org/ont#website" },
    {
      part: "value",
      hovered: "ont:alice",
      iri: "http://example.org/ont#alice",
    },
  ])(
    "shows the IRI of a $part shortened before it became a scalar",
    async ({ hovered, iri }) => {
      const user = userEvent.setup();
      renderScalar("gremlin", "ont:alice", {
        nameIri: "http://example.org/ont#website",
        valueIri: "http://example.org/ont#alice",
      });

      await user.hover(screen.getByText(hovered));

      expect(await screen.findByRole("tooltip")).toHaveTextContent(iri);
    },
  );

  test.each<QueryEngine>(["gremlin", "openCypher"])(
    "shows no tooltip for a value shown as written for %s",
    async queryEngine => {
      const user = userEvent.setup();
      renderScalar(queryEngine, "http://www.google.com/search");

      await user.hover(screen.getByText("website"));
      await user.hover(screen.getByText("http://www.google.com/search"));

      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    },
  );
});
