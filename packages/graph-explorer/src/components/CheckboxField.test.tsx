// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vite-plus/test";

import { CheckboxField } from "./CheckboxField";

function renderField(disabled?: boolean) {
  const onCheckedChange = vi.fn();
  render(
    <CheckboxField
      label="Use AWS IAM authentication"
      description="Signs requests with its own credentials."
      checked={false}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
    />,
  );
  return onCheckedChange;
}

describe("CheckboxField", () => {
  test("is named by its label and described by its description", () => {
    renderField();

    const checkbox = screen.getByRole("checkbox", {
      name: "Use AWS IAM authentication",
    });
    expect(checkbox).toHaveAccessibleDescription(
      "Signs requests with its own credentials.",
    );
  });

  test("checks when its label is clicked", async () => {
    const user = userEvent.setup();
    const onCheckedChange = renderField();

    await user.click(screen.getByText("Use AWS IAM authentication"));

    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  test("ignores a click on its description", async () => {
    const user = userEvent.setup();
    const onCheckedChange = renderField();

    await user.click(
      screen.getByText("Signs requests with its own credentials."),
    );

    expect(onCheckedChange).not.toHaveBeenCalled();
  });

  test("ignores a click on its label while disabled", async () => {
    const user = userEvent.setup();
    const onCheckedChange = renderField(true);

    await user.click(screen.getByText("Use AWS IAM authentication"));

    expect(onCheckedChange).not.toHaveBeenCalled();
  });
});
