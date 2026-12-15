// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";
import { z } from "zod";

import { useAppForm } from "./useAppForm";

const countSchema = z.object({ count: z.number({ error: "Enter a number" }) });

function CountForm() {
  const defaultValues: { count: number | undefined } = { count: 5 };
  const form = useAppForm({
    defaultValues,
    validators: { onChange: countSchema },
  });

  return (
    <>
      <form.AppField name="count">
        {field => (
          <field.Wrapper>
            <field.Label>Count</field.Label>
            <field.NumberInput />
            <field.Error />
          </field.Wrapper>
        )}
      </form.AppField>
      <form.Subscribe selector={state => state.values.count}>
        {count => <output aria-label="Count value">{String(count)}</output>}
      </form.Subscribe>
    </>
  );
}

function countInput() {
  return screen.getByRole("spinbutton", { name: "Count" });
}

describe("field.NumberInput", () => {
  test("names the input by its label", () => {
    render(<CountForm />);

    expect(countInput()).toBeInTheDocument();
  });

  test("reports the typed number", async () => {
    const user = userEvent.setup();
    render(<CountForm />);

    await user.clear(countInput());
    await user.type(countInput(), "12");

    expect(screen.getByLabelText("Count value")).toHaveTextContent("12");
  });

  test("reports an empty input as undefined", async () => {
    const user = userEvent.setup();
    render(<CountForm />);

    await user.clear(countInput());

    expect(screen.getByLabelText("Count value")).toHaveTextContent("undefined");
  });

  test("is invalid and described by its error once emptied", async () => {
    const user = userEvent.setup();
    render(<CountForm />);

    await user.clear(countInput());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Enter a number",
    );
    expect(countInput()).toHaveAttribute("aria-invalid", "true");
    expect(countInput()).toHaveAccessibleDescription("Enter a number");
  });
});

function EnabledForm() {
  const form = useAppForm({ defaultValues: { enabled: false } });

  return (
    <>
      <form.AppField name="enabled">
        {field => (
          <field.Wrapper orientation="horizontal">
            <field.Label>Enabled</field.Label>
            <field.Description>Turns it on</field.Description>
            <field.Switch />
          </field.Wrapper>
        )}
      </form.AppField>
      <form.Subscribe selector={state => state.values.enabled}>
        {enabled => (
          <output aria-label="Enabled value">{String(enabled)}</output>
        )}
      </form.Subscribe>
    </>
  );
}

describe("field.Switch", () => {
  test("names the switch by its label", () => {
    render(<EnabledForm />);

    expect(screen.getByRole("switch", { name: "Enabled" })).toBeInTheDocument();
  });

  test("is described by its description", () => {
    render(<EnabledForm />);

    expect(
      screen.getByRole("switch", { name: "Enabled" }),
    ).toHaveAccessibleDescription("Turns it on");
  });

  test("turns the field on and off", async () => {
    const user = userEvent.setup();
    render(<EnabledForm />);
    const toggle = screen.getByRole("switch", { name: "Enabled" });

    await user.click(toggle);
    expect(screen.getByLabelText("Enabled value")).toHaveTextContent("true");
    expect(toggle).toHaveAttribute("data-state", "checked");

    await user.click(toggle);
    expect(screen.getByLabelText("Enabled value")).toHaveTextContent("false");
  });
});
