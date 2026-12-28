// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";

import { TooltipProvider } from "@/components";
import { getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, TestProvider } from "@/utils/testing";

import UserPrefixes from "./UserPrefixes";

function renderUserPrefixes() {
  const store = getAppStore();
  new DbState().applyTo(store);
  render(
    <TestProvider client={createQueryClient()} store={store}>
      <TooltipProvider>
        <UserPrefixes />
      </TooltipProvider>
    </TestProvider>,
  );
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
});
