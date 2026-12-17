// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import cytoscape from "cytoscape";
import { describe, expect, onTestFinished, test, vi } from "vite-plus/test";

import { GraphProvider, useGraphRef } from "./GraphContext";
import { useGraphGlobalActions } from "./useGraphGlobalActions";

function setup(startZoom: number) {
  const cy = cytoscape({ headless: true, minZoom: 0.01, maxZoom: 5 });
  onTestFinished(() => cy.destroy());
  vi.spyOn(cy, "width").mockReturnValue(800);
  vi.spyOn(cy, "height").mockReturnValue(600);
  const animate = vi.spyOn(cy, "animate");

  const { result } = renderHook(
    () => ({ graphRef: useGraphRef(), actions: useGraphGlobalActions() }),
    { wrapper: GraphProvider },
  );
  result.current.graphRef.current = {
    cytoscape: cy,
    runLayout: () => Promise.resolve(),
    cancelLayout: () => {},
  };
  cy.zoom(startZoom);

  return { actions: result.current.actions, animate };
}

describe("useGraphGlobalActions", () => {
  test("zooms in about the viewport center", () => {
    const { actions, animate } = setup(1);

    actions.onZoomIn();

    expect(animate.mock.calls).toStrictEqual([
      [
        expect.objectContaining({
          zoom: { level: 1.5, renderedPosition: { x: 400, y: 300 } },
        }),
      ],
    ]);
  });

  test("zooms out about the viewport center", () => {
    const { actions, animate } = setup(1.5);

    actions.onZoomOut();

    expect(animate.mock.calls).toStrictEqual([
      [
        expect.objectContaining({
          zoom: { level: 1, renderedPosition: { x: 400, y: 300 } },
        }),
      ],
    ]);
  });
});
