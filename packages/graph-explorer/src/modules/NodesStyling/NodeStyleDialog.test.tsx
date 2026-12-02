// @vitest-environment happy-dom
import { act, render, screen, waitFor } from "@testing-library/react";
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
  const [opacity, borderWidth] = screen.getAllByRole("spinbutton");
  await user.clear(opacity);
  await user.type(opacity, "0.75");
  await user.clear(borderWidth);
  await user.type(borderWidth, "3");
  await user.click(screen.getByRole("button", { name: "Border Color" }));
  const hex = screen.getByRole("textbox");
  await user.clear(hex);
  await user.type(hex, "ff0000");
  await act(() => new Promise(resolve => setTimeout(resolve, 200)));
  await user.keyboard("{Escape}");
}

function fileInput() {
  // eslint-disable-next-line testing-library/no-node-access
  return document.querySelector<HTMLInputElement>('input[type="file"]')!;
}

describe("NodeStyleDialog", () => {
  test("writes nothing while editing and once on Save", async () => {
    const user = userEvent.setup();
    const { store, writes } = renderDialog();

    await editSession(user);
    expect(writes()).toBe(0);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(writes()).toBe(1);
    expect(store.get(userVertexStylesAtom).get(vertexType)).toStrictEqual({
      type: vertexType,
      backgroundOpacity: 0.75,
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
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(writes()).toBe(1);
    expect(store.get(userVertexStylesAtom).get(vertexType)).toBeUndefined();
  });

  test("Save is disabled until the draft changes", async () => {
    const user = userEvent.setup();
    renderDialog();

    await open(user);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toHaveAttribute("aria-disabled", "true");

    const [opacity] = screen.getAllByRole("spinbutton");
    await user.clear(opacity);
    await user.type(opacity, "0.75");

    expect(save).toHaveAttribute("aria-disabled", "false");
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
      expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute(
        "aria-disabled",
        "false",
      ),
    );
    expect(writes()).toBe(0);
    await user.click(screen.getByRole("button", { name: "Save" }));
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
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(opacity).toHaveAttribute("aria-invalid", "true"),
    );
    expect(opacity).toHaveAccessibleDescription("Enter an opacity from 0 to 1");
    expect(writes()).toBe(0);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  test("Browse sets the icon in the draft and Save stores it", async () => {
    const user = userEvent.setup();
    const { store, writes } = renderDialog();

    await open(user);
    await user.click(screen.getByRole("button", { name: "Browse" }));
    await user.type(screen.getByPlaceholderText("Search icons..."), "airplay");
    await user.click(screen.getByRole("button", { name: "airplay" }));
    expect(writes()).toBe(0);
    await user.click(screen.getByRole("button", { name: "Save" }));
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
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(store.get(userVertexStylesAtom).get(vertexType)).toStrictEqual({
      type: vertexType,
      shape: "rectangle",
    });
  });
});
