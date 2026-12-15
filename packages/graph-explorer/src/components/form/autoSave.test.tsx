// @vitest-environment happy-dom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vite-plus/test";
import { z } from "zod";

import { useAutoSaveListeners } from "./autoSave";
import { useAppForm } from "./useAppForm";

const nameSchema = z.object({ name: z.string().min(1, "Enter a name") });

function NameForm({
  onSubmit,
}: {
  onSubmit: (value: { name: string }) => void;
}) {
  const autoSave = useAutoSaveListeners(150);
  const form = useAppForm({
    defaultValues: { name: "Ada" },
    validators: { onChange: nameSchema },
    listeners: autoSave,
    onSubmit: ({ value }) => onSubmit(nameSchema.parse(value)),
  });

  return (
    <form.AppField name="name">
      {field => (
        <field.Wrapper>
          <field.Label>Name</field.Label>
          <field.TextArea />
        </field.Wrapper>
      )}
    </form.AppField>
  );
}

const nameAndNicknameSchema = z.object({
  name: z.string().min(1, "Enter a name"),
  nickname: z.string().min(1, "Enter a nickname"),
});

function NameAndNicknameForm({
  onSubmit,
}: {
  onSubmit: (value: { name: string; nickname: string }) => void;
}) {
  const autoSave = useAutoSaveListeners(150);
  const form = useAppForm({
    defaultValues: { name: "Ada", nickname: "" },
    validators: { onChange: nameAndNicknameSchema },
    listeners: autoSave,
    onSubmit: ({ value }) => onSubmit(nameAndNicknameSchema.parse(value)),
  });

  return (
    <>
      <form.AppField name="name">
        {field => (
          <field.Wrapper>
            <field.Label>Name</field.Label>
            <field.TextArea />
            <field.Error />
          </field.Wrapper>
        )}
      </form.AppField>
      <form.AppField name="nickname">
        {field => (
          <field.Wrapper>
            <field.Label>Nickname</field.Label>
            <field.TextArea />
            <field.Error />
          </field.Wrapper>
        )}
      </form.AppField>
    </>
  );
}

function nameInput() {
  return screen.getByRole("textbox", { name: "Name" });
}

async function waitOutDebounce() {
  await act(() => vi.advanceTimersByTimeAsync(150));
}

describe("useAutoSaveListeners", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("submits a valid change once the debounce passes", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onSubmit = vi.fn();
    render(<NameForm onSubmit={onSubmit} />);

    await user.type(nameInput(), "!");
    expect(onSubmit).not.toHaveBeenCalled();

    await waitOutDebounce();
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit).toHaveBeenCalledWith({ name: "Ada!" });
  });

  test("never submits an invalid change", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onSubmit = vi.fn();
    render(<NameForm onSubmit={onSubmit} />);

    await user.clear(nameInput());
    await waitOutDebounce();

    expect(onSubmit).not.toHaveBeenCalled();
  });

  test("submits the change that fixes an invalid value", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onSubmit = vi.fn();
    render(<NameForm onSubmit={onSubmit} />);

    await user.clear(nameInput());
    await waitOutDebounce();
    await user.type(nameInput(), "B");
    await waitOutDebounce();

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit).toHaveBeenCalledWith({ name: "B" });
  });

  test("leaves the errors of a field the user has not edited hidden", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onSubmit = vi.fn();
    render(<NameAndNicknameForm onSubmit={onSubmit} />);

    await user.type(nameInput(), "!");
    await waitOutDebounce();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByRole("textbox", { name: "Nickname" }),
    ).not.toHaveAttribute("aria-invalid", "true");
  });

  test("submits a valid change still waiting on the debounce when the form unmounts", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onSubmit = vi.fn();
    const { unmount } = render(<NameForm onSubmit={onSubmit} />);

    await user.type(nameInput(), "!");
    unmount();

    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit).toHaveBeenCalledWith({ name: "Ada!" });
  });

  test("never submits an invalid change when the form unmounts", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onSubmit = vi.fn();
    const { unmount } = render(<NameForm onSubmit={onSubmit} />);

    await user.clear(nameInput());
    unmount();
    await waitOutDebounce();

    expect(onSubmit).not.toHaveBeenCalled();
  });

  test("never submits an unchanged form when it unmounts", async () => {
    const onSubmit = vi.fn();
    const { unmount } = render(<NameForm onSubmit={onSubmit} />);

    unmount();
    await waitOutDebounce();

    expect(onSubmit).not.toHaveBeenCalled();
  });
});
