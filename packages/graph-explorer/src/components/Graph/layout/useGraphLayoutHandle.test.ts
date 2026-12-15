// @vitest-environment happy-dom
import type cytoscape from "cytoscape";

import { toast } from "sonner";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";

import { isCancellationError } from "@/utils/isCancellationError";
import { renderHookWithState } from "@/utils/testing";
import {
  createFakeLayoutTransport,
  createLayoutTestCytoscape,
  type FakeLayoutTransport,
  lastCommand,
} from "@/utils/testing/layoutTesting";

import type { LayoutOverrides } from "./layoutRequest";
import type { LayoutPhase } from "./LayoutRunner";

import { LayoutError } from "./LayoutError";
import { LayoutRunner } from "./LayoutRunner";
import { useGraphLayoutHandle } from "./useGraphLayoutHandle";

const graphs: cytoscape.Core[] = [];

afterEach(() => {
  graphs.splice(0).forEach(cy => cy.destroy());
});

function setup({
  onLayoutError,
  additionalLayoutsConfig = {},
  useAnimation = true,
  onPhaseChange = () => {},
}: {
  onLayoutError?: (error: LayoutError) => void;
  additionalLayoutsConfig?: { [layoutName: string]: LayoutOverrides };
  useAnimation?: boolean;
  onPhaseChange?: (phase: LayoutPhase) => void;
} = {}) {
  const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
  graphs.push(cy);
  const { createTransport, transports } = createFakeLayoutTransport();
  const runner = new LayoutRunner({ cy, createTransport, onPhaseChange });
  const { result } = renderHookWithState(() =>
    useGraphLayoutHandle({
      runner,
      layout: "DAGRE_TB",
      additionalLayoutsConfig,
      useAnimation,
      onLayoutError,
    }),
  );
  return { cy, runner, handle: result.current, transports };
}

/** Answers the latest run, moving node 1 to `target` and leaving the rest where they are. */
function finishRun(
  transports: FakeLayoutTransport[],
  cy: cytoscape.Core,
  target: cytoscape.Position,
) {
  const [transport] = transports;
  const positions = new Float64Array(2 * cy.nodes().length);
  cy.nodes().forEach((node, i) => {
    const { x, y } = i === 1 ? target : node.position();
    positions[2 * i] = x;
    positions[2 * i + 1] = y;
  });
  transport.handlers.onEvent({
    type: "done",
    runId: lastCommand(transport).runId,
    positions,
  });
}

function failRun(transports: FakeLayoutTransport[]) {
  const [transport] = transports;
  transport.handlers.onEvent({
    type: "error",
    runId: lastCommand(transport).runId,
    kind: "failed",
    message: "boom",
  });
}

describe("useGraphLayoutHandle", () => {
  test("re-runs the selected layout over every node", async () => {
    const { cy, runner, handle, transports } = setup({
      additionalLayoutsConfig: { DAGRE_TB: { padding: 70 } },
    });
    const placed = runner.run({
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: new Set<string>(),
    });
    const [transport] = transports;
    transport.handlers.onEvent({
      type: "done",
      runId: lastCommand(transport).runId,
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await placed;

    void handle.runLayout();
    const { layoutName, overrides, locked } = lastCommand(transport).request;

    expect({
      placed: runner.placed?.nodeIds.size,
      layoutName,
      overrides,
      locked,
    }).toStrictEqual({
      placed: 40,
      layoutName: "DAGRE_TB",
      overrides: { padding: 70 },
      locked: new Uint8Array(40),
    });
  });

  test("re-runs with animation when the graph animates", async () => {
    const { cy, handle, transports } = setup({ useAnimation: true });
    const start = { ...cy.nodes()[1].position() };
    const target = { x: start.x + 1000, y: start.y };

    const run = handle.runLayout();
    finishRun(transports, cy, target);

    await vi.waitFor(() => {
      const { x } = cy.nodes()[1].position();
      expect(x).toBeGreaterThan(start.x);
      expect(x).toBeLessThan(target.x);
    });
    await run;
  });

  test("re-runs without animation when the graph doesn't animate", async () => {
    const { cy, handle, transports } = setup({ useAnimation: false });
    const start = { ...cy.nodes()[1].position() };
    const target = { x: start.x + 1000, y: start.y };

    const run = handle.runLayout();
    finishRun(transports, cy, target);
    // An animated run would still be part way through its tween.
    await new Promise(resolve => setTimeout(resolve, 50));
    const shortlyAfter = { ...cy.nodes()[1].position() };
    await run;

    expect(shortlyAfter).toStrictEqual(target);
  });

  test("sends a failed run to onLayoutError and resolves", async () => {
    const onLayoutError = vi.fn();
    const { handle, transports } = setup({ onLayoutError });

    const run = handle.runLayout();
    failRun(transports);
    const result = await run;

    expect({
      result,
      reported: onLayoutError.mock.calls,
      toasts: vi.mocked(toast.error).mock.calls,
    }).toStrictEqual({
      result: undefined,
      reported: [[new LayoutError("boom")]],
      toasts: [],
    });
  });

  test("shows a toast for a failed run when no error handler is given", async () => {
    const { handle, transports } = setup();

    const run = handle.runLayout();
    failRun(transports);
    const result = await run;

    expect({
      result,
      toasts: vi.mocked(toast.error).mock.calls,
    }).toStrictEqual({
      result: undefined,
      toasts: [
        [
          "Layout failed",
          {
            id: "layout-failed",
            description:
              "Graph Explorer couldn't arrange the graph with this layout. Try a different layout.",
          },
        ],
      ],
    });
  });

  test("resolves a stopped run and reports nothing", async () => {
    const onLayoutError = vi.fn();
    const { handle } = setup({ onLayoutError });

    const run = handle.runLayout();
    handle.cancelLayout();
    const result = await run;

    expect({
      result,
      reported: onLayoutError.mock.calls,
      toasts: vi.mocked(toast.error).mock.calls,
    }).toStrictEqual({ result: undefined, reported: [], toasts: [] });
  });

  test("stops the active run after a newer run is rejected", async () => {
    const phases: LayoutPhase[] = [];
    const onLayoutError = vi.fn();
    const { runner, handle, transports } = setup({
      onLayoutError,
      additionalLayoutsConfig: {
        DAGRE_TB: { transform: (_node, position) => position },
      },
      onPhaseChange: phase => phases.push(phase),
    });

    const active = runner.run({
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: new Set<string>(),
    });
    await handle.runLayout();
    handle.cancelLayout();
    const outcome = await Promise.race([
      active.catch((error: unknown) => error),
      new Promise(resolve => setTimeout(() => resolve("still running"), 0)),
    ]);

    expect({
      rejected: onLayoutError.mock.calls,
      stopped: isCancellationError(outcome),
      terminated: transports[0].terminated,
      phases,
    }).toStrictEqual({
      rejected: [
        [
          new LayoutError(
            "The transform option for the DAGRE_TB layout is a function. Layouts run in a worker, so additionalLayoutsConfig can hold only data.",
          ),
        ],
      ],
      stopped: true,
      terminated: true,
      phases: ["computing", "idle"],
    });
  });
});
