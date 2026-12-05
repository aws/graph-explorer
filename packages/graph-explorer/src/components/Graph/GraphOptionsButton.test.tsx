// @vitest-environment happy-dom

import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vite-plus/test";

import { TooltipProvider } from "@/components";

import { GraphOptionsButton } from "./GraphOptionsButton";

// The button's tooltip requires a TooltipProvider ancestor, which the app supplies globally.
function renderButton(children?: ReactNode) {
  return render(<GraphOptionsButton>{children}</GraphOptionsButton>, {
    wrapper: TooltipProvider,
  });
}

describe("GraphOptionsButton", () => {
  it("opens a popover with the options it holds", async () => {
    renderButton(<p>A graph option</p>);
    expect(screen.queryByText("A graph option")).not.toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "Graph options" }),
    );

    expect(screen.getByText("A graph option")).toBeInTheDocument();
  });

  it("says when the view has no options", async () => {
    renderButton();

    await userEvent.click(
      screen.getByRole("button", { name: "Graph options" }),
    );

    expect(screen.getByText("No options for this view.")).toBeInTheDocument();
  });
});
