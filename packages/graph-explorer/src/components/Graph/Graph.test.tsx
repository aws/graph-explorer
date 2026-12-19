// @vitest-environment happy-dom
import type cytoscape from "cytoscape";

import { act, render } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";

import type { BadgeRenderer } from "./canvas/canvasBadges";

import { stubBadgeLayer } from "./canvas/testing";
import { Graph } from "./Graph";
import { GraphProvider } from "./GraphContext";

const instances = vi.hoisted((): cytoscape.Core[] => []);

// Cytoscape's renderer needs a 2D canvas context, which happy-dom doesn't have, so each instance runs headless with a stand-in badge layer.
vi.mock("cytoscape", async importOriginal => {
  const actual = await importOriginal<{ default: typeof cytoscape }>();
  const build = (options: cytoscape.CytoscapeOptions | string) => {
    // `cytoscape("core", name, plugin)` registers a plugin; the stand-in layer replaces `cytoscape-canvas`.
    if (typeof options === "string") {
      return;
    }
    const cy = actual.default({
      ...options,
      container: undefined,
      headless: true,
      styleEnabled: true,
    });
    stubBadgeLayer(cy);
    instances.push(cy);
    return cy;
  };
  // Keeps `cytoscape.use`, which plugins call to register themselves.
  return { default: Object.assign(build, actual.default) };
});

vi.mock("./layout/layoutTransport", () => ({
  createWorkerTransport: () => ({ post: () => {}, terminate: () => {} }),
}));

test("draws the first badges with the graph's styles", async () => {
  const widths: number[] = [];
  const getNodeBadges: BadgeRenderer = (_data, boundingBox) => {
    widths.push(boundingBox.width);
    return [];
  };

  render(
    <GraphProvider>
      <Graph
        nodes={[{ data: { id: "a" } }]}
        edges={[]}
        getNodeBadges={getNodeBadges}
        styles={{ node: { width: 50, height: 50 } }}
      />
    </GraphProvider>,
  );
  await act(async () => {});
  const firstDraw = widths.splice(0);
  instances.at(-1)?.emit("render");

  expect({ firstDraw, redraw: widths }).toStrictEqual({
    firstDraw: widths,
    redraw: [53],
  });
});

test("starts the zoom inside the zoom bounds", async () => {
  render(
    <GraphProvider>
      <Graph nodes={[{ data: { id: "a" } }]} edges={[]} minZoom={2} />
    </GraphProvider>,
  );
  await act(async () => {});

  const cy = instances.at(-1);
  expect({ zoom: cy?.zoom(), minZoom: cy?.minZoom() }).toStrictEqual({
    zoom: 2,
    minZoom: 2,
  });
});
