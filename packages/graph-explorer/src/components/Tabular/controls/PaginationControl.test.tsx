// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vite-plus/test";

import { TooltipProvider } from "@/components";

import { PaginationControl } from "./PaginationControl";

function renderPaginationControl(pageIndex: number) {
  const onPageIndexChange = vi.fn();
  render(
    <TooltipProvider>
      <PaginationControl
        totalRows={50}
        pageIndex={pageIndex}
        pageSize={10}
        onPageIndexChange={onPageIndexChange}
        onPageSizeChange={vi.fn()}
      />
    </TooltipProvider>,
  );
  return onPageIndexChange;
}

describe("PaginationControl", () => {
  test.each([
    ["First page", 0],
    ["Previous page", 1],
    ["Next page", 3],
    ["Last page", 4],
  ])("goes to the page for the %s button", async (name, expected) => {
    const user = userEvent.setup();
    const onPageIndexChange = renderPaginationControl(2);

    await user.click(screen.getByRole("button", { name }));

    expect(onPageIndexChange).toHaveBeenCalledWith(expected);
  });

  test("disables the first and previous page buttons on the first page", () => {
    renderPaginationControl(0);

    expect(screen.getByRole("button", { name: "First page" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Previous page" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next page" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Last page" })).toBeEnabled();
  });

  test("disables the next and last page buttons on the last page", () => {
    renderPaginationControl(4);

    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Last page" })).toBeDisabled();
  });
});
