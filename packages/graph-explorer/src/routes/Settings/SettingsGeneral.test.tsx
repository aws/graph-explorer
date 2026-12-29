// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { MotionGlobalConfig } from "motion/react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vite-plus/test";

import {
  allowLoggingDbQueryAtom,
  defaultNeighborExpansionLimitAtom,
  defaultNeighborExpansionLimitEnabledAtom,
  diagnosticLoggingAtom,
  focusDepthAtom,
  focusModeAtom,
  getAppStore,
  showDebugActionsAtom,
} from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, TestProvider } from "@/utils/testing";

import SettingsGeneral from "./SettingsGeneral";

const message = "Enter a whole number greater than 0";

function renderSettings(state?: DbState) {
  const store = getAppStore();
  state?.applyTo(store);
  render(
    <TestProvider client={createQueryClient()} store={store}>
      <SettingsGeneral />
    </TestProvider>,
  );
  return store;
}

function limitInput() {
  return screen.getByRole("spinbutton", {
    name: "Default neighbor expansion limit",
  });
}

async function enterLimit(user: UserEvent, value: string) {
  await user.clear(limitInput());
  if (value) {
    await user.type(limitInput(), value);
  }
}

const leaveActions: [string, (user: UserEvent) => Promise<void>][] = [
  ["leaving the input", user => user.tab()],
  ["pressing Enter", user => user.keyboard("{Enter}")],
];

describe("SettingsGeneral > default neighbor expansion limit", () => {
  test.each(leaveActions)(
    "keeps a whole number greater than 0 saved after %s",
    async (_, leave) => {
      const user = userEvent.setup();
      const store = renderSettings();

      await enterLimit(user, "25");
      await leave(user);

      await vi.waitFor(() =>
        expect(store.get(defaultNeighborExpansionLimitAtom)).toBe(25),
      );
      expect(screen.queryByText(message)).toBeNull();
    },
  );

  describe.each(leaveActions)("after %s", (_, leave) => {
    test.each(["", "0", "-1", "1.5"])(
      "keeps the saved limit and shows the message for %j",
      async value => {
        const user = userEvent.setup();
        const store = renderSettings();

        await enterLimit(user, value);
        await leave(user);

        expect(screen.getByText(message)).toBeInTheDocument();
        expect(limitInput()).toHaveAttribute("aria-invalid", "true");
        expect(store.get(defaultNeighborExpansionLimitAtom)).toBe(10);
      },
    );
  });

  test("clears the message as soon as a whole number greater than 0 is typed, and saves it", async () => {
    const user = userEvent.setup();
    const store = renderSettings();

    await enterLimit(user, "0");
    await user.tab();
    expect(screen.getByText(message)).toBeInTheDocument();

    await enterLimit(user, "7");
    expect(screen.queryByText(message)).toBeNull();

    await user.tab();

    expect(screen.queryByText(message)).toBeNull();
    await vi.waitFor(() =>
      expect(store.get(defaultNeighborExpansionLimitAtom)).toBe(7),
    );
  });
});

describe("SettingsGeneral > auto-save", () => {
  // happy-dom rejects the limit row's exit animation when motion cancels it.
  beforeAll(() => {
    MotionGlobalConfig.skipAnimations = true;
  });

  afterAll(() => {
    MotionGlobalConfig.skipAnimations = false;
  });

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(async () => {
    // Unmount and let persisted writes queued on fake timers land before the
    // shared cleanup waits for storage to go idle on real timers.
    cleanup();
    await vi.runOnlyPendingTimersAsync();
    vi.useRealTimers();
  });

  function setupUser() {
    return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  }

  async function waitOutAutoSave() {
    await act(() => vi.advanceTimersByTimeAsync(1000));
  }

  test("saves a whole number greater than 0 as it is typed", async () => {
    const user = setupUser();
    const store = renderSettings();

    await enterLimit(user, "25");
    await waitOutAutoSave();

    expect(store.get(defaultNeighborExpansionLimitAtom)).toBe(25);
  });

  test("saves a whole number greater than 0 at once when Enter is pressed", async () => {
    const user = setupUser();
    const store = renderSettings();

    await enterLimit(user, "25");
    await user.keyboard("{Enter}");

    expect(store.get(defaultNeighborExpansionLimitAtom)).toBe(25);
  });

  test.each(["", "0", "-1", "1.5"])(
    "never saves %j, and describes the input by the message",
    async value => {
      const user = setupUser();
      const store = renderSettings();

      await enterLimit(user, value);
      await waitOutAutoSave();

      expect(store.get(defaultNeighborExpansionLimitAtom)).toBe(10);
      expect(limitInput()).toHaveAttribute("aria-invalid", "true");
      expect(limitInput()).toHaveAccessibleDescription(
        /Enter a whole number greater than 0$/,
      );
    },
  );

  test("saves the limit switch turned off while the limit is invalid", async () => {
    const user = setupUser();
    const store = renderSettings();

    await enterLimit(user, "0");
    await waitOutAutoSave();
    await user.click(
      screen.getByRole("switch", {
        name: "Default limit for neighbor expansion",
      }),
    );
    await waitOutAutoSave();

    expect(store.get(defaultNeighborExpansionLimitEnabledAtom)).toBe(false);
    expect(store.get(defaultNeighborExpansionLimitAtom)).toBe(10);
  });

  test("keeps a valid limit typed just before the limit switch turns off", async () => {
    const user = setupUser();
    const store = renderSettings(
      new DbState().withDefaultNeighborExpansionLimit(30),
    );

    await enterLimit(user, "50");
    await user.click(
      screen.getByRole("switch", {
        name: "Default limit for neighbor expansion",
      }),
    );
    await waitOutAutoSave();

    expect(store.get(defaultNeighborExpansionLimitAtom)).toBe(50);
    expect(store.get(defaultNeighborExpansionLimitEnabledAtom)).toBe(false);
  });

  test("restores the saved limit and saves the switch turned back on after an invalid limit", async () => {
    const user = setupUser();
    const store = renderSettings();
    const limitSwitch = screen.getByRole("switch", {
      name: "Default limit for neighbor expansion",
    });

    await enterLimit(user, "0");
    await waitOutAutoSave();
    await user.click(limitSwitch);
    await waitOutAutoSave();
    await user.click(limitSwitch);
    await waitOutAutoSave();

    expect(limitInput()).toHaveValue(10);
    expect(limitInput()).not.toHaveAttribute("aria-invalid", "true");
    expect(store.get(defaultNeighborExpansionLimitEnabledAtom)).toBe(true);
  });

  test("restores the latest saved limit over an invalid one", async () => {
    const user = setupUser();
    const store = renderSettings();
    const limitSwitch = screen.getByRole("switch", {
      name: "Default limit for neighbor expansion",
    });

    await enterLimit(user, "25");
    await waitOutAutoSave();
    await enterLimit(user, "0");
    await waitOutAutoSave();
    await user.click(limitSwitch);
    await waitOutAutoSave();

    expect(store.get(defaultNeighborExpansionLimitAtom)).toBe(25);

    await user.click(limitSwitch);
    await waitOutAutoSave();

    expect(limitInput()).toHaveValue(25);
  });

  test("starts from the saved settings and keeps them when another setting saves", async () => {
    const user = setupUser();
    const store = renderSettings(
      new DbState()
        .withAllowLoggingDbQuery(true)
        .withDefaultNeighborExpansionLimit(42),
    );

    expect(
      screen.getByRole("switch", {
        name: "Enable database query logging on proxy server",
      }),
    ).toBeChecked();
    expect(limitInput()).toHaveValue(42);

    await user.click(
      screen.getByRole("switch", { name: "Diagnostic logging" }),
    );
    await user.click(
      screen.getByRole("switch", {
        name: "Default limit for neighbor expansion",
      }),
    );
    await waitOutAutoSave();

    expect(store.get(diagnosticLoggingAtom)).toBe(true);
    expect(store.get(defaultNeighborExpansionLimitEnabledAtom)).toBe(false);
    expect(store.get(allowLoggingDbQueryAtom)).toBe(true);
    expect(store.get(defaultNeighborExpansionLimitAtom)).toBe(42);
  });

  test.each([
    ["Diagnostic logging", diagnosticLoggingAtom],
    ["Enable database query logging on proxy server", allowLoggingDbQueryAtom],
    ["Show debug actions", showDebugActionsAtom],
  ])("saves %s when turned on", async (name, atom) => {
    const user = setupUser();
    const store = renderSettings();

    await user.click(screen.getByRole("switch", { name }));
    await waitOutAutoSave();

    expect(store.get(atom)).toBe(true);
  });

  test("saves a switch turned on just before the page closes", async () => {
    const user = setupUser();
    const store = renderSettings();

    await user.click(
      screen.getByRole("switch", {
        name: "Enable database query logging on proxy server",
      }),
    );
    cleanup();

    await vi.waitFor(() =>
      expect(store.get(allowLoggingDbQueryAtom)).toBe(true),
    );
  });

  test("describes each switch by its description", () => {
    renderSettings();

    expect(
      screen.getByRole("switch", { name: "Diagnostic logging" }),
    ).toHaveAccessibleDescription(
      "Enables verbose logging to the browser console for troubleshooting.",
    );
  });
});

describe("SettingsGeneral > focus mode", () => {
  test("starts from the saved focus settings", () => {
    renderSettings(new DbState().withFocusMode("hover").withFocusDepth(3));

    expect(
      screen.getByRole("combobox", { name: "Focus mode" }),
    ).toHaveTextContent("On hover");
    expect(
      screen.getByRole("combobox", { name: "Default focus depth" }),
    ).toHaveTextContent("3 hops");
  });

  test("starts as off with a depth of 1 hop", () => {
    renderSettings();

    expect(
      screen.getByRole("combobox", { name: "Focus mode" }),
    ).toHaveTextContent("Off");
    expect(
      screen.getByRole("combobox", { name: "Default focus depth" }),
    ).toHaveTextContent("1 hop");
  });

  test("offers every focus mode and depth", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByRole("combobox", { name: "Focus mode" }));
    const modes = screen.getAllByRole("option").map(o => o.textContent);
    await user.keyboard("{Escape}");
    await user.click(
      screen.getByRole("combobox", { name: "Default focus depth" }),
    );
    const depths = screen.getAllByRole("option").map(o => o.textContent);

    expect({ modes, depths }).toStrictEqual({
      modes: ["Off", "On select", "On hover", "On select and hover"],
      depths: ["1 hop", "2 hops", "3 hops"],
    });
  });

  test("saves the focus mode and depth the user picks", async () => {
    const user = userEvent.setup();
    const store = renderSettings();

    await user.click(screen.getByRole("combobox", { name: "Focus mode" }));
    await user.click(
      screen.getByRole("option", { name: "On select and hover" }),
    );
    await user.click(
      screen.getByRole("combobox", { name: "Default focus depth" }),
    );
    await user.click(screen.getByRole("option", { name: "2 hops" }));

    await vi.waitFor(() =>
      expect({
        mode: store.get(focusModeAtom),
        depth: store.get(focusDepthAtom),
      }).toStrictEqual({ mode: "select-and-hover", depth: 2 }),
    );
  });

  test("saves the focus mode while the neighbor expansion limit is invalid", async () => {
    const user = userEvent.setup();
    const store = renderSettings();

    await enterLimit(user, "0");
    await user.click(screen.getByRole("combobox", { name: "Focus mode" }));
    await user.click(screen.getByRole("option", { name: "On select" }));

    await vi.waitFor(() => expect(store.get(focusModeAtom)).toBe("select"));
    expect(store.get(defaultNeighborExpansionLimitAtom)).toBe(10);
  });

  test("describes each focus setting by its description", () => {
    renderSettings();

    expect(
      screen.getByRole("combobox", { name: "Default focus depth" }),
    ).toHaveAccessibleDescription(
      "How many hops from the focused node or edge stay at full strength.",
    );
  });
});
