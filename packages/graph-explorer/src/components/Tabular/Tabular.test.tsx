// @vitest-environment happy-dom
import {
  fireEvent,
  render as renderWithoutTooltips,
  screen,
} from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { describe, expect, test, vi } from "vite-plus/test";

import { TooltipProvider } from "@/components";

import type { TabularInstance } from "./helpers/tableInstanceToTabularInstance";

import { Tabular } from "./Tabular";

type Row = { name: string };

// The pagination buttons have tooltips, which need a provider, as the app has.
function render(ui: ReactNode) {
  return renderWithoutTooltips(ui, { wrapper: TooltipProvider });
}

const COLUMNS = [{ id: "name", accessor: "name" as const, label: "Name" }];
const TWO_ROWS: Row[] = [{ name: "b" }, { name: "a" }];
const THREE_ROWS: Row[] = [...TWO_ROWS, { name: "c" }];

/** Stores the table handle in state, as callers that render external controls do. */
function Parent({ data = TWO_ROWS }: { data?: Row[] }) {
  // Uncompiled, so every render hands Tabular new props, as a parent passing a fresh closure does.
  "use no memo";

  const [instance, setInstance] = useState<TabularInstance<Row> | null>(null);

  return (
    <>
      <div data-testid="sorts">{JSON.stringify(instance?.sorts ?? null)}</div>
      <div data-testid="row-count">{instance?.rows.length}</div>
      <button onClick={() => instance?.setSort([{ id: "name" }])}>sort</button>
      <Tabular ref={setInstance} data={data} columns={COLUMNS}>
        <span>rows</span>
      </Tabular>
    </>
  );
}

describe("Tabular", () => {
  test("renders a parent that stores its handle in state", () => {
    render(<Parent />);

    expect(screen.getByTestId("sorts")).toHaveTextContent("[]");
  });

  test("gives the parent a new handle when the table state changes", () => {
    render(<Parent />);

    fireEvent.click(screen.getByRole("button", { name: "sort" }));

    expect(screen.getByTestId("sorts")).toHaveTextContent('[{"id":"name"}]');
  });

  test("renders the rows in their new order after a sort", () => {
    render(<Parent />);

    fireEvent.click(screen.getByRole("button", { name: "sort" }));

    expect(
      screen.getAllByRole("cell").map(cell => cell.textContent),
    ).toStrictEqual(["a", "b"]);
  });

  test("gives the parent a new handle when the data changes", () => {
    const { rerender } = render(<Parent />);

    rerender(<Parent data={THREE_ROWS} />);

    expect(screen.getByTestId("row-count")).toHaveTextContent("3");
  });

  test("passes a row click to an external row selection handler", () => {
    const toggleRowSelected = vi.fn();
    render(
      <Tabular
        data={TWO_ROWS}
        columns={COLUMNS}
        rowSelectionMode="row"
        selectedRowIds={{}}
        toggleRowSelected={toggleRowSelected}
      />,
    );

    fireEvent.click(screen.getByRole("cell", { name: "b" }));

    expect(toggleRowSelected).toHaveBeenCalledWith("0", undefined);
  });
});
