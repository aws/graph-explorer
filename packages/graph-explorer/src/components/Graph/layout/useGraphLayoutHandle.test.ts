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
      placed: runner.placedNodeIds.size,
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

  test.each([true, false])(
    "re-runs with animation only when the graph animates (%s)",
    useAnimation => {
      const { runner, handle } = setup({ useAnimation });
      const run = vi.spyOn(runner, "run");

      void handle.runLayout().catch(() => {});

      expect(run.mock.calls.map(([options]) => options.animate)).toStrictEqual([
        useAnimation,
      ]);
    },
  );

  test("rejects a failed run and sends it to onLayoutError", async () => {
    const onLayoutError = vi.fn();
    const { handle, transports } = setup({ onLayoutError });

    const run = handle.runLayout();
    failRun(transports);
    const error = await run.catch((error: unknown) => error);

    expect({
      error,
      reported: onLayoutError.mock.calls,
      toasts: vi.mocked(toast.error).mock.calls,
    }).toStrictEqual({
      error: new LayoutError("boom"),
      reported: [[new LayoutError("boom")]],
      toasts: [],
    });
  });

  test("shows a toast for a failed run when no error handler is given", async () => {
    const { handle, transports } = setup();

    const run = handle.runLayout();
    failRun(transports);
    const error = await run.catch((error: unknown) => error);

    expect({
      error,
      toasts: vi.mocked(toast.error).mock.calls,
    }).toStrictEqual({
      error: new LayoutError("boom"),
      toasts: [
        [
          "Layout failed",
          {
            id: "layout-failed",
            description:
              "Graph Explorer couldn't arrange the graph. Reload the page and try again.",
          },
        ],
      ],
    });
  });

  test("rejects a stopped run as an abort and reports nothing", async () => {
    const onLayoutError = vi.fn();
    const { handle } = setup({ onLayoutError });

    const run = handle.runLayout();
    handle.cancelLayout();
    const error = await run.catch((error: unknown) => error);

    expect({
      aborted: isCancellationError(error),
      reported: onLayoutError.mock.calls,
      toasts: vi.mocked(toast.error).mock.calls,
    }).toStrictEqual({ aborted: true, reported: [], toasts: [] });
  });

  test("stops the active run after a newer run is rejected", async () => {
    const phases: LayoutPhase[] = [];
    const { runner, handle, transports } = setup({
      onLayoutError: vi.fn(),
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
    const rejected = await handle.runLayout().catch((error: unknown) => error);
    handle.cancelLayout();
    const outcome = await Promise.race([
      active.catch((error: unknown) => error),
      new Promise(resolve => setTimeout(() => resolve("still running"), 0)),
    ]);

    expect({
      rejected,
      stopped: isCancellationError(outcome),
      terminated: transports[0].terminated,
      phases,
    }).toStrictEqual({
      rejected: new LayoutError(
        "The transform option for the DAGRE_TB layout is a function. Layouts run in a worker, so additionalLayoutsConfig can hold only data.",
      ),
      stopped: true,
      terminated: true,
      phases: ["computing", "idle"],
    });
  });
});
