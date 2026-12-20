// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";

import { TooltipProvider } from "@/components";
import { createVertexType, getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { userVertexStylesAtom } from "@/core/StateProvider";
import { DbState, TestProvider } from "@/utils/testing";
import { createSvgIconDataUrl } from "@/utils/testing/svgIconDataUrl";

import { NodeStyleDialog, useOpenNodeStyleDialog } from "./NodeStyleDialog";

const vertexType = createVertexType("Person");

function OpenButton() {
  const open = useOpenNodeStyleDialog();
  return (
    <button type="button" onClick={() => open(vertexType)}>
      open
    </button>
  );
}

function renderDialog(seed?: (state: DbState) => void) {
  const store = getAppStore();
  const state = new DbState();
  state.vertexStyles = new Map();
  seed?.(state);
  state.applyTo(store);
  let writes = 0;
  store.sub(userVertexStylesAtom, () => {
    writes++;
  });
  render(
    <TestProvider client={createQueryClient()} store={store}>
      <TooltipProvider>
        <OpenButton />
        <NodeStyleDialog />
      </TooltipProvider>
    </TestProvider>,
  );
  return { store, writes: () => writes };
}

async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "open" }));
}

async function editSession(user: ReturnType<typeof userEvent.setup>) {
  await open(user);
  const borderWidth = screen.getByRole("spinbutton", { name: "Border Width" });
  await user.clear(borderWidth);
  await user.type(borderWidth, "3");
  await user.click(screen.getByRole("button", { name: "Border Color" }));
  const hex = screen.getByRole("textbox");
  await user.clear(hex);
  await user.type(hex, "ff0000");
  await user.keyboard("{Escape}");
}

function fileInput() {
  return document.querySelector<HTMLInputElement>('input[type="file"]')!;
}

function seedCustomIcon(state: DbState) {
  state.addVertexStyle(vertexType, {
    iconUrl: createSvgIconDataUrl('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    iconImageType: "image/png",
  });
}

describe("NodeStyleDialog", () => {
  test("writes nothing while editing and once on Save", async () => {
    const user = userEvent.setup();
    const { store, writes } = renderDialog();

    await editSession(user);
    expect(writes()).toBe(0);
    await user.click(screen.getByRole("button", { name: "Save Style" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(writes()).toBe(1);
    expect(store.get(userVertexStylesAtom).get(vertexType)).toStrictEqual({
      type: vertexType,
      borderWidth: 3,
      borderColor: "#ff0000",
    });
  });

  test("Cancel writes nothing", async () => {
    const user = userEvent.setup();
    const { store, writes } = renderDialog();

    await editSession(user);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(writes()).toBe(0);
    expect(store.get(userVertexStylesAtom).get(vertexType)).toBeUndefined();
  });

  test("Reset to Default and Save deletes the type's entry", async () => {
    const user = userEvent.setup();
    const { store, writes } = renderDialog(state =>
      state.addVertexStyle(vertexType, { color: "#ff0000" }),
    );

    await open(user);
    await user.click(screen.getByRole("button", { name: "Reset to Default" }));
    await user.click(screen.getByRole("button", { name: "Save Style" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(writes()).toBe(1);
    expect(store.get(userVertexStylesAtom).get(vertexType)).toBeUndefined();
  });

  test("Reset to Default and Save clears a type whose only change is its icon", async () => {
    const user = userEvent.setup();
    const { store, writes } = renderDialog(seedCustomIcon);

    await open(user);
    await user.click(screen.getByRole("button", { name: "Reset to Default" }));
    const save = screen.getByRole("button", { name: "Save Style" });
    expect(save).toHaveAttribute("aria-disabled", "false");
    await user.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(writes()).toBe(1);
    expect(store.get(userVertexStylesAtom).get(vertexType)).toBeUndefined();
  });

  test("Save Style is enabled before any change and closes the dialog", async () => {
    const user = userEvent.setup();
    renderDialog();

    await open(user);
    const save = screen.getByRole("button", { name: "Save Style" });
    expect(save).toHaveAttribute("aria-disabled", "false");
    await user.click(save);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("Upload sets the icon in the draft and Save stores it", async () => {
    const user = userEvent.setup();
    const { store, writes } = renderDialog();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';

    await open(user);
    await user.upload(
      fileInput(),
      new File([svg], "icon.svg", { type: "image/svg+xml" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Save Style" }),
      ).toHaveAttribute("aria-disabled", "false"),
    );
    expect(writes()).toBe(0);
    await user.click(screen.getByRole("button", { name: "Save Style" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // The svg image type equals the default, so only the icon is stored.
    expect(store.get(userVertexStylesAtom).get(vertexType)).toStrictEqual({
      type: vertexType,
      iconUrl: createSvgIconDataUrl(svg),
    });
  });

  test("has no background opacity field", async () => {
    const user = userEvent.setup();
    renderDialog();

    await open(user);

    expect(
      screen.queryByRole("spinbutton", { name: "Background Opacity" }),
    ).toBeNull();
    expect(screen.queryByText("Background Opacity")).toBeNull();
  });

  test("a border width above 6 shows an error and Save writes nothing", async () => {
    const user = userEvent.setup();
    const { writes } = renderDialog();

    await open(user);
    const borderWidth = screen.getByRole("spinbutton", {
      name: "Border Width",
    });
    await user.clear(borderWidth);
    await user.type(borderWidth, "7");
    await user.click(screen.getByRole("button", { name: "Save Style" }));

    await waitFor(() =>
      expect(borderWidth).toHaveAttribute("aria-invalid", "true"),
    );
    expect(borderWidth).toHaveAccessibleDescription(
      "Enter a width from 0 to 6",
    );
    expect(writes()).toBe(0);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  test("the border width input allows at most 6", async () => {
    const user = userEvent.setup();
    renderDialog();

    await open(user);

    expect(
      screen.getByRole("spinbutton", { name: "Border Width" }),
    ).toHaveAttribute("max", "6");
  });

  test("Browse sets the icon in the draft and Save stores it", async () => {
    const user = userEvent.setup();
    const { store, writes } = renderDialog();

    await open(user);
    await user.click(screen.getByRole("button", { name: "Browse" }));
    await user.type(screen.getByPlaceholderText("Search icons…"), "airplay");
    await user.click(screen.getByRole("button", { name: "airplay" }));
    expect(writes()).toBe(0);
    await user.click(screen.getByRole("button", { name: "Save Style" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(store.get(userVertexStylesAtom).get(vertexType)).toStrictEqual({
      type: vertexType,
      iconUrl: "lucide:airplay",
    });
  });

  test("choosing a shape sets it in the draft and Save stores it", async () => {
    const user = userEvent.setup();
    const { store, writes } = renderDialog();

    await open(user);
    await user.click(screen.getByRole("combobox", { name: "Shape" }));
    await user.click(screen.getByRole("option", { name: "Rectangle" }));
    expect(writes()).toBe(0);
    await user.click(screen.getByRole("button", { name: "Save Style" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(store.get(userVertexStylesAtom).get(vertexType)).toStrictEqual({
      type: vertexType,
      shape: "rectangle",
    });
  });

  test("the preview shows the draft before Save", async () => {
    const user = userEvent.setup();
    const { writes } = renderDialog();

    await open(user);
    expect(screen.getByText("<id>")).toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: /^Display Name/ }));
    await user.click(
      screen.getByRole("option", { name: /^(Node Label|Class)$/ }),
    );

    expect(screen.queryByText("<id>")).toBeNull();
    expect(writes()).toBe(0);
  });

  test("the preview fills the vertex with the lighter draft color", async () => {
    const user = userEvent.setup();
    // The color field's label follows the query language, which DbState picks at random.
    renderDialog(state => {
      state.activeConnection.connection!.queryEngine = "gremlin";
    });

    await open(user);
    await user.click(screen.getByRole("button", { name: "Node Color" }));
    const hex = screen.getByRole("textbox");
    await user.clear(hex);
    await user.type(hex, "ff0000");
    await user.keyboard("{Escape}");

    const background = previewBackground();
    expect(background).toHaveAttribute("fill", "rgb(254, 205, 197)");
    expect(background).not.toHaveAttribute("fill-opacity");
  });

  test("the preview ignores a saved background opacity", async () => {
    const user = userEvent.setup();
    renderDialog(state =>
      state.addVertexStyle(vertexType, {
        color: "#ff0000",
        backgroundOpacity: 1,
      }),
    );

    await open(user);

    const background = previewBackground();
    expect(background).toHaveAttribute("fill", "rgb(254, 205, 197)");
    expect(background).not.toHaveAttribute("fill-opacity");
  });
});

/** The group that fills the preview vertex's shape behind its icon. */
function previewBackground(): Element {
  const symbol = screen.getByRole("img", { name: "Person symbol" });
  const group = symbol.querySelector(':scope > g[fill]:not([fill="none"])');
  if (!group) {
    throw new Error("no preview background rendered");
  }
  return group;
}

describe("closing with unsaved changes", () => {
  async function openDirty(user: ReturnType<typeof userEvent.setup>) {
    await open(user);
    const first = screen.getByRole("spinbutton", { name: "Border Width" });
    await user.clear(first);
    await user.type(first, "3");
  }

  // Radix waits for the click before it dismisses on an outside pointerdown,
  // and the modal dialog sets pointer-events: none on the body, which
  // userEvent refuses to click through.
  function clickOutside() {
    fireEvent.pointerDown(document.body, { pointerType: "mouse", button: 0 });
    fireEvent.mouseDown(document.body, { button: 0 });
    fireEvent.pointerUp(document.body, { pointerType: "mouse", button: 0 });
    fireEvent.mouseUp(document.body, { button: 0 });
    fireEvent.click(document.body, { button: 0 });
  }

  function discardPrompt() {
    return screen.queryByRole("alertdialog", {
      name: "Discard Unsaved Changes?",
    });
  }

  test("asks before Escape discards", async () => {
    const user = userEvent.setup();
    renderDialog();

    await openDirty(user);
    await user.keyboard("{Escape}");

    expect(discardPrompt()).toBeInTheDocument();
    expect(screen.getByRole("dialog", { hidden: true })).toBeInTheDocument();
  });

  test("asks before the close button discards", async () => {
    const user = userEvent.setup();
    renderDialog();

    await openDirty(user);
    await user.click(screen.getByRole("button", { name: "Close" }));

    expect(discardPrompt()).toBeInTheDocument();
    expect(screen.getByRole("dialog", { hidden: true })).toBeInTheDocument();
  });

  test("asks before an outside click discards", async () => {
    const user = userEvent.setup();
    renderDialog();

    await openDirty(user);
    clickOutside();

    await waitFor(() => expect(discardPrompt()).toBeInTheDocument());
    expect(screen.getByRole("dialog", { hidden: true })).toBeInTheDocument();
  });

  test("Discard Changes closes and writes nothing", async () => {
    const user = userEvent.setup();
    const { writes } = renderDialog();

    await openDirty(user);
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Discard Changes" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(writes()).toBe(0);
  });

  test("Keep Editing keeps the dialog and its draft", async () => {
    const user = userEvent.setup();
    const { writes } = renderDialog();

    await openDirty(user);
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Keep Editing" }));

    await waitFor(() => expect(discardPrompt()).toBeNull());
    expect(
      screen.getByRole("spinbutton", { name: "Border Width" }),
    ).toHaveValue(3);
    expect(writes()).toBe(0);
  });

  test("asks before Escape discards a reset of the icon", async () => {
    const user = userEvent.setup();
    renderDialog(seedCustomIcon);

    await open(user);
    await user.click(screen.getByRole("button", { name: "Reset to Default" }));
    await user.keyboard("{Escape}");

    expect(discardPrompt()).toBeInTheDocument();
  });

  // Older builds could store the field as an explicit undefined.
  test.each([1, 0.4, undefined])(
    "asks before Escape discards a reset of a saved background opacity of %s",
    async backgroundOpacity => {
      const user = userEvent.setup();
      renderDialog(state =>
        state.addVertexStyle(vertexType, { backgroundOpacity }),
      );

      await open(user);
      await user.click(
        screen.getByRole("button", { name: "Reset to Default" }),
      );
      await user.keyboard("{Escape}");

      expect(discardPrompt()).toBeInTheDocument();
    },
  );

  test("closes without asking after a reset that changes nothing", async () => {
    const user = userEvent.setup();
    renderDialog();

    await open(user);
    await user.click(screen.getByRole("button", { name: "Reset to Default" }));
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(discardPrompt()).toBeNull();
  });

  test("Keep Editing returns focus to where it was", async () => {
    const user = userEvent.setup();
    renderDialog();

    await openDirty(user);
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Keep Editing" }));

    await waitFor(() =>
      expect(
        screen.getByRole("spinbutton", { name: "Border Width" }),
      ).toHaveFocus(),
    );
  });

  test("Keep Editing after an outside click returns focus to the dialog", async () => {
    const user = userEvent.setup();
    renderDialog();

    await openDirty(user);
    // A browser moves focus to the body when the pointer goes down on the overlay.
    (document.activeElement as HTMLElement).blur();
    clickOutside();
    await user.click(
      await screen.findByRole("button", { name: "Keep Editing" }),
    );

    expect(screen.getByRole("dialog")).toHaveAttribute("tabindex", "-1");
    await waitFor(() =>
      expect(screen.getByRole("dialog")).toContainElement(
        document.activeElement as HTMLElement,
      ),
    );
  });

  test("a color button is named by its label and described by its color", async () => {
    const user = userEvent.setup();
    renderDialog();

    await open(user);

    expect(
      screen.getByRole("button", { name: "Border Color" }),
    ).toHaveAccessibleDescription("#128EE5");
  });

  test("closes without asking when nothing changed", async () => {
    const user = userEvent.setup();
    renderDialog();

    await open(user);
    await user.keyboard("{Escape}");

    expect(discardPrompt()).toBeNull();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("Cancel discards without asking", async () => {
    const user = userEvent.setup();
    const { writes } = renderDialog();

    await openDirty(user);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(discardPrompt()).toBeNull();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(writes()).toBe(0);
  });
});

/**
 * BACKWARD COMPATIBILITY — SAVED BACKGROUND OPACITY
 *
 * Older builds stored `backgroundOpacity` per vertex type, a number from 0 to
 * 1 that defaulted to 0.4, and could store it as an explicit `undefined`. The
 * dialog no longer edits it, but Save must keep a stored value, work when it
 * is `undefined`, and Reset to Default must still clear it.
 *
 * DO NOT delete these tests without a migration that drops the field.
 */
describe("backward compatibility: saved background opacity", () => {
  test("Save keeps a saved background opacity", async () => {
    const user = userEvent.setup();
    const { store } = renderDialog(state =>
      state.addVertexStyle(vertexType, { backgroundOpacity: 1 }),
    );

    await open(user);
    const borderWidth = screen.getByRole("spinbutton", {
      name: "Border Width",
    });
    await user.clear(borderWidth);
    await user.type(borderWidth, "3");
    await user.click(screen.getByRole("button", { name: "Save Style" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(store.get(userVertexStylesAtom).get(vertexType)).toStrictEqual({
      type: vertexType,
      backgroundOpacity: 1,
      borderWidth: 3,
    });
  });

  test("Save works for a style stored with an undefined background opacity", async () => {
    const user = userEvent.setup();
    const { store } = renderDialog(state =>
      state.addVertexStyle(vertexType, { backgroundOpacity: undefined }),
    );

    await open(user);
    const borderWidth = screen.getByRole("spinbutton", {
      name: "Border Width",
    });
    await user.clear(borderWidth);
    await user.type(borderWidth, "3");
    await user.click(screen.getByRole("button", { name: "Save Style" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Save leaves the stored value as it was.
    expect(store.get(userVertexStylesAtom).get(vertexType)).toStrictEqual({
      type: vertexType,
      backgroundOpacity: undefined,
      borderWidth: 3,
    });
  });

  test("Reset to Default and Save deletes an entry with a saved background opacity", async () => {
    const user = userEvent.setup();
    const { store, writes } = renderDialog(state =>
      state.addVertexStyle(vertexType, { backgroundOpacity: 1 }),
    );

    await open(user);
    await user.click(screen.getByRole("button", { name: "Reset to Default" }));
    await user.click(screen.getByRole("button", { name: "Save Style" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(writes()).toBe(1);
    expect(store.get(userVertexStylesAtom).get(vertexType)).toBeUndefined();
  });
});
