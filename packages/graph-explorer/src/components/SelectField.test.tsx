// @vitest-environment happy-dom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";

import SelectField from "./SelectField";
import { TooltipProvider } from "./Tooltip";

const options = [
  { label: "Gremlin", value: "gremlin" },
  { label: "SPARQL", value: "sparql" },
];

describe("SelectField", () => {
  test.each(["top", "inner"] as const)(
    "names and disables the trigger with the %s label placement",
    labelPlacement => {
      render(
        <SelectField
          aria-label="Query Language"
          labelPlacement={labelPlacement}
          options={options}
          value="sparql"
          onValueChange={() => {}}
          disabled
        />,
      );

      const trigger = screen.getByRole("combobox", { name: "Query Language" });
      expect(trigger).toHaveTextContent("SPARQL");
      expect(trigger).toBeDisabled();
    },
  );
});

describe("SelectField with shortened IRI labels", () => {
  const iriOptions = [
    {
      label: "ont:name",
      labelIri: "http://example.org/ont#name",
      value: "http://example.org/ont#name",
    },
    { label: "ont:age", value: "ont:age" },
  ];

  function renderSelect(value: string) {
    render(
      <TooltipProvider>
        <SelectField
          aria-label="Display Name"
          options={iriOptions}
          value={value}
          onValueChange={() => {}}
        />
      </TooltipProvider>,
    );
    return screen.getByRole("combobox", { name: "Display Name" });
  }

  test("shows the full IRI when the selected value is hovered", async () => {
    const user = userEvent.setup();
    const trigger = renderSelect("http://example.org/ont#name");

    await user.hover(within(trigger).getByText("ont:name"));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "http://example.org/ont#name",
    );
  });

  test("shows the full IRI when a shortened option is hovered", async () => {
    const user = userEvent.setup();
    const trigger = renderSelect("ont:age");

    await user.click(trigger);
    const option = await screen.findByRole("option", { name: "ont:name" });
    await user.hover(within(option).getByText("ont:name"));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "http://example.org/ont#name",
    );
  });

  test("shows no tooltip for a value shown as written", async () => {
    const user = userEvent.setup();
    const trigger = renderSelect("ont:age");

    // A name shown as written keeps pointer events off, so the pointer lands on the trigger
    await user.hover(trigger);

    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
