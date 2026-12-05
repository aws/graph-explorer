// @vitest-environment happy-dom

import type { PropsWithChildren } from "react";

import { QueryClient } from "@tanstack/react-query";
import { render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vite-plus/test";

import { getAppStore, useHighlightOnExpand } from "@/core";
import { createRandomGraphViewLayout, DbState } from "@/utils/testing";
import { TestProvider } from "@/utils/testing/renderHookWithJotai";

import { HighlightOnExpandSetting } from "./HighlightOnExpandSetting";

function renderSetting(highlightOnExpand: boolean | undefined) {
  const store = getAppStore();
  new DbState()
    .withGraphViewLayout({
      ...createRandomGraphViewLayout(),
      highlightOnExpand,
    })
    .applyTo(store);
  const client = new QueryClient();
  function Wrapper({ children }: PropsWithChildren) {
    return (
      <TestProvider store={store} client={client}>
        {children}
      </TestProvider>
    );
  }
  render(<HighlightOnExpandSetting />, { wrapper: Wrapper });
  return {
    readPreference: () =>
      renderHook(() => useHighlightOnExpand(), { wrapper: Wrapper }).result
        .current[0],
  };
}

function highlightSwitch() {
  return screen.getByRole("switch", { name: /Highlight on expand/ });
}

describe("HighlightOnExpandSetting", () => {
  it("is on by default", () => {
    renderSetting(undefined);

    expect(highlightSwitch()).toBeChecked();
  });

  it("turns the preference off when clicked", async () => {
    const { readPreference } = renderSetting(undefined);

    await userEvent.click(highlightSwitch());

    expect(highlightSwitch()).not.toBeChecked();
    expect(readPreference()).toBe(false);
  });

  it("starts off when stored off", () => {
    renderSetting(false);

    expect(highlightSwitch()).not.toBeChecked();
  });
});
