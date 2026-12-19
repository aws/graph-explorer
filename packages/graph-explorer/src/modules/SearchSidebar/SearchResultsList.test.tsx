// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";

import { TooltipProvider } from "@/components";
import { createResultScalar } from "@/connector/entities";
import { getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, TestProvider } from "@/utils/testing";

import { SearchResultsList } from "./SearchResultsList";

// One more than the page size, so the list has two pages.
const RESULTS = Array.from({ length: 101 }, (_, index) =>
  createResultScalar({ value: index }),
);

function renderSearchResultsList() {
  const store = getAppStore();
  new DbState().applyTo(store);

  render(<SearchResultsList results={RESULTS} />, {
    wrapper: ({ children }) => (
      <TestProvider client={createQueryClient()} store={store}>
        <TooltipProvider>{children}</TooltipProvider>
      </TestProvider>
    ),
  });
}

describe("SearchResultsList", () => {
  test("moves between pages with the next and previous page buttons", async () => {
    const user = userEvent.setup();
    renderSearchResultsList();

    expect(
      screen.getByRole("button", { name: "Previous page" }),
    ).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Next page" }));

    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Previous page" }));

    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
  });
});
