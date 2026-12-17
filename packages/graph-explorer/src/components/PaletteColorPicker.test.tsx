// @vitest-environment happy-dom

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import type { PaletteToken } from "@/core/palette";

import { PaletteColorPicker } from "./PaletteColorPicker";
import { TooltipProvider } from "./Tooltip";

function Harness({
  initial,
  onValueChange,
}: {
  initial: PaletteToken | undefined;
  onValueChange: (token: PaletteToken) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label id="color-label" htmlFor="color">
        Node Color
      </label>
      <PaletteColorPicker
        id="color"
        value={value}
        fallbackColor="#e66412"
        onValueChange={token => {
          setValue(token);
          onValueChange(token);
        }}
        aria-labelledby="color-label"
      />
    </>
  );
}

// The swatch tooltips need a TooltipProvider, which the app supplies globally.
function renderPicker(initial?: PaletteToken) {
  const onValueChange = vi.fn();
  render(<Harness initial={initial} onValueChange={onValueChange} />, {
    wrapper: TooltipProvider,
  });
  return { onValueChange };
}

async function openGrid(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Node Color" }));
  return screen.getByRole("radiogroup", { name: "Node Color" });
}

function checkedSwatches() {
  return screen
    .getAllByRole("radio")
    .filter(radio => radio.getAttribute("aria-checked") === "true");
}

describe("PaletteColorPicker", () => {
  it("describes the trigger by the selected color's name", () => {
    renderPicker("blue-strong");

    expect(
      screen.getByRole("button", { name: "Node Color" }),
    ).toHaveAccessibleDescription("Blue strong");
  });

  it("names the grid by the field label and each swatch by its color", async () => {
    const user = userEvent.setup();
    renderPicker("blue");

    await openGrid(user);

    expect(screen.getAllByRole("radio")).toHaveLength(39);
    expect(screen.getByRole("radio", { name: "Blue subtle" })).toBeVisible();
    expect(screen.getByRole("radio", { name: "Blue" })).toBeVisible();
    expect(screen.getByRole("radio", { name: "Blue strong" })).toBeVisible();
    expect(screen.getByRole("radio", { name: "Gray" })).toBeVisible();
  });

  it("checks the selected swatch and gives the group one tab stop on it", async () => {
    const user = userEvent.setup();
    renderPicker("teal-strong");

    await openGrid(user);

    const selected = screen.getByRole("radio", { name: "Teal strong" });
    expect(checkedSwatches()).toStrictEqual([selected]);
    expect(
      screen.getAllByRole("radio").filter(radio => radio.tabIndex === 0),
    ).toStrictEqual([selected]);
    await waitFor(() => expect(selected).toHaveFocus());
  });

  it("selects a swatch on click and closes", async () => {
    const user = userEvent.setup();
    const { onValueChange } = renderPicker();

    await openGrid(user);
    await user.click(screen.getByRole("radio", { name: "Purple strong" }));

    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("purple-strong");
    await waitFor(() => expect(screen.queryByRole("radiogroup")).toBeNull());
    expect(
      screen.getByRole("button", { name: "Node Color" }),
    ).toHaveAccessibleDescription("Purple strong");
  });

  it("moves and selects along the hues with Left, Right, Home, and End", async () => {
    const user = userEvent.setup();
    const { onValueChange } = renderPicker("blue");
    await openGrid(user);
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Blue" })).toHaveFocus(),
    );

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Indigo" })).toHaveFocus();
    expect(checkedSwatches()).toStrictEqual([
      screen.getByRole("radio", { name: "Indigo" }),
    ]);

    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "Sky" })).toHaveFocus();

    await user.keyboard("{End}");
    expect(screen.getByRole("radio", { name: "Gray" })).toHaveFocus();

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Red" })).toHaveFocus();

    await user.keyboard("{End}{Home}");
    expect(screen.getByRole("radio", { name: "Red" })).toHaveFocus();

    expect(onValueChange.mock.calls).toStrictEqual([
      ["indigo"],
      ["blue"],
      ["sky"],
      ["gray"],
      ["red"],
      ["gray"],
      ["red"],
    ]);
    // Moving selects but leaves the grid open.
    expect(screen.getByRole("radiogroup")).toBeVisible();
  });

  it("moves and selects along the tones with Up and Down", async () => {
    const user = userEvent.setup();
    const { onValueChange } = renderPicker("green");
    await openGrid(user);
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Green" })).toHaveFocus(),
    );

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("radio", { name: "Green strong" })).toHaveFocus();

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("radio", { name: "Green subtle" })).toHaveFocus();

    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("radio", { name: "Green strong" })).toHaveFocus();
    expect(checkedSwatches()).toStrictEqual([
      screen.getByRole("radio", { name: "Green strong" }),
    ]);

    expect(onValueChange.mock.calls).toStrictEqual([
      ["green-strong"],
      ["green-subtle"],
      ["green-strong"],
    ]);
  });

  it("checks no swatch for a stored color and starts on the first", async () => {
    const user = userEvent.setup();
    const { onValueChange } = renderPicker();

    expect(
      screen.getByRole("button", { name: "Node Color" }),
    ).toHaveAccessibleDescription("#e66412");

    await openGrid(user);

    expect(checkedSwatches()).toStrictEqual([]);
    const first = screen.getByRole("radio", { name: "Red subtle" });
    await waitFor(() => expect(first).toHaveFocus());
    expect(onValueChange).not.toHaveBeenCalled();

    await user.keyboard("{ArrowRight}");
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("orange-subtle");
  });

  it("closes the focused swatch's tooltip, then the grid, on Escape", async () => {
    const user = userEvent.setup();
    const { onValueChange } = renderPicker("blue");

    await openGrid(user);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Blue");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    expect(screen.getByRole("radiogroup")).toBeVisible();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("radiogroup")).toBeNull());
    expect(onValueChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Node Color" })).toHaveFocus();
  });
});
