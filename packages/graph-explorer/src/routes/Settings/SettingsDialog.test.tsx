// @vitest-environment happy-dom
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";

import { RouteButtonGroup, TooltipProvider } from "@/components";
import { Toaster } from "@/components/Toaster";
import { getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, TestProvider } from "@/utils/testing";

import SettingsDialog from "./SettingsDialog";
import SettingsRedirect from "./SettingsRedirect";

// The real toaster, so a toast renders where the app renders it.
vi.unmock("sonner");

function BackButton() {
  const navigate = useNavigate();
  return <button onClick={() => void navigate(-1)}>Browser back</button>;
}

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
        <RouteButtonGroup active="graph-explorer" />
        <SettingsDialog />
        <Toaster />
        <LocationDisplay />
        <BackButton />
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

afterEach(() => {
  toast.dismiss();
});

describe("SettingsDialog", () => {
  test("dismissing a toast keeps the dialog open", async () => {
    const user = userEvent.setup();
    renderAt("/graph-explorer?settings=styles");

    act(() => {
      toast.success("Loaded 1 style");
    });
    await user.click(
      await screen.findByRole("button", { name: "Close toast", hidden: true }),
    );

    expect(screen.getByRole("dialog", { name: "Styles" })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText("Loaded 1 style")).not.toBeInTheDocument(),
    );
  });

  test("Back after closing returns to the dialog, not to the same view", async () => {
    const user = userEvent.setup();
    renderAt("/graph-explorer");

    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(navButton("Close"));
    expect(location()).toBe("/graph-explorer");

    await user.click(screen.getByRole("button", { name: "Browser back" }));

    expect(location()).toBe("/graph-explorer?settings=general");
    expect(screen.getByRole("dialog", { name: "General" })).toBeInTheDocument();
  });

  test("closing returns focus to the gear button that opened it", async () => {
    const user = userEvent.setup();
    renderAt("/graph-explorer");
    const gear = screen.getByRole("button", { name: "Settings" });

    gear.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "General" })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await waitFor(() => expect(gear).toHaveFocus());
  });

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

  test("collapsing the sidebar shows no tooltip for the item hovered before it", async () => {
    const user = userEvent.setup();
    renderAt("/graph-explorer?settings=general");

    await user.hover(navButton("Styles"));
    await user.click(navButton("Collapse sidebar"));

    expect(
      screen.queryByRole("tooltip", { name: "Styles" }),
    ).not.toBeInTheDocument();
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
