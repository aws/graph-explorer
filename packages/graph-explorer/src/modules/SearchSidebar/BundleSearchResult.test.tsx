// @vitest-environment happy-dom

import type { QueryEngine } from "@shared/types";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";

import {
  createPatchedResultBundle,
  createResultScalar,
  type PatchedResultBundle,
} from "@/connector/entities";
import { getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, TestProvider } from "@/utils/testing";

import { BundleSearchResult } from "./BundleSearchResult";

const urlValuesBundle = createPatchedResultBundle({
  values: [
    createResultScalar({
      name: "website",
      value: "http://www.google.com/search",
    }),
    createResultScalar({ value: "http://www.google.com/maps" }),
  ],
});

function renderBundle(
  queryEngine: QueryEngine,
  bundle: PatchedResultBundle = urlValuesBundle,
) {
  const state = new DbState();
  state.activeConnection.connection!.queryEngine = queryEngine;
  state.activeSchema.prefixes = [];
  const store = getAppStore();
  state.applyTo(store);

  render(<BundleSearchResult bundle={bundle} />, {
    wrapper: ({ children }) => (
      <TestProvider client={createQueryClient()} store={store}>
        {children}
      </TestProvider>
    ),
  });
}

// The default text matcher collapses the non-breaking space before each
// bullet to a plain space.
describe("BundleSearchResult", () => {
  test.each<QueryEngine>(["gremlin", "openCypher"])(
    "shows URL values as written for %s",
    queryEngine => {
      renderBundle(queryEngine);

      expect(
        screen.getByText(
          "website: http://www.google.com/search • http://www.google.com/maps",
        ),
      ).toBeInTheDocument();
    },
  );

  test.each<QueryEngine>(["gremlin", "openCypher", "sparql"])(
    "shortens IRI names for %s",
    queryEngine => {
      renderBundle(
        queryEngine,
        createPatchedResultBundle({
          name: "http://www.w3.org/2000/01/rdf-schema#seeAlso",
          values: [
            createResultScalar({
              name: "http://www.w3.org/2000/01/rdf-schema#label",
              value: "Graph Explorer",
            }),
          ],
        }),
      );

      expect(screen.getByText("rdfs:seeAlso")).toBeInTheDocument();
      expect(
        screen.getByText("rdfs:label: Graph Explorer"),
      ).toBeInTheDocument();
    },
  );

  test("shortens IRI values for SPARQL", () => {
    renderBundle("sparql");

    expect(
      screen.getByText("website: beth:search • beth:maps"),
    ).toBeInTheDocument();
  });

  test("shows the full bundle name in a tooltip when it was shortened", async () => {
    const user = userEvent.setup();
    renderBundle(
      "gremlin",
      createPatchedResultBundle({
        name: "http://www.w3.org/2000/01/rdf-schema#seeAlso",
        values: [createResultScalar({ value: "Graph Explorer" })],
      }),
    );

    await user.hover(screen.getByText("rdfs:seeAlso"));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "http://www.w3.org/2000/01/rdf-schema#seeAlso",
    );
  });

  test("shows the values as written in a tooltip when SPARQL shortened them", async () => {
    const user = userEvent.setup();
    renderBundle("sparql");

    await user.hover(screen.getByText("website: beth:search • beth:maps"));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "website: http://www.google.com/search • http://www.google.com/maps",
    );
  });

  test.each<QueryEngine>(["gremlin", "openCypher"])(
    "shows no tooltip for values shown as written for %s",
    async queryEngine => {
      const user = userEvent.setup();
      renderBundle(queryEngine);

      await user.hover(
        screen.getByText(
          "website: http://www.google.com/search • http://www.google.com/maps",
        ),
      );

      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    },
  );
});
