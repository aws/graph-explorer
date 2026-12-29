// @vitest-environment happy-dom

import type { QueryEngine } from "@shared/types";

import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vite-plus/test";

import { createResultScalar } from "@/connector/entities";
import { getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, TestProvider } from "@/utils/testing";

import { ScalarSearchResult } from "./ScalarSearchResult";

function renderScalar(queryEngine: QueryEngine, value: string) {
  const state = new DbState();
  state.activeConnection.connection!.queryEngine = queryEngine;
  state.activeSchema.prefixes = [];
  const store = getAppStore();
  state.applyTo(store);

  render(
    <ScalarSearchResult
      scalar={createResultScalar({ name: "website", value })}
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
});
