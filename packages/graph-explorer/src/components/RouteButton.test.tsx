// @vitest-environment happy-dom
import type { PropsWithChildren } from "react";

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, test } from "vite-plus/test";

import { RouteButtonGroup } from "./RouteButton";
import { TooltipProvider } from "./Tooltip";

function LocationDisplay() {
  const location = useLocation();
  return (
    <div data-testid="location">{location.pathname + location.search}</div>
  );
}

function Wrapper({ children }: PropsWithChildren) {
  return <TooltipProvider>{children}</TooltipProvider>;
}

describe("RouteButtonGroup", () => {
  test("should render all route buttons", () => {
    render(
      <MemoryRouter initialEntries={["/graph-explorer"]}>
        <RouteButtonGroup active="graph-explorer" />
      </MemoryRouter>,
      { wrapper: Wrapper },
    );

    expect(screen.getByRole("button", { name: "Graph" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Data Table" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Schema" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Connections" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Settings" }),
    ).toBeInTheDocument();
  });

  test("should set data-active on the active route button", () => {
    render(
      <MemoryRouter initialEntries={["/data-explorer"]}>
        <RouteButtonGroup active="data-explorer" />
      </MemoryRouter>,
      { wrapper: Wrapper },
    );

    expect(screen.getByRole("button", { name: "Data Table" })).toHaveAttribute(
      "data-active",
    );
    expect(screen.getByRole("button", { name: "Graph" })).not.toHaveAttribute(
      "data-active",
    );
    expect(screen.getByRole("button", { name: "Schema" })).not.toHaveAttribute(
      "data-active",
    );
    expect(
      screen.getByRole("button", { name: "Connections" }),
    ).not.toHaveAttribute("data-active");
  });

  test("should set data-active on settings while the settings dialog is open", () => {
    render(
      <MemoryRouter initialEntries={["/graph-explorer?settings=styles"]}>
        <RouteButtonGroup active="graph-explorer" />
      </MemoryRouter>,
      { wrapper: Wrapper },
    );

    expect(screen.getByRole("button", { name: "Settings" })).toHaveAttribute(
      "data-active",
    );
  });

  test("should not set data-active on settings while the settings dialog is closed", () => {
    render(
      <MemoryRouter initialEntries={["/graph-explorer"]}>
        <RouteButtonGroup active="graph-explorer" />
      </MemoryRouter>,
      { wrapper: Wrapper },
    );

    expect(
      screen.getByRole("button", { name: "Settings" }),
    ).not.toHaveAttribute("data-active");
  });

  test("should open the settings dialog on the current route, keeping its search params", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/data-explorer/airport?page=2"]}>
        <RouteButtonGroup active="data-explorer" />
        <LocationDisplay />
      </MemoryRouter>,
      { wrapper: Wrapper },
    );

    await user.click(screen.getByRole("button", { name: "Settings" }));

    expect(screen.getByTestId("location")).toHaveTextContent(
      "/data-explorer/airport?page=2&settings=general",
    );
  });

  test("should open the settings dialog from the nav menu", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/schema-explorer"]}>
        <RouteButtonGroup active="schema-explorer" />
        <LocationDisplay />
      </MemoryRouter>,
      { wrapper: Wrapper },
    );

    await user.click(screen.getByRole("button", { name: "Navigation" }));
    await user.click(screen.getByRole("menuitem", { name: "Settings" }));

    // The menu opens Settings once it has closed, which Radix finishes on a timer.
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(
        "/schema-explorer?settings=general",
      ),
    );
  });

  test("should navigate when clicking a route button", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/graph-explorer"]}>
        <RouteButtonGroup active="graph-explorer" />
        <LocationDisplay />
      </MemoryRouter>,
      { wrapper: Wrapper },
    );

    expect(screen.getByTestId("location")).toHaveTextContent("/graph-explorer");

    await user.click(screen.getByRole("button", { name: "Connections" }));

    expect(screen.getByTestId("location")).toHaveTextContent("/connections");
  });

  test("should render nav menu trigger button", () => {
    render(
      <MemoryRouter initialEntries={["/graph-explorer"]}>
        <RouteButtonGroup active="graph-explorer" />
      </MemoryRouter>,
      { wrapper: Wrapper },
    );

    expect(
      screen.getByRole("button", { name: "Navigation" }),
    ).toBeInTheDocument();
  });

  test("should open nav menu with all routes on click", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/graph-explorer"]}>
        <RouteButtonGroup active="graph-explorer" />
      </MemoryRouter>,
      { wrapper: Wrapper },
    );

    await user.click(screen.getByRole("button", { name: "Navigation" }));

    const menu = screen.getByRole("menu");
    expect(
      within(menu).getByRole("menuitem", { name: "Graph" }),
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole("menuitem", { name: "Data Table" }),
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole("menuitem", { name: "Schema" }),
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole("menuitem", { name: "Connections" }),
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole("menuitem", { name: "Settings" }),
    ).toBeInTheDocument();
  });

  test("should navigate when selecting a route from nav menu", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/graph-explorer"]}>
        <RouteButtonGroup active="graph-explorer" />
        <LocationDisplay />
      </MemoryRouter>,
      { wrapper: Wrapper },
    );

    expect(screen.getByTestId("location")).toHaveTextContent("/graph-explorer");

    await user.click(screen.getByRole("button", { name: "Navigation" }));
    await user.click(screen.getByRole("menuitem", { name: "Connections" }));

    expect(screen.getByTestId("location")).toHaveTextContent("/connections");
  });

  test("should render version number", () => {
    render(
      <MemoryRouter initialEntries={["/graph-explorer"]}>
        <RouteButtonGroup active="graph-explorer" />
      </MemoryRouter>,
      { wrapper: Wrapper },
    );

    expect(screen.getAllByText(/^v/).length).toBeGreaterThanOrEqual(1);
  });
});
