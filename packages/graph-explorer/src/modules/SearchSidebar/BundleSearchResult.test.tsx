// @vitest-environment happy-dom

import type { QueryEngine } from "@shared/types";

import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vite-plus/test";

import {
  createPatchedResultBundle,
  createResultScalar,
} from "@/connector/entities";
import { getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, TestProvider } from "@/utils/testing";

import { BundleSearchResult } from "./BundleSearchResult";

function renderBundle(queryEngine: QueryEngine) {
  const state = new DbState();
  state.activeConnection.connection!.queryEngine = queryEngine;
  state.activeSchema.prefixes = [];
  const store = getAppStore();
  state.applyTo(store);

  const bundle = createPatchedResultBundle({
    values: [
      createResultScalar({
        name: "website",
        value: "http://www.google.com/search",
      }),
      createResultScalar({ value: "http://www.google.com/maps" }),
    ],
  });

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

  test("shortens IRI values for SPARQL", () => {
    renderBundle("sparql");

    expect(
      screen.getByText("website: beth:search • beth:maps"),
    ).toBeInTheDocument();
  });
});
