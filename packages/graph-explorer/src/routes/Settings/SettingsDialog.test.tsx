// @vitest-environment happy-dom
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import {
  afterEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from "vite-plus/test";

import { RouteButtonGroup, TooltipProvider } from "@/components";
import { Toaster } from "@/components/Toaster";
import { getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { persistenceStatusStore } from "@/core/StateProvider/persistence";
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

const NARROW_QUERY = "(width < 48rem)";

/** A media query list whose narrow-screen query follows `screenState`. */
class FakeMediaQueryList extends EventTarget implements MediaQueryList {
  onchange = null;
  readonly media: string;
  readonly #screenState: { narrow: boolean };

  constructor(media: string, screenState: { narrow: boolean }) {
    super();
    this.media = media;
    this.#screenState = screenState;
  }

  get matches() {
    return this.media === NARROW_QUERY && this.#screenState.narrow;
  }

  addListener() {}

  removeListener() {}
}

/**
 * Controls whether the narrow-screen media query matches, as on a phone, and
 * returns a function that resizes across it.
 */
function mockScreen(narrow: boolean) {
  const screenState = { narrow };
  const lists: FakeMediaQueryList[] = [];
  vi.spyOn(window, "matchMedia").mockImplementation(query => {
    const list = new FakeMediaQueryList(query, screenState);
    lists.push(list);
    return list;
  });
  return (nextNarrow: boolean) => {
    screenState.narrow = nextNarrow;
    act(() => {
      for (const list of lists) {
        if (list.media === NARROW_QUERY) {
          list.dispatchEvent(new Event("change"));
        }
      }
    });
  };
}

function mockNarrowScreen() {
  return mockScreen(true);
}

function inset() {
  return screen.getByRole("dialog").querySelector("[data-slot=sidebar-inset]");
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

    expect(
      screen.getByRole("dialog", { name: "Settings: Styles" }),
    ).toBeInTheDocument();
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
    expect(
      screen.getByRole("dialog", { name: "Settings: General" }),
    ).toBeInTheDocument();
  });

  test("Back after switching pages closes the dialog", async () => {
    const user = userEvent.setup();
    renderAt("/graph-explorer");

    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(navButton("About"));
    // The open dialog hides and blocks everything outside it, which the
    // browser's own Back button is not.
    act(() => screen.getByText("Browser back").click());

    expect(location()).toBe("/graph-explorer");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("starts with the sidebar collapsed on a narrow screen", () => {
    mockNarrowScreen();
    renderAt("/graph-explorer?settings=general");

    expect(navButton("Expand sidebar")).toBeInTheDocument();
  });

  test("choosing a page collapses the sidebar on a narrow screen", async () => {
    const user = userEvent.setup();
    mockNarrowScreen();
    renderAt("/graph-explorer?settings=general");

    await user.click(navButton("Expand sidebar"));
    // Expanded over the content, which hides it and the sidebar's toggle.
    expect(inset()).toHaveAttribute("inert");
    await user.click(navButton("About"));

    expect(
      screen.getByRole("dialog", { name: "Settings: About" }),
    ).toBeInTheDocument();
    expect(navButton("Expand sidebar")).toBeInTheDocument();
  });

  test("tapping the content beside the sidebar collapses it on a narrow screen", async () => {
    const user = userEvent.setup();
    mockNarrowScreen();
    renderAt("/graph-explorer?settings=general");

    await user.click(navButton("Expand sidebar"));
    const scrim = screen
      .getByRole("dialog")
      .querySelector<HTMLElement>("[data-slot=sidebar-scrim]");
    if (!scrim) {
      throw new Error("No sidebar scrim while the sidebar is expanded");
    }
    await user.click(scrim);

    expect(navButton("Expand sidebar")).toBeInTheDocument();
  });

  test("expanding the sidebar from the keyboard on a narrow screen moves focus into it", async () => {
    const user = userEvent.setup();
    mockNarrowScreen();
    renderAt("/graph-explorer?settings=styles");

    navButton("Expand sidebar").focus();
    await user.keyboard("{Enter}");

    expect(navButton("Styles")).toHaveFocus();
    expect(inset()).toHaveAttribute("inert");
  });

  test("Tab wraps within the expanded sidebar on a narrow screen", async () => {
    const user = userEvent.setup();
    mockNarrowScreen();
    renderAt("/graph-explorer?settings=general");

    navButton("Expand sidebar").focus();
    await user.keyboard("{Enter}");
    expect(navButton("General")).toHaveFocus();

    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(navButton("About")).toHaveFocus();
    await user.keyboard("{Tab}");
    expect(navButton("General")).toHaveFocus();
  });

  test("widening the window with the sidebar open frees the content", async () => {
    const user = userEvent.setup();
    const resize = mockScreen(true);
    renderAt("/graph-explorer?settings=general");

    await user.click(navButton("Expand sidebar"));
    expect(inset()).toHaveAttribute("inert");
    resize(false);

    expect(inset()).not.toHaveAttribute("inert");
    expect(navButton("Collapse sidebar")).toBeInTheDocument();
  });

  test("narrowing the window collapses the open sidebar", () => {
    const resize = mockScreen(false);
    renderAt("/graph-explorer?settings=general");

    expect(navButton("Collapse sidebar")).toBeInTheDocument();
    resize(true);

    expect(navButton("Expand sidebar")).toBeInTheDocument();
    expect(inset()).not.toHaveAttribute("inert");
  });

  test("choosing a page keeps the sidebar expanded on a wide screen", async () => {
    const user = userEvent.setup();
    renderAt("/graph-explorer?settings=general");

    await user.click(navButton("About"));

    expect(navButton("Collapse sidebar")).toBeInTheDocument();
  });

  test("starts with the sidebar expanded on a wide screen", () => {
    renderAt("/graph-explorer?settings=general");

    expect(navButton("Collapse sidebar")).toBeInTheDocument();
    expect(inset()).not.toHaveAttribute("inert");
  });

  test("closing returns focus to the gear button that opened it", async () => {
    const user = userEvent.setup();
    renderAt("/graph-explorer");
    const gear = screen.getByRole("button", { name: "Settings" });

    gear.focus();
    await user.keyboard("{Enter}");
    expect(
      screen.getByRole("dialog", { name: "Settings: General" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await waitFor(() => expect(gear).toHaveFocus());
  });

  test("closing after opening from a link returns focus to the gear", async () => {
    const user = userEvent.setup();
    renderAt("/graph-explorer?settings=general");

    await user.keyboard("{Escape}");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Settings" })).toHaveFocus(),
    );
  });

  test("closing returns focus to the Navigation menu when the gear is hidden by then", async () => {
    const user = userEvent.setup();
    renderAt("/graph-explorer");
    const gear = screen.getByRole("button", { name: "Settings" });

    gear.focus();
    await user.keyboard("{Enter}");
    // The window narrowed while Settings was open, which hides the gear.
    gear.style.display = "none";
    await user.keyboard("{Escape}");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Navigation" })).toHaveFocus(),
    );
  });

  test("closing returns focus to the Navigation menu when opened from it", async () => {
    const user = userEvent.setup();
    renderAt("/graph-explorer");
    const navigation = screen.getByRole("button", { name: "Navigation" });

    navigation.focus();
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("menuitem", { name: "Settings" }));
    expect(
      await screen.findByRole("dialog", { name: "Settings: General" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await waitFor(() => expect(navigation).toHaveFocus());
  });

  test("shows a failed save inside the dialog", () => {
    // The status store is an app-wide singleton.
    onTestFinished(() => persistenceStatusStore.reset());
    renderAt("/graph-explorer?settings=general");

    act(() =>
      persistenceStatusStore.markFailed("configuration", "terminal-quota", 1, {
        name: "QuotaExceededError",
        message: "storage full",
      }),
    );

    expect(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: /changes not saved/i,
      }),
    ).toBeInTheDocument();
  });

  test("is closed without the settings param", () => {
    renderAt("/graph-explorer");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("opens at the page the settings param names", () => {
    renderAt("/graph-explorer?settings=styles");

    expect(
      screen.getByRole("dialog", { name: "Settings: Styles" }),
    ).toBeInTheDocument();
    expect(navButton("Styles")).toHaveAttribute("aria-current", "page");
    expect(navButton("General")).not.toHaveAttribute("aria-current");
    expect(navButton("About")).not.toHaveAttribute("aria-current");
    expect(
      within(screen.getByRole("dialog")).getByText("Style Sharing"),
    ).toBeVisible();
  });

  test("shows General when the settings param names no page", () => {
    renderAt("/graph-explorer?settings=bogus");

    expect(
      screen.getByRole("dialog", { name: "Settings: General" }),
    ).toBeInTheDocument();
    expect(navButton("General")).toHaveAttribute("aria-current", "page");
  });

  test("switches the page when another sidebar item is clicked", async () => {
    const user = userEvent.setup();
    renderAt("/data-explorer/airport?page=2&settings=general");

    await user.click(navButton("About"));

    expect(
      screen.getByRole("dialog", { name: "Settings: About" }),
    ).toBeInTheDocument();
    expect(navButton("About")).toHaveAttribute("aria-current", "page");
    expect(
      within(screen.getByRole("dialog")).getByText("Feedback"),
    ).toBeVisible();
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

  test("collapsing the sidebar keeps every page item and the active page", async () => {
    const user = userEvent.setup();
    renderAt("/graph-explorer?settings=general");

    await user.click(navButton("Collapse sidebar"));

    expect(navButton("General")).toHaveAttribute("aria-current", "page");
    expect(navButton("Styles")).toBeInTheDocument();
    expect(navButton("About")).toBeInTheDocument();
    expect(navButton("Expand sidebar")).toBeInTheDocument();
  });
});

// Settings used to be its own route, `#/settings` and `#/settings/<page>`
// with page one of general, styles, or about. Users have those URLs
// bookmarked, so don't delete these tests or the redirect without deciding
// that old bookmarks may stop working.
describe("backward compatibility: /settings route URLs", () => {
  test("sends an old settings page URL to the dialog on the graph view", () => {
    renderAt("/settings/styles");

    expect(location()).toBe("/graph-explorer?settings=styles");
    expect(
      screen.getByRole("dialog", { name: "Settings: Styles" }),
    ).toBeInTheDocument();
  });

  test("matches an old settings page URL without regard to case", () => {
    renderAt("/settings/Styles");

    expect(location()).toBe("/graph-explorer?settings=styles");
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
