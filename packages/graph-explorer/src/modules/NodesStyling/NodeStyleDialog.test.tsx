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

/** The label reads "Node Color" or "Resource Color", by the connection's query language. */
const COLOR_LABEL = /^(Node|Resource) Color$/;

async function pickPaletteColor(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await user.click(screen.getByRole("button", { name: COLOR_LABEL }));
  await user.click(screen.getByRole("radio", { name }));
  await waitFor(() => expect(screen.queryByRole("radiogroup")).toBeNull());
}

function previewFill() {
  return screen
    .getByRole("img", { name: "Person symbol" })
    .querySelector("g[fill-opacity]")
    ?.getAttribute("fill");
}

async function editSession(user: ReturnType<typeof userEvent.setup>) {
  await open(user);
  const opacity = screen.getByRole("spinbutton", {
    name: "Background Opacity",
  });
  const borderWidth = screen.getByRole("spinbutton", { name: "Border Width" });
  await user.clear(opacity);
  await user.type(opacity, "0.75");
  await user.clear(borderWidth);
  await user.type(borderWidth, "3");
  await pickPaletteColor(user, "Blue strong");
}

function fileInput() {
  // eslint-disable-next-line testing-library/no-node-access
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
      backgroundOpacity: 0.75,
      borderWidth: 3,
      colorToken: "blue-strong",
      color: "#1d5fa1",
      borderColor: "#1d5fa1",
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

  test("an opacity above 1 shows an error and Save writes nothing", async () => {
    const user = userEvent.setup();
    const { writes } = renderDialog();

    await open(user);
    const opacity = screen.getByRole("spinbutton", {
      name: "Background Opacity",
    });
    await user.clear(opacity);
    await user.type(opacity, "2");
    await user.click(screen.getByRole("button", { name: "Save Style" }));

    await waitFor(() =>
      expect(opacity).toHaveAttribute("aria-invalid", "true"),
    );
    expect(opacity).toHaveAccessibleDescription("Enter an opacity from 0 to 1");
    expect(writes()).toBe(0);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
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
    await user.type(screen.getByPlaceholderText("Search icons..."), "airplay");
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

  test("picking a palette color stores it with its light-theme hex as the fill and border", async () => {
    const user = userEvent.setup();
    const { store, writes } = renderDialog(state =>
      state.addVertexStyle(vertexType, { borderColor: "#00ff00" }),
    );

    await open(user);
    expect(
      screen.queryByRole("button", { name: "Border Color" }),
    ).not.toBeInTheDocument();
    await pickPaletteColor(user, "Blue strong");
    expect(writes()).toBe(0);
    await user.click(screen.getByRole("button", { name: "Save Style" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(store.get(userVertexStylesAtom).get(vertexType)).toStrictEqual({
      type: vertexType,
      colorToken: "blue-strong",
      color: "#1d5fa1",
      borderColor: "#1d5fa1",
    });
  });

  test("the preview draws the picked palette color before Save", async () => {
    const user = userEvent.setup();
    const { writes } = renderDialog(state =>
      state.addVertexStyle(vertexType, { color: "#e66412" }),
    );

    await open(user);
    expect(previewFill()).toBe("#e66412");
    await pickPaletteColor(user, "Teal subtle");

    expect(previewFill()).toBe("#72dac1");
    expect(writes()).toBe(0);
  });

  test("a type with a palette color opens with its swatch checked", async () => {
    const user = userEvent.setup();
    renderDialog(state =>
      state.addVertexStyle(vertexType, {
        colorToken: "pink",
        color: "#d34a9a",
        borderColor: "#d34a9a",
      }),
    );

    await open(user);
    const trigger = screen.getByRole("button", { name: COLOR_LABEL });
    expect(trigger).toHaveAccessibleDescription("Pink");
    await user.click(trigger);

    expect(screen.getByRole("radiogroup", { name: COLOR_LABEL })).toBeVisible();
    expect(screen.getByRole("radio", { name: "Pink" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  test("a type with only a saved hex opens with no swatch checked", async () => {
    const user = userEvent.setup();
    renderDialog(state =>
      state.addVertexStyle(vertexType, { color: "#e66412" }),
    );

    await open(user);
    const trigger = screen.getByRole("button", { name: COLOR_LABEL });
    expect(trigger).toHaveAccessibleDescription("#e66412");
    await user.click(trigger);

    expect(
      screen
        .getAllByRole("radio")
        .filter(radio => radio.getAttribute("aria-checked") === "true"),
    ).toStrictEqual([]);
  });

  test("saving a type with only a saved hex keeps its colors and adds no palette color", async () => {
    const user = userEvent.setup();
    const { store, writes } = renderDialog(state =>
      state.addVertexStyle(vertexType, {
        color: "#e66412",
        borderColor: "#0c4a6e",
      }),
    );

    await open(user);
    await user.click(screen.getByRole("button", { name: "Save Style" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(writes()).toBe(1);
    expect(store.get(userVertexStylesAtom).get(vertexType)).toStrictEqual({
      type: vertexType,
      color: "#e66412",
      borderColor: "#0c4a6e",
    });
  });

  test("Reset to Default clears the palette color and the preview draws the default", async () => {
    const user = userEvent.setup();
    const { store } = renderDialog(state =>
      state.addVertexStyle(vertexType, {
        colorToken: "red",
        color: "#e24947",
        borderColor: "#e24947",
      }),
    );

    await open(user);
    expect(previewFill()).toBe("#e24947");
    await user.click(screen.getByRole("button", { name: "Reset to Default" }));

    expect(previewFill()).toBe("#128EE5");
    expect(
      screen.getByRole("button", { name: COLOR_LABEL }),
    ).toHaveAccessibleDescription("#128EE5");
    await user.click(screen.getByRole("button", { name: "Save Style" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(store.get(userVertexStylesAtom).get(vertexType)).toBeUndefined();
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
});

describe("closing with unsaved changes", () => {
  async function openDirty(user: ReturnType<typeof userEvent.setup>) {
    await open(user);
    const first = screen.getByRole("spinbutton", {
      name: "Background Opacity",
    });
    await user.clear(first);
    await user.type(first, "0.75");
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
      screen.getByRole("spinbutton", { name: "Background Opacity" }),
    ).toHaveValue(0.75);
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

  test("Keep Editing returns focus to where it was", async () => {
    const user = userEvent.setup();
    renderDialog();

    await openDirty(user);
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Keep Editing" }));

    await waitFor(() =>
      expect(
        screen.getByRole("spinbutton", { name: "Background Opacity" }),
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

  test("the color button is named by its label and described by its color", async () => {
    const user = userEvent.setup();
    renderDialog();

    await open(user);

    expect(
      screen.getByRole("button", { name: COLOR_LABEL }),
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
