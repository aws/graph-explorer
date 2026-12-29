// @vitest-environment happy-dom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { toast } from "sonner";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";

import { Dialog, DialogContent, DialogTitle } from "./Dialog";
import { Toaster } from "./Toaster";
import { TooltipProvider } from "./Tooltip";

// The real toaster, so a toast renders where the app renders it.
vi.unmock("sonner");

function OpenDialog() {
  const [open, setOpen] = useState(true);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Add connection</DialogTitle>
      </DialogContent>
    </Dialog>
  );
}

afterEach(() => {
  toast.dismiss();
});

describe("DialogContent", () => {
  test("dismissing a toast keeps the dialog open", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <OpenDialog />
        <Toaster />
      </TooltipProvider>,
    );

    act(() => {
      toast.error("Invalid connection file");
    });
    await user.click(
      await screen.findByRole("button", { name: "Close toast", hidden: true }),
    );

    expect(
      screen.getByRole("dialog", { name: "Add connection" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByText("Invalid connection file"),
      ).not.toBeInTheDocument(),
    );
  });
});
