// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";

import { TooltipProvider } from "@/components";
import { getAppStore, schemaAtom } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, TestProvider } from "@/utils/testing";

import UserPrefixes from "./UserPrefixes";

function renderUserPrefixes() {
  const store = getAppStore();
  const state = new DbState();
  state.applyTo(store);
  render(
    <TestProvider client={createQueryClient()} store={store}>
      <TooltipProvider>
        <UserPrefixes />
      </TooltipProvider>
    </TestProvider>,
  );
  return { store, state };
}

describe("UserPrefixes create dialog", () => {
  test("reopens with an empty draft and no errors after Cancel", async () => {
    const user = userEvent.setup();
    renderUserPrefixes();

    await user.click(
      screen.getByRole("button", { name: "Create a new namespace" }),
    );
    await user.type(screen.getByRole("textbox", { name: "Namespace" }), "ex");
    await user.click(screen.getByRole("button", { name: "Create Namespace" }));
    expect(screen.getByText("URI is required")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Create a new namespace" }),
    );
    expect(screen.getByRole("textbox", { name: "Namespace" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "URI" })).toHaveValue("");
    expect(screen.queryByText("Namespace is required")).not.toBeInTheDocument();
    expect(screen.queryByText("URI is required")).not.toBeInTheDocument();
  });

  test("reopens with an empty draft after Escape", async () => {
    const user = userEvent.setup();
    renderUserPrefixes();

    await user.click(
      screen.getByRole("button", { name: "Create a new namespace" }),
    );
    await user.click(screen.getByRole("button", { name: "Create Namespace" }));
    expect(screen.getByText("Namespace is required")).toBeInTheDocument();
    expect(screen.getByText("URI is required")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "URI" }), "http://x/");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Create a new namespace" }),
    );
    expect(screen.getByRole("textbox", { name: "URI" })).toHaveValue("");
    expect(screen.queryByText("Namespace is required")).not.toBeInTheDocument();
  });

  test("creates the namespace and closes on a valid submit", async () => {
    const user = userEvent.setup();
    const { store, state } = renderUserPrefixes();
    const existingPrefixes = state.activeSchema.prefixes ?? [];

    await user.click(
      screen.getByRole("button", { name: "Create a new namespace" }),
    );
    await user.type(screen.getByRole("textbox", { name: "Namespace" }), "ex");
    await user.type(
      screen.getByRole("textbox", { name: "URI" }),
      "http://example.com/",
    );
    await user.click(screen.getByRole("button", { name: "Create Namespace" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      store.get(schemaAtom).get(state.activeConnection.id)?.prefixes,
    ).toStrictEqual([
      ...existingPrefixes,
      { prefix: "ex", uri: "http://example.com/" },
    ]);
  });

  test("keeps Create Namespace active after a failed submit", async () => {
    const user = userEvent.setup();
    renderUserPrefixes();

    await user.click(
      screen.getByRole("button", { name: "Create a new namespace" }),
    );
    await user.click(screen.getByRole("button", { name: "Create Namespace" }));
    expect(screen.getByText("URI is required")).toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: "Create Namespace" }),
    ).not.toHaveAttribute("aria-disabled", "true");
  });

  test("does not create the namespace when Enter is pressed in a field", async () => {
    const user = userEvent.setup();
    const { store, state } = renderUserPrefixes();
    const existingPrefixes = state.activeSchema.prefixes;

    await user.click(
      screen.getByRole("button", { name: "Create a new namespace" }),
    );
    await user.type(screen.getByRole("textbox", { name: "Namespace" }), "ex");
    await user.type(
      screen.getByRole("textbox", { name: "URI" }),
      "http://example.com/{Enter}",
    );

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      store.get(schemaAtom).get(state.activeConnection.id)?.prefixes,
    ).toStrictEqual(existingPrefixes);
  });
});
