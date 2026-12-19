// @vitest-environment happy-dom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router";
import { describe, expect, test } from "vite-plus/test";

import { TooltipProvider } from "@/components";
import { getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, TestProvider } from "@/utils/testing";

import SettingsDialog from "./SettingsDialog";
import SettingsRedirect from "./SettingsRedirect";

function LocationDisplay() {
  const location = useLocation();
  return (
    <div data-testid="location">{location.pathname + location.search}</div>
  );
}

function renderAt(entry: string) {
  const store = getAppStore();
  new DbState().applyTo(store);
  render(
    <TestProvider
      client={createQueryClient()}
      store={store}
      initialEntries={[entry]}
    >
      <TooltipProvider>
        <Routes>
          <Route path="/settings/:page?" element={<SettingsRedirect />} />
          <Route path="*" element={null} />
        </Routes>
        <SettingsDialog />
        <LocationDisplay />
      </TooltipProvider>
    </TestProvider>,
  );
}

function location() {
  return screen.getByTestId("location").textContent;
}

function navButton(name: string) {
  return within(screen.getByRole("dialog")).getByRole("button", { name });
}

describe("SettingsDialog", () => {
  test("is closed without the settings param", () => {
    renderAt("/graph-explorer");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("opens at the page the settings param names", () => {
    renderAt("/graph-explorer?settings=styles");

    expect(screen.getByRole("dialog", { name: "Styles" })).toBeInTheDocument();
    expect(navButton("Styles")).toHaveAttribute("aria-current", "page");
    expect(navButton("General")).not.toHaveAttribute("aria-current");
    expect(navButton("About")).not.toHaveAttribute("aria-current");
  });

  test("shows General when the settings param names no page", () => {
    renderAt("/graph-explorer?settings=bogus");

    expect(screen.getByRole("dialog", { name: "General" })).toBeInTheDocument();
    expect(navButton("General")).toHaveAttribute("aria-current", "page");
  });

  test("switches the page when another sidebar item is clicked", async () => {
    const user = userEvent.setup();
    renderAt("/data-explorer/airport?page=2&settings=general");

    await user.click(navButton("About"));

    expect(screen.getByRole("dialog", { name: "About" })).toBeInTheDocument();
    expect(navButton("About")).toHaveAttribute("aria-current", "page");
    expect(location()).toBe("/data-explorer/airport?page=2&settings=about");
  });

  test("the close button removes only the settings param", async () => {
    const user = userEvent.setup();
    renderAt("/data-explorer/airport?page=2&settings=styles");

    await user.click(navButton("Close"));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(location()).toBe("/data-explorer/airport?page=2");
  });

  test("Escape removes only the settings param", async () => {
    const user = userEvent.setup();
    renderAt("/data-explorer/airport?page=2&settings=styles");

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(location()).toBe("/data-explorer/airport?page=2");
  });

  test("collapsing the sidebar keeps each item's accessible name", async () => {
    const user = userEvent.setup();
    renderAt("/graph-explorer?settings=general");

    await user.click(navButton("Collapse sidebar"));

    const dialog = screen.getByRole("dialog");
    const sidebar = dialog.querySelector("[data-slot=sidebar]");
    expect(sidebar).toHaveAttribute("data-state", "collapsed");
    expect(sidebar).toHaveAttribute("data-collapsible", "icon");
    expect(navButton("General")).toHaveAttribute("aria-current", "page");
    expect(navButton("Styles")).toBeInTheDocument();
    expect(navButton("About")).toBeInTheDocument();
    expect(navButton("Expand sidebar")).toBeInTheDocument();
  });
});

describe("SettingsRedirect", () => {
  test("sends an old settings page URL to the dialog on the graph view", () => {
    renderAt("/settings/styles");

    expect(location()).toBe("/graph-explorer?settings=styles");
    expect(screen.getByRole("dialog", { name: "Styles" })).toBeInTheDocument();
  });

  test("sends the bare settings URL to General", () => {
    renderAt("/settings");

    expect(location()).toBe("/graph-explorer?settings=general");
  });

  test("sends an unknown settings page to General", () => {
    renderAt("/settings/bogus");

    expect(location()).toBe("/graph-explorer?settings=general");
  });
});
