import type cytoscape from "cytoscape";

import { describe, expect, test, vi } from "vite-plus/test";

import { type LayoutName, layoutNames } from "@/core/graphLayout";
import {
  createLayoutTestCytoscape,
  createSeededRandom,
} from "@/utils/testing/layoutTesting";

import type { LayoutOverrides, LayoutRequest } from "./layoutRequest";

import { availableLayoutsConfig } from "../helpers/layoutConfig";
import { computeLayout } from "./computeLayout";
import { createLayoutRequest } from "./layoutRequest";

const NO_FIXED_NODES = new Set<string>();

/** Today's main-thread layout, as the Graph ran it before the worker. */
function layoutOnMainThread(
  cy: cytoscape.Core,
  layoutName: LayoutName,
  overrides: LayoutOverrides,
): Promise<Float64Array> {
  const options: Record<string, unknown> = {
    ...availableLayoutsConfig[layoutName],
    ...overrides,
    animate: false,
  };
  if (layoutName === "F_COSE") {
    options.fixedNodeConstraint = cy
      .nodes("[!__isGroupNode]:locked")
      .map(node => ({ nodeId: node.id(), position: node.position() }));
  }
  vi.spyOn(Math, "random").mockImplementation(createSeededRandom(7));
  return new Promise(resolve => {
    const layout = cy.layout(options as unknown as cytoscape.LayoutOptions);
    layout.one("layoutstop", () => resolve(readPositions(cy)));
    layout.run();
  });
}

function layoutInWorker(request: LayoutRequest): Promise<Float64Array> {
  vi.spyOn(Math, "random").mockImplementation(createSeededRandom(7));
  return computeLayout(request, () => {});
}

function readPositions(cy: cytoscape.Core): Float64Array {
  const nodes = cy.nodes();
  const positions = new Float64Array(2 * nodes.length);
  nodes.forEach((node, i) => {
    positions[2 * i] = node.position().x;
    positions[2 * i + 1] = node.position().y;
  });
  return positions;
}

function roundedOffsets(from: Float64Array, to: Float64Array): number[] {
  return Array.from(to, (v, i) => Math.round((v - from[i]) * 1e6) / 1e6);
}

function alternating(x: number, y: number, count: number): number[] {
  return Array.from({ length: 2 * count }, (_, i) => (i % 2 === 0 ? x : y));
}

function lockedValues(locked: Uint8Array, positions: Float64Array): number[] {
  return Array.from(locked).flatMap((isLocked, i) =>
    isLocked === 1 ? [positions[2 * i], positions[2 * i + 1]] : [],
  );
}

function createRequest(
  cy: cytoscape.Core,
  layoutName: LayoutName,
  overrides: LayoutOverrides = {},
): LayoutRequest {
  return createLayoutRequest(cy, {
    layoutName,
    overrides,
    animate: false,
    fixedNodeIds: NO_FIXED_NODES,
  }).request;
}

describe.each([
  { name: "plain", overrides: {}, lockedEvery: 0, compound: false },
  {
    name: "explicit node dimensions",
    overrides: { nodeDimensionsIncludeLabels: true },
    lockedEvery: 0,
    compound: false,
  },
  { name: "locked nodes", overrides: {}, lockedEvery: 4, compound: false },
  { name: "compound nodes", overrides: {}, lockedEvery: 0, compound: true },
])("computeLayout with $name", ({ overrides, lockedEvery, compound }) => {
  test.each(layoutNames)(
    "%s matches the main-thread layout",
    async layoutName => {
      const mainCy = createLayoutTestCytoscape({ lockedEvery, compound });
      const workerCy = createLayoutTestCytoscape({ lockedEvery, compound });

      const expected = await layoutOnMainThread(mainCy, layoutName, overrides);
      const actual = await layoutInWorker(
        createRequest(workerCy, layoutName, overrides),
      );

      expect(actual).toStrictEqual(expected);
      mainCy.destroy();
      workerCy.destroy();
    },
  );
});

describe("computeLayout", () => {
  test("F_COSE recenters on the request center when no node is locked", async () => {
    const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
    const request = createRequest(cy, "F_COSE");
    if (!request.center) {
      throw new Error("An F_COSE request with no locked node has a center.");
    }
    const moved = {
      ...createRequest(cy, "F_COSE"),
      center: { x: request.center.x + 500, y: request.center.y + 300 },
    };

    const original = await layoutInWorker(request);
    const shifted = await layoutInWorker(moved);

    expect(roundedOffsets(original, shifted)).toStrictEqual(
      alternating(500, 300, 40),
    );
    cy.destroy();
  });

  test("F_COSE leaves locked nodes where they are", async () => {
    const cy = createLayoutTestCytoscape({ lockedEvery: 4, compound: false });
    const request = createRequest(cy, "F_COSE");
    const lockedPositions = lockedValues(request.locked, request.positions);

    const result = await layoutInWorker(request);

    expect(lockedValues(request.locked, result)).toStrictEqual(lockedPositions);
    cy.destroy();
  });

  test("a viewport-dependent layout follows the seeded size", async () => {
    const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
    const small = createRequest(cy, "CONCENTRIC");
    const large = {
      ...createRequest(cy, "CONCENTRIC"),
      viewport: { width: 2000, height: 1000 },
    };

    const smallResult = await layoutInWorker(small);
    const largeResult = await layoutInWorker(large);

    expect(roundedOffsets(smallResult, largeResult)).toStrictEqual(
      alternating(400, 100, 40),
    );
    cy.destroy();
  });

  test("D3 posts positions while it runs", async () => {
    const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
    const { request } = createLayoutRequest(cy, {
      layoutName: "D3",
      overrides: {},
      animate: true,
      fixedNodeIds: NO_FIXED_NODES,
    });
    const onProgress = vi.fn<(positions: Float64Array) => void>();

    const result = await computeLayout(request, onProgress);

    expect({
      progressed: onProgress.mock.calls.length > 0,
      frameLengths: [
        ...new Set(
          onProgress.mock.calls.map(([positions]) => positions.length),
        ),
      ],
      resultLength: result.length,
    }).toStrictEqual({
      progressed: true,
      frameLengths: [80],
      resultLength: 80,
    });
    cy.destroy();
  });

  test("D3 rejects with the reason when its signal aborts while it runs", async () => {
    const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
    const controller = new AbortController();
    const reason = new DOMException("The layout was stopped.", "AbortError");

    const result = computeLayout(
      createRequest(cy, "D3"),
      () => {},
      controller.signal,
    );
    controller.abort(reason);

    await expect(result).rejects.toBe(reason);
    cy.destroy();
  });

  test("D3 stops posting positions once its signal aborts", async () => {
    const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
    const { request } = createLayoutRequest(cy, {
      layoutName: "D3",
      overrides: {},
      animate: true,
      fixedNodeIds: NO_FIXED_NODES,
    });
    const controller = new AbortController();
    // Aborts after the tick returns, as a stop from the user would.
    const onProgress = vi.fn(() => queueMicrotask(() => controller.abort()));

    const result = computeLayout(request, onProgress, controller.signal);
    await result.catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 100));

    expect(onProgress).toHaveBeenCalledOnce();
    cy.destroy();
  });
});
