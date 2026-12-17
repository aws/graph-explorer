// @vitest-environment happy-dom
import type cytoscape from "cytoscape";

import { renderHook } from "@testing-library/react";
import { describe, expect, test, vi } from "vite-plus/test";

import type { CytoscapeType } from "../Graph.model";

import useInitCytoscape, {
  type UseInitCytoscapeProps,
} from "./useInitCytoscape";

const CONFIG: Omit<UseInitCytoscapeProps, "wrapper"> = {
  zoom: 1,
  minZoom: 0.01,
  maxZoom: 5,
  boxSelectionEnabled: true,
  autounselectify: false,
  autolock: false,
  autoungrabify: false,
  selectionType: "single",
  userPanningEnabled: true,
  userZoomingEnabled: true,
};

function readConfig(cy: CytoscapeType) {
  return {
    zoom: cy.zoom(),
    minZoom: cy.minZoom(),
    maxZoom: cy.maxZoom(),
    boxSelectionEnabled: cy.boxSelectionEnabled(),
    autounselectify: cy.autounselectify(),
    autolock: cy.autolock(),
    autoungrabify: cy.autoungrabify(),
    selectionType: cy.selectionType(),
    userPanningEnabled: cy.userPanningEnabled(),
    userZoomingEnabled: cy.userZoomingEnabled(),
  };
}

// Cytoscape's renderer needs a 2D canvas context, which happy-dom doesn't have, so the instance runs headless.
vi.mock("cytoscape", async importOriginal => {
  const actual = await importOriginal<{ default: typeof cytoscape }>();
  return {
    default: (options: cytoscape.CytoscapeOptions) =>
      actual.default({ ...options, container: undefined, headless: true }),
  };
});

describe("useInitCytoscape", () => {
  test("builds Cytoscape with the config", () => {
    const wrapper = document.createElement("div");

    const { result } = renderHook(() =>
      useInitCytoscape({ wrapper, ...CONFIG }),
    );

    expect(readConfig(result.current!)).toStrictEqual(CONFIG);
  });

  test("builds a new Cytoscape with the new values when the config changes", () => {
    const wrapper = document.createElement("div");
    let config = CONFIG;
    const { result, rerender } = renderHook(() =>
      useInitCytoscape({ wrapper, ...config }),
    );
    const first = result.current;

    config = {
      ...CONFIG,
      zoom: 2,
      maxZoom: 4,
      boxSelectionEnabled: false,
      autounselectify: true,
      autolock: true,
      autoungrabify: true,
      selectionType: "additive",
      userPanningEnabled: false,
      userZoomingEnabled: false,
    };
    rerender();

    expect({
      rebuilt: result.current !== first,
      config: readConfig(result.current!),
    }).toStrictEqual({
      rebuilt: true,
      config: {
        zoom: 2,
        minZoom: 0.01,
        maxZoom: 4,
        boxSelectionEnabled: false,
        autounselectify: true,
        autolock: true,
        autoungrabify: true,
        selectionType: "additive",
        userPanningEnabled: false,
        userZoomingEnabled: false,
      },
    });
  });

  test.each([
    { zoom: 0.5, expected: 1 },
    { zoom: 9, expected: 5 },
  ])(
    "starts a zoom of $zoom at $expected, inside the bounds",
    ({ zoom, expected }) => {
      const wrapper = document.createElement("div");

      const { result } = renderHook(() =>
        useInitCytoscape({ wrapper, ...CONFIG, zoom, minZoom: 1, maxZoom: 5 }),
      );

      expect(result.current?.zoom()).toBe(expected);
    },
  );
});
