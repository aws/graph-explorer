// @vitest-environment happy-dom

import { act } from "react";
import { describe, expect, it } from "vite-plus/test";

import type { SchemaViewLayout } from "@/core/StateProvider/schemaViewLayoutDefaults";

import { getAppStore } from "@/core";
import { DEFAULT_SIDEBAR_WIDTH } from "@/core/StateProvider/graphViewLayoutDefaults";
import { schemaViewLayoutAtom } from "@/core/StateProvider/storageAtoms";
import { DbState, renderHookWithState } from "@/utils/testing";

import { useSchemaViewMinimap, useSchemaViewSidebar } from "./schemaViewLayout";

const baseLayout: SchemaViewLayout = {
  activeSidebarItem: "details",
  sidebar: { width: DEFAULT_SIDEBAR_WIDTH },
  layoutAlgorithm: "F_COSE",
};

/** Seeds a schema view layout, overriding only the fields a test pins. */
function stateWithLayout(overrides: Partial<SchemaViewLayout> = {}) {
  return new DbState().withSchemaViewLayout({ ...baseLayout, ...overrides });
}

describe("useSchemaViewSidebar", () => {
  it("should reflect the seeded active tab and width", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout(),
    );

    expect(result.current.isSidebarOpen).toBe(true);
    expect(result.current.activeSidebarItem).toBe("details");
    expect(result.current.sidebarWidth).toBe(DEFAULT_SIDEBAR_WIDTH);
  });

  it("should toggle to a different tab", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout(),
    );

    act(() => result.current.toggleSidebar("styles"));

    expect(result.current.activeSidebarItem).toBe("styles");
    expect(result.current.isSidebarOpen).toBe(true);
  });

  it("should close the sidebar when toggling the active tab", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout(),
    );

    act(() => result.current.toggleSidebar("details"));

    expect(result.current.activeSidebarItem).toBeNull();
    expect(result.current.isSidebarOpen).toBe(false);
  });

  it("should open the sidebar when toggling from closed state", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout({ activeSidebarItem: null }),
    );

    act(() => result.current.toggleSidebar("styles"));

    expect(result.current.activeSidebarItem).toBe("styles");
    expect(result.current.isSidebarOpen).toBe(true);
  });

  it("should close the sidebar with closeSidebar", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout(),
    );

    act(() => result.current.closeSidebar());

    expect(result.current.isSidebarOpen).toBe(false);
    expect(result.current.activeSidebarItem).toBeNull();
  });

  it("should persist sidebar width changes", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout(),
    );

    act(() => result.current.setSidebarWidth(50));
    expect(result.current.sidebarWidth).toBe(DEFAULT_SIDEBAR_WIDTH + 50);

    act(() => result.current.setSidebarWidth(-100));
    expect(result.current.sidebarWidth).toBe(DEFAULT_SIDEBAR_WIDTH - 50);
  });

  it("should auto-open details tab when enabled and selection changes", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout({
        activeSidebarItem: "styles",
        detailsAutoOpenOnSelection: true,
      }),
    );

    act(() => result.current.autoOpenDetails());

    expect(result.current.activeSidebarItem).toBe("details");
  });

  it("should not auto-open details when disabled", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout({
        activeSidebarItem: "styles",
        detailsAutoOpenOnSelection: false,
      }),
    );

    act(() => result.current.autoOpenDetails());

    expect(result.current.activeSidebarItem).toBe("styles");
  });

  it("should auto-open details when detailsAutoOpenOnSelection is undefined (legacy data)", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout({ activeSidebarItem: "styles" }),
    );

    act(() => result.current.autoOpenDetails());

    expect(result.current.activeSidebarItem).toBe("details");
  });

  it("should open a closed sidebar to details when auto-open is enabled", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout({
        activeSidebarItem: null,
        detailsAutoOpenOnSelection: true,
      }),
    );

    act(() => result.current.autoOpenDetails());

    expect(result.current.activeSidebarItem).toBe("details");
    expect(result.current.isSidebarOpen).toBe(true);
  });

  it("should toggle detailsAutoOpenOnSelection from true to false", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout({ detailsAutoOpenOnSelection: true }),
    );

    expect(result.current.detailsAutoOpenOnSelection).toBe(true);

    act(() => result.current.toggleDetailsAutoOpen());

    expect(result.current.detailsAutoOpenOnSelection).toBe(false);
  });

  it("should toggle detailsAutoOpenOnSelection from false to true", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout({ detailsAutoOpenOnSelection: false }),
    );

    act(() => result.current.toggleDetailsAutoOpen());

    expect(result.current.detailsAutoOpenOnSelection).toBe(true);
  });

  it("should toggle detailsAutoOpenOnSelection from undefined (enabled) to false", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewSidebar(),
      stateWithLayout(),
    );

    // The button shows enabled (undefined reads as `?? true`), so toggling
    // must turn it off, not flip `!undefined` to true.
    act(() => result.current.toggleDetailsAutoOpen());

    expect(result.current.detailsAutoOpenOnSelection).toBe(false);
  });
});

describe("useSchemaViewMinimap", () => {
  it("is shown when the stored layout has no value (older data)", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewMinimap(),
      stateWithLayout(),
    );

    expect(result.current[0]).toBe(true);
  });

  it("is hidden when stored hidden", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewMinimap(),
      stateWithLayout({ showMinimap: false }),
    );

    expect(result.current[0]).toBe(false);
  });

  it("stores what it sets in the Schema View Layout", () => {
    const { result } = renderHookWithState(
      () => useSchemaViewMinimap(),
      stateWithLayout(),
    );

    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
    expect(getAppStore().get(schemaViewLayoutAtom)).toStrictEqual({
      ...baseLayout,
      showMinimap: false,
    });

    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
  });
});
