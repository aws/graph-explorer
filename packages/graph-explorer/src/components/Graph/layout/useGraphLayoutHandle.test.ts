// @vitest-environment happy-dom
import type cytoscape from "cytoscape";

import { toast } from "sonner";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";

import { logger } from "@/utils";
import { isCancellationError } from "@/utils/isCancellationError";
import { renderHookWithState } from "@/utils/testing";
import {
  createFakeLayoutTransport,
  createLayoutTestCytoscape,
  type FakeLayoutTransport,
  lastCommand,
} from "@/utils/testing/layoutTesting";

import type { LayoutOverrides } from "./layoutRequest";
import type { LayoutPhase, LayoutStatus } from "./LayoutRunner";

import { LayoutError } from "./LayoutError";
import { LayoutRunner } from "./LayoutRunner";
import { useGraphLayoutHandle } from "./useGraphLayoutHandle";

const graphs: cytoscape.Core[] = [];

const FAILED_TOAST_TITLE = "Layout failed";
const FAILED_TOAST_OPTIONS = {
  id: "layout-failed",
  description:
    "Graph Explorer couldn't arrange the graph with this layout. Try a different layout.",
};

afterEach(() => {
  graphs.splice(0).forEach(cy => cy.destroy());
});

function setup({
  additionalLayoutsConfig = {},
  useAnimation = true,
  onStatusChange = () => {},
}: {
  additionalLayoutsConfig?: { [layoutName: string]: LayoutOverrides };
  useAnimation?: boolean;
  onStatusChange?: (status: LayoutStatus) => void;
} = {}) {
  const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
  graphs.push(cy);
  const { createTransport, transports } = createFakeLayoutTransport();
  const runner = new LayoutRunner({ cy, createTransport, onStatusChange });
  const { result } = renderHookWithState(() =>
    useGraphLayoutHandle({
      runner,
      layout: "DAGRE_TB",
      additionalLayoutsConfig,
      useAnimation,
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

  test("logs a failed run, shows a toast, and resolves", async () => {
    const { handle, transports } = setup();

    const run = handle.runLayout();
    failRun(transports);
    const result = await run;

    expect({
      result,
      logged: vi.mocked(logger.error).mock.calls,
      toasts: vi.mocked(toast.error).mock.calls,
    }).toStrictEqual({
      result: undefined,
      logged: [["Layout failed", new LayoutError("boom")]],
      toasts: [[FAILED_TOAST_TITLE, FAILED_TOAST_OPTIONS]],
    });
  });

  test("resolves a stopped run and reports nothing", async () => {
    const { handle, transports } = setup();

    const run = handle.runLayout();
    handle.cancelLayout(lastCommand(transports[0]).runId);
    const result = await run;

    expect({
      result,
      logged: vi.mocked(logger.error).mock.calls,
      toasts: vi.mocked(toast.error).mock.calls,
    }).toStrictEqual({ result: undefined, logged: [], toasts: [] });
  });

  test("stops the active run after a newer run is rejected", async () => {
    const phases: LayoutPhase[] = [];
    const { runner, handle, transports } = setup({
      additionalLayoutsConfig: {
        DAGRE_TB: { transform: (_node, position) => position },
      },
      onStatusChange: status => phases.push(status.phase),
    });

    const active = runner.run({
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: new Set<string>(),
    });
    await handle.runLayout();
    handle.cancelLayout(lastCommand(transports[0]).runId);
    const outcome = await Promise.race([
      active.catch((error: unknown) => error),
      new Promise(resolve => setTimeout(() => resolve("still running"), 0)),
    ]);

    expect({
      logged: vi.mocked(logger.error).mock.calls,
      toasts: vi.mocked(toast.error).mock.calls,
      stopped: isCancellationError(outcome),
      terminated: transports[0].terminated,
      phases,
    }).toStrictEqual({
      logged: [
        [
          "Layout failed",
          new LayoutError(
            "The transform option for the DAGRE_TB layout is a function. Layouts run in a worker, so additionalLayoutsConfig can hold only data.",
          ),
        ],
      ],
      toasts: [[FAILED_TOAST_TITLE, FAILED_TOAST_OPTIONS]],
      stopped: true,
      terminated: true,
      phases: ["computing", "idle"],
    });
  });
});
