// @vitest-environment happy-dom
import type cytoscape from "cytoscape";

import { afterEach, describe, expect, test, vi } from "vite-plus/test";

import { logger } from "@/utils";
import { isCancellationError } from "@/utils/isCancellationError";
import {
  createFakeLayoutTransport,
  createLayoutTestCytoscape,
  type FakeLayoutTransport,
  lastCommand,
} from "@/utils/testing/layoutTesting";

import type {
  LayoutPhase,
  LayoutRunOptions,
  LayoutStatus,
} from "./LayoutRunner";
import type { CreateLayoutTransport } from "./layoutTransport";

import { computeLayout } from "./computeLayout";
import { LayoutError } from "./LayoutError";
import { createLayoutRequest } from "./layoutRequest";
import { LayoutRunner, resetWorkerMemoryForTesting } from "./LayoutRunner";

const NO_FIXED_NODES = new Set<string>();
const graphs: cytoscape.Core[] = [];

afterEach(() => {
  vi.doUnmock("./computeLayout");
  resetWorkerMemoryForTesting();
  graphs.splice(0).forEach(cy => cy.destroy());
});

function setup({ compound = false }: { compound?: boolean } = {}) {
  const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound });
  graphs.push(cy);
  const { createTransport, transports } = createFakeLayoutTransport();
  const phases = vi.fn<(phase: LayoutPhase) => void>();
  const onStatusChange = vi.fn<(status: LayoutStatus) => void>(status =>
    phases(status.phase),
  );
  const runner = new LayoutRunner({ cy, createTransport, onStatusChange });
  /** The latest run the runner reported, whether or not it still runs. */
  function lastRunId(): number {
    for (const [status] of onStatusChange.mock.calls.toReversed()) {
      if (status.phase !== "idle") {
        return status.runId;
      }
    }
    throw new Error("No layout run has started.");
  }
  return { cy, runner, transports, phases, onStatusChange, lastRunId };
}

function runOptions(
  overrides: Partial<LayoutRunOptions> = {},
): LayoutRunOptions {
  return {
    layoutName: "DAGRE_TB",
    overrides: {},
    animate: false,
    fixedNodeIds: NO_FIXED_NODES,
    ...overrides,
  };
}

/** Node `i` goes to `(i * 100, i * 50)`. */
function targetPositions(cy: cytoscape.Core): Float64Array<ArrayBuffer> {
  const count = cy.nodes().length;
  const positions = new Float64Array(2 * count);
  for (let i = 0; i < count; i++) {
    positions[2 * i] = i * 100;
    positions[2 * i + 1] = i * 50;
  }
  return positions;
}

function toPoints(positions: Float64Array): cytoscape.Position[] {
  return Array.from({ length: positions.length / 2 }, (_, i) => ({
    x: positions[2 * i],
    y: positions[2 * i + 1],
  }));
}

function nodePositions(cy: cytoscape.Core): cytoscape.Position[] {
  return cy.nodes().map(node => ({ ...node.position() }));
}

function only(transports: FakeLayoutTransport[]): FakeLayoutTransport {
  expect(transports).toHaveLength(1);
  return transports[0];
}

function finish(
  transport: FakeLayoutTransport,
  positions: Float64Array<ArrayBuffer>,
) {
  transport.handlers.onEvent({
    type: "done",
    runId: lastCommand(transport).runId,
    positions,
  });
}

function progress(
  transport: FakeLayoutTransport,
  positions: Float64Array<ArrayBuffer>,
) {
  transport.handlers.onEvent({
    type: "progress",
    runId: lastCommand(transport).runId,
    positions,
  });
}

/** Reports that the run overflowed the worker's stack. */
function overflow(transport: FakeLayoutTransport) {
  transport.handlers.onEvent({
    type: "error",
    runId: lastCommand(transport).runId,
    kind: "stackOverflow",
    message: "Maximum call stack size exceeded.",
  });
}

/** Where the main thread lays out the graph as it is now. */
async function mainThreadLayout(
  cy: cytoscape.Core,
  options: LayoutRunOptions,
): Promise<cytoscape.Position[]> {
  const { request } = createLayoutRequest(cy, options);
  return toPoints(await computeLayout(request, () => {}));
}

/**
 * Holds the main-thread fallback's module load until `load()` is called, and
 * counts the fallback's computes in `compute`.
 */
function holdFallbackLoad() {
  const compute = vi.fn(computeLayout);
  let load = () => {};
  const loaded = new Promise<void>(resolve => {
    load = resolve;
  });
  vi.doMock("./computeLayout", async () => {
    await loaded;
    return { computeLayout: compute };
  });
  return {
    compute,
    /** Lets the fallback's module load, and waits until it has. */
    async load() {
      load();
      await vi.dynamicImportSettled();
    },
  };
}

/**
 * Records each progress frame the main-thread fallback computes, by node id,
 * and calls `onFrame` with the count once the runner has the frame. A stop
 * from `onFrame` goes in a microtask, after the tick returns, as a click would.
 */
function recordFallbackFrames(onFrame: (count: number) => void = () => {}) {
  const frames: Map<string, cytoscape.Position>[] = [];
  const recordingCompute: typeof computeLayout = (
    request,
    onProgress,
    signal,
  ) =>
    computeLayout(
      request,
      positions => {
        frames.push(
          new Map(
            request.nodeIds.map((id, i) => [
              id,
              { x: positions[2 * i], y: positions[2 * i + 1] },
            ]),
          ),
        );
        onProgress(positions);
        onFrame(frames.length);
      },
      signal,
    );
  vi.doMock("./computeLayout", () => ({ computeLayout: recordingCompute }));
  return frames;
}

/** How the fallback's first compute ended, or its result if it didn't fail. */
async function fallbackComputeError(
  compute: ReturnType<typeof holdFallbackLoad>["compute"],
): Promise<unknown> {
  const [first] = compute.mock.results;
  if (first?.type !== "return") {
    throw new Error("The fallback didn't start a compute.");
  }
  return first.value.catch((reason: unknown) => reason);
}

function equalPositions(
  a: ReadonlyMap<string, cytoscape.Position>,
  b: ReadonlyMap<string, cytoscape.Position>,
): boolean {
  return (
    a.size === b.size &&
    [...a].every(([id, { x, y }]) => b.get(id)?.x === x && b.get(id)?.y === y)
  );
}

function positionsById(cy: cytoscape.Core): Map<string, cytoscape.Position> {
  return new Map(cy.nodes().map(node => [node.id(), { ...node.position() }]));
}

/** Waits until node 1 is part way from where it started to its target. */
async function waitForMidTween(cy: cytoscape.Core, start: cytoscape.Position) {
  await vi.waitFor(() => {
    const { x } = cy.nodes()[1].position();
    expect(x).toBeGreaterThan(Math.min(start.x, 100));
    expect(x).toBeLessThan(Math.max(start.x, 100));
  });
}

function wait(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

describe("LayoutRunner", () => {
  test("applies a completed run", async () => {
    const { cy, runner, transports, phases } = setup();
    const { request: expectedRequest } = createLayoutRequest(cy, runOptions());
    const target = targetPositions(cy);

    const run = runner.run(runOptions());
    const transport = only(transports);
    const command = lastCommand(transport);
    finish(transport, target);
    await run;

    expect({
      command,
      positions: nodePositions(cy),
      phases: phases.mock.calls,
    }).toStrictEqual({
      command: { type: "run", runId: command.runId, request: expectedRequest },
      positions: toPoints(target),
      phases: [["computing"], ["applying"], ["idle"]],
    });
  });

  test("moves to applying when the result arrives, before its animation ends", async () => {
    const { cy, runner, transports, phases } = setup();

    const run = runner.run(runOptions({ animate: true }));
    finish(only(transports), targetPositions(cy));
    const atResult = [...phases.mock.calls];
    await run;

    expect({ atResult, phases: phases.mock.calls }).toStrictEqual({
      atResult: [["computing"], ["applying"]],
      phases: [["computing"], ["applying"], ["idle"]],
    });
  });

  test("applies compound results to the children", async () => {
    const { cy, runner, transports } = setup({ compound: true });
    const target = targetPositions(cy);

    const run = runner.run(runOptions());
    finish(only(transports), target);
    await run;

    const leaves = cy.nodes(":childless");
    const parents = cy.nodes(":parent");
    expect({
      leaves: leaves.map(node => ({ ...node.position() })),
      parents: parents.map(parent => ({ ...parent.position() })),
    }).toStrictEqual({
      leaves: toPoints(target).slice(3),
      parents: parents.map(parent => {
        const bounds = parent.children().boundingBox({});
        return { x: bounds.x1 + bounds.w / 2, y: bounds.y1 + bounds.h / 2 };
      }),
    });
  });

  test("supersedes a running layout", async () => {
    const { cy, runner, transports, onStatusChange } = setup();
    const target = targetPositions(cy);
    const before = nodePositions(cy);

    const first = runner.run(runOptions());
    const firstTransport = only(transports);
    const firstCommand = lastCommand(firstTransport);
    const second = runner.run(runOptions({ layoutName: "DAGRE_LR" }));
    const firstError = await first.catch((error: unknown) => error);

    firstTransport.handlers.onEvent({
      type: "done",
      runId: firstCommand.runId,
      positions: new Float64Array(target.length),
    });
    const positionsAfterStaleResult = nodePositions(cy);
    const secondRunId = lastCommand(transports[1]).runId;
    finish(transports[1], target);
    await second;

    expect({
      superseded: isCancellationError(firstError),
      firstTerminated: firstTransport.terminated,
      transports: transports.length,
      positionsAfterStaleResult,
      positions: nodePositions(cy),
      statuses: onStatusChange.mock.calls,
    }).toStrictEqual({
      superseded: true,
      firstTerminated: true,
      transports: 2,
      positionsAfterStaleResult: before,
      positions: toPoints(target),
      statuses: [
        [{ phase: "computing", runId: firstCommand.runId }],
        [{ phase: "computing", runId: secondRunId }],
        [{ phase: "applying", runId: secondRunId }],
        [{ phase: "idle" }],
      ],
    });
  });

  test("supersedes a run during its apply animation", async () => {
    const { cy, runner, transports } = setup();
    const target = targetPositions(cy);
    const start = { ...cy.nodes()[1].position() };

    const first = runner.run(runOptions({ animate: true }));
    const transport = only(transports);
    finish(transport, target);
    await waitForMidTween(cy, start);

    const second = runner.run(runOptions({ layoutName: "DAGRE_LR" }));
    const firstError = await first.catch((error: unknown) => error);
    const stoppedAt = nodePositions(cy);
    await wait(700);
    const positionsAfterWait = nodePositions(cy);
    finish(transport, target);
    await second;

    expect({
      superseded: isCancellationError(firstError),
      positionsAfterWait,
      positions: nodePositions(cy),
    }).toStrictEqual({
      superseded: true,
      positionsAfterWait: stoppedAt,
      positions: toPoints(target),
    });
  });

  test("rejects when the worker posts an error", async () => {
    const { cy, runner, transports, phases } = setup();
    const before = nodePositions(cy);

    const run = runner.run(runOptions());
    const transport = only(transports);
    transport.handlers.onEvent({
      type: "error",
      runId: lastCommand(transport).runId,
      kind: "failed",
      message: "boom",
    });

    await expect(run).rejects.toThrow(new LayoutError("boom"));
    expect({
      positions: nodePositions(cy),
      phases: phases.mock.calls,
    }).toStrictEqual({ positions: before, phases: [["computing"], ["idle"]] });
  });

  test("computes on the main thread when the worker runs out of stack", async () => {
    const { cy, runner, transports, phases } = setup();
    const expected = await mainThreadLayout(cy, runOptions());

    const run = runner.run(runOptions());
    const transport = only(transports);
    overflow(transport);
    await run;

    expect({
      positions: nodePositions(cy),
      commands: transport.commands.length,
      phases: phases.mock.calls,
    }).toStrictEqual({
      positions: expected,
      commands: 1,
      phases: [["computing"], ["applying"], ["idle"]],
    });
  });

  test.each([
    {
      name: "once the worker fails",
      breakWorker: (transport: FakeLayoutTransport) =>
        transport.handlers.onFailure(
          new LayoutError("The layout worker could not load."),
        ),
    },
    {
      name: "for a layout that ran out of the worker's stack",
      breakWorker: overflow,
    },
  ])(
    "measures each node once for a run the main thread computes $name",
    async ({ breakWorker }) => {
      const { cy, runner, transports } = setup();
      const first = runner.run(runOptions());
      breakWorker(only(transports));
      await first;
      const measure = vi.spyOn(cy.nodes()[0], "layoutDimensions");

      await runner.run(runOptions());

      expect(measure).toHaveBeenCalledOnce();
    },
  );

  test("computes later runs of a layout that ran out of stack on the main thread", async () => {
    const { cy, runner, transports } = setup();

    const first = runner.run(runOptions());
    const transport = only(transports);
    overflow(transport);
    await first;
    cy.nodes().positions({ x: 0, y: 0 });
    const expected = await mainThreadLayout(cy, runOptions());
    await runner.run(runOptions());
    const positionsAfterRerun = nodePositions(cy);
    const commandsAfterRerun = transport.commands.length;
    const other = runner.run(runOptions({ layoutName: "DAGRE_LR" }));
    finish(transport, targetPositions(cy));
    await other;

    expect({
      positionsAfterRerun,
      commandsAfterRerun,
      otherLayout: lastCommand(transport).request.layoutName,
      transports: transports.length,
    }).toStrictEqual({
      positionsAfterRerun: expected,
      commandsAfterRerun: 1,
      otherLayout: "DAGRE_LR",
      transports: 1,
    });
  });

  test("rejects when the main thread can't compute the layout either", async () => {
    const { cy, runner, transports, phases } = setup();
    const before = nodePositions(cy);

    const run = runner.run(runOptions({ overrides: { name: "missing" } }));
    overflow(only(transports));

    await expect(run).rejects.toThrow(
      new LayoutError(
        "No such layout `missing` found.  Did you forget to import it and `cytoscape.use()` it?",
      ),
    );
    expect({
      positions: nodePositions(cy),
      phases: phases.mock.calls,
    }).toStrictEqual({ positions: before, phases: [["computing"], ["idle"]] });
  });

  test("keeps the worker when a run that ran out of its stack fails on the main thread", async () => {
    const { runner, transports } = setup();

    const failed = runner.run(runOptions({ overrides: { name: "missing" } }));
    const transport = only(transports);
    overflow(transport);
    await failed.catch(() => {});
    void runner.run(runOptions({ layoutName: "DAGRE_LR" })).catch(() => {});

    expect({
      terminated: transport.terminated,
      transports: transports.length,
      nextLayout: lastCommand(transport).request.layoutName,
    }).toStrictEqual({
      terminated: false,
      transports: 1,
      nextLayout: "DAGRE_LR",
    });
    runner.dispose();
  });

  test("applies the main-thread result to the graph as it is once the fallback loads", async () => {
    const { cy, runner, transports } = setup();
    const fallback = holdFallbackLoad();

    const run = runner.run(runOptions());
    overflow(only(transports));
    cy.remove(cy.getElementById("1005"));
    cy.add({ group: "nodes", data: { id: "new-1" } });
    const ids = cy.nodes().map(node => node.id());
    const expected = await mainThreadLayout(cy, runOptions());
    await fallback.load();
    await run;

    expect({
      positions: positionsById(cy),
      placedNodeIds: runner.placed?.nodeIds,
    }).toStrictEqual({
      positions: new Map(ids.map((id, i) => [id, expected[i]])),
      placedNodeIds: new Set(ids),
    });
  });

  test("drops the main-thread fallback when a newer run replaces it", async () => {
    const { cy, runner, transports } = setup();
    const fallback = holdFallbackLoad();
    const target = targetPositions(cy);
    const before = nodePositions(cy);

    const first = runner.run(runOptions());
    overflow(only(transports));
    const second = runner.run(runOptions({ layoutName: "DAGRE_LR" }));
    const firstError = await first.catch((error: unknown) => error);
    await fallback.load();
    const positionsBeforeSecondResult = nodePositions(cy);
    finish(only(transports), target);
    await second;

    expect({
      superseded: isCancellationError(firstError),
      computes: fallback.compute.mock.calls.length,
      positionsBeforeSecondResult,
      positions: nodePositions(cy),
    }).toStrictEqual({
      superseded: true,
      computes: 0,
      positionsBeforeSecondResult: before,
      positions: toPoints(target),
    });
  });

  test("drops the main-thread fallback when disposed", async () => {
    const { cy, runner, transports, phases } = setup();
    const fallback = holdFallbackLoad();
    const before = nodePositions(cy);

    const run = runner.run(runOptions());
    overflow(only(transports));
    runner.dispose();
    const error = await run.catch((reason: unknown) => reason);
    await fallback.load();

    expect({
      aborted: isCancellationError(error),
      computes: fallback.compute.mock.calls.length,
      positions: nodePositions(cy),
      phases: phases.mock.calls,
    }).toStrictEqual({
      aborted: true,
      computes: 0,
      positions: before,
      phases: [["computing"], ["idle"]],
    });
  });

  test("stops a main-thread D3 compute when a newer run replaces it", async () => {
    const { cy, runner, transports } = setup();
    const fallback = holdFallbackLoad();
    const expected = await mainThreadLayout(cy, runOptions());

    const first = runner.run(runOptions({ layoutName: "D3" }));
    only(transports).handlers.onFailure(
      new LayoutError("The layout worker could not load."),
    );
    await fallback.load();
    await vi.waitFor(() => expect(fallback.compute).toHaveBeenCalledOnce());
    const second = runner.run(runOptions());
    const firstError = await first.catch((reason: unknown) => reason);
    const computeError = await fallbackComputeError(fallback.compute);
    await second;

    expect({
      superseded: isCancellationError(firstError),
      computeStoppedWithTheRun: computeError === firstError,
      positions: nodePositions(cy),
    }).toStrictEqual({
      superseded: true,
      computeStoppedWithTheRun: true,
      positions: expected,
    });
  });

  test("stops a main-thread D3 compute when disposed", async () => {
    const { runner, transports } = setup();
    const fallback = holdFallbackLoad();

    const run = runner.run(runOptions({ layoutName: "D3" }));
    only(transports).handlers.onFailure(
      new LayoutError("The layout worker could not load."),
    );
    await fallback.load();
    await vi.waitFor(() => expect(fallback.compute).toHaveBeenCalledOnce());
    runner.dispose();
    const error = await run.catch((reason: unknown) => reason);
    const computeError = await fallbackComputeError(fallback.compute);

    expect({
      aborted: isCancellationError(error),
      computeStoppedWithTheRun: computeError === error,
    }).toStrictEqual({ aborted: true, computeStoppedWithTheRun: true });
  });

  test("leaves a node dragged during compute where it was dropped when the main thread computes", async () => {
    const { cy, runner, transports } = setup();
    const expected = await mainThreadLayout(cy, runOptions());
    const dropped = { x: -500, y: -400 };

    const run = runner.run(runOptions());
    cy.nodes()[1].position(dropped).emit("drag");
    overflow(only(transports));
    await run;

    expect(nodePositions(cy)).toStrictEqual(expected.with(1, dropped));
  });

  test("records the layout and nodes it placed only when a run applies", async () => {
    const { cy, runner, transports } = setup();
    const originalIds = new Set(
      Array.from({ length: 40 }, (_, i) => String(1000 + i)),
    );
    const before = runner.placed;

    const applied = runner.run(runOptions());
    finish(only(transports), targetPositions(cy));
    await applied;
    cy.add({ group: "nodes", data: { id: "new-1" } });
    const superseded = runner.run(runOptions({ layoutName: "KLAY_LR" }));
    const failed = runner.run(runOptions({ layoutName: "KLAY_LR" }));
    const transport = transports[1];
    transport.handlers.onEvent({
      type: "error",
      runId: lastCommand(transport).runId,
      kind: "failed",
      message: "boom",
    });
    await Promise.allSettled([superseded, failed]);

    expect({
      before,
      after: runner.placed,
    }).toStrictEqual({
      before: null,
      after: { layoutName: "DAGRE_TB", nodeIds: originalIds },
    });
  });

  test("forgets what it placed once another layout moves nodes and is superseded", async () => {
    const { cy, runner, transports } = setup();
    const placed = targetPositions(cy);
    const klay = placed.map(value => value * 3);

    const applied = runner.run(runOptions());
    const transport = only(transports);
    finish(transport, placed);
    await applied;
    const interrupted = runner.run(
      runOptions({ layoutName: "KLAY_LR", animate: true }),
    );
    finish(transport, klay);
    await vi.waitFor(() => {
      const { x } = cy.nodes()[1].position();
      expect(x).toBeGreaterThan(100);
      expect(x).toBeLessThan(300);
    });
    void runner.run(runOptions());
    await interrupted.catch(() => {});

    expect(runner.placed).toBe(null);
  });

  test("forgets what it placed once a run of the same layout that doesn't hold them moves nodes and is superseded", async () => {
    const { cy, runner, transports } = setup();
    const placed = targetPositions(cy);
    const rerun = placed.map(value => value * 3);

    const applied = runner.run(runOptions());
    const transport = only(transports);
    finish(transport, placed);
    await applied;
    const interrupted = runner.run(runOptions({ animate: true }));
    finish(transport, rerun);
    await vi.waitFor(() => {
      const { x } = cy.nodes()[1].position();
      expect(x).toBeGreaterThan(100);
      expect(x).toBeLessThan(300);
    });
    void runner.run(runOptions());
    await interrupted.catch(() => {});

    expect(runner.placed).toBe(null);
  });

  test("keeps what it placed when a run that holds those nodes is superseded", async () => {
    const { cy, runner, transports } = setup();
    const placed = targetPositions(cy);
    const originalIds = new Set(
      Array.from({ length: 40 }, (_, i) => String(1000 + i)),
    );

    const applied = runner.run(runOptions());
    const transport = only(transports);
    finish(transport, placed);
    await applied;
    cy.add({ group: "nodes", data: { id: "new-1" } });
    const interrupted = runner.run(
      runOptions({
        animate: true,
        fixedNodeIds: runner.placed?.nodeIds ?? new Set(),
      }),
    );
    finish(transport, targetPositions(cy));
    void runner.run(runOptions());
    await interrupted.catch(() => {});

    expect(runner.placed).toStrictEqual({
      layoutName: "DAGRE_TB",
      nodeIds: originalIds,
    });
  });

  test("computes on the main thread when the worker fails", async () => {
    const { cy, runner, transports, phases } = setup();
    const failure = new LayoutError("The layout worker failed: boom");
    const expected = await mainThreadLayout(cy, runOptions());

    const run = runner.run(runOptions());
    const transport = only(transports);
    transport.handlers.onEvent({
      type: "error",
      runId: 999,
      kind: "failed",
      message: "an event for another run",
    });
    transport.handlers.onFailure(failure);
    await run;

    expect({
      positions: nodePositions(cy),
      terminated: transport.terminated,
      warnings: vi.mocked(logger.warn).mock.calls,
      phases: phases.mock.calls,
    }).toStrictEqual({
      positions: expected,
      terminated: true,
      warnings: [
        [
          "The layout worker failed, so layouts run on the main thread.",
          failure,
        ],
      ],
      phases: [["computing"], ["applying"], ["idle"]],
    });
  });

  test("computes later runs on the main thread once the worker fails to load", async () => {
    const { cy, runner, transports } = setup();
    const expected = await mainThreadLayout(
      cy,
      runOptions({ layoutName: "DAGRE_LR" }),
    );

    const first = runner.run(runOptions());
    only(transports).handlers.onFailure(
      new LayoutError("The layout worker could not load."),
    );
    await first;
    await runner.run(runOptions({ layoutName: "DAGRE_LR" }));

    expect({
      positions: nodePositions(cy),
      transports: transports.length,
    }).toStrictEqual({ positions: expected, transports: 1 });
  });

  test("computes this run and later ones on the main thread when the worker can't load its layouts", async () => {
    const { cy, runner, transports, phases } = setup();
    const expectedFirst = await mainThreadLayout(cy, runOptions());

    const first = runner.run(runOptions());
    const transport = only(transports);
    transport.handlers.onEvent({
      type: "error",
      runId: lastCommand(transport).runId,
      kind: "unavailable",
      message: "The layout chunk failed to load.",
    });
    await first;
    const positionsAfterFirst = nodePositions(cy);
    const expectedSecond = await mainThreadLayout(
      cy,
      runOptions({ layoutName: "DAGRE_LR" }),
    );
    await runner.run(runOptions({ layoutName: "DAGRE_LR" }));

    expect({
      positionsAfterFirst,
      positionsAfterSecond: nodePositions(cy),
      transports: transports.length,
      commands: transport.commands.length,
      terminated: transport.terminated,
      warnings: vi.mocked(logger.warn).mock.calls,
      phases: phases.mock.calls,
    }).toStrictEqual({
      positionsAfterFirst: expectedFirst,
      positionsAfterSecond: expectedSecond,
      transports: 1,
      commands: 1,
      terminated: true,
      warnings: [
        [
          "The layout worker failed, so layouts run on the main thread.",
          new LayoutError(
            "The layout worker could not load its layouts: The layout chunk failed to load.",
          ),
        ],
      ],
      phases: [
        ["computing"],
        ["applying"],
        ["idle"],
        ["computing"],
        ["applying"],
        ["idle"],
      ],
    });
  });

  test("ignores a worker failure while the main-thread fallback loads", async () => {
    const { cy, runner, transports } = setup();
    const fallback = holdFallbackLoad();
    const expected = await mainThreadLayout(cy, runOptions());

    const run = runner.run(runOptions());
    const transport = only(transports);
    overflow(transport);
    transport.handlers.onFailure(
      new LayoutError("The layout worker failed: boom"),
    );
    await fallback.load();
    await run;

    expect({
      positions: nodePositions(cy),
      computes: fallback.compute.mock.calls.length,
    }).toStrictEqual({ positions: expected, computes: 1 });
  });

  test("computes this run and later ones on the main thread when the worker can't start", async () => {
    const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
    graphs.push(cy);
    const cause = new Error("Workers are blocked.");
    const createTransport = vi.fn<CreateLayoutTransport>(() => {
      throw cause;
    });
    const phases = vi.fn<(phase: LayoutPhase) => void>();
    const runner = new LayoutRunner({
      cy,
      createTransport,
      onStatusChange: status => phases(status.phase),
    });
    const expectedFirst = await mainThreadLayout(cy, runOptions());

    await runner.run(runOptions());
    const positionsAfterFirst = nodePositions(cy);
    const expectedSecond = await mainThreadLayout(
      cy,
      runOptions({ layoutName: "DAGRE_LR" }),
    );
    await runner.run(runOptions({ layoutName: "DAGRE_LR" }));

    expect({
      positionsAfterFirst,
      positionsAfterSecond: nodePositions(cy),
      spawns: createTransport.mock.calls.length,
      warnings: vi.mocked(logger.warn).mock.calls,
      phases: phases.mock.calls,
    }).toStrictEqual({
      positionsAfterFirst: expectedFirst,
      positionsAfterSecond: expectedSecond,
      spawns: 1,
      warnings: [
        [
          "The layout worker failed, so layouts run on the main thread.",
          new LayoutError("The layout worker could not start.", { cause }),
        ],
      ],
      phases: [
        ["computing"],
        ["applying"],
        ["idle"],
        ["computing"],
        ["applying"],
        ["idle"],
      ],
    });
  });

  test("skips the worker in a graph that mounts after a worker couldn't start", async () => {
    const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
    graphs.push(cy);
    const blocked = new LayoutRunner({
      cy,
      createTransport: () => {
        throw new Error("Workers are blocked.");
      },
      onStatusChange: () => {},
    });
    await blocked.run(runOptions());
    blocked.dispose();
    const remounted = setup();
    const expected = await mainThreadLayout(remounted.cy, runOptions());

    const run = remounted.runner.run(runOptions());
    // A run sent to a worker would wait for a result no one sends.
    expect(remounted.transports).toHaveLength(0);
    await run;

    expect(nodePositions(remounted.cy)).toStrictEqual(expected);
  });

  test("stops its idle worker once another graph's worker fails", async () => {
    const idle = setup();
    const done = idle.runner.run(runOptions());
    finish(only(idle.transports), targetPositions(idle.cy));
    await done;
    const failing = setup();
    const failed = failing.runner.run(runOptions());
    only(failing.transports).handlers.onFailure(
      new LayoutError("The layout worker failed: boom"),
    );
    await failed;

    await idle.runner.run(runOptions());

    expect({
      terminated: only(idle.transports).terminated,
      commands: only(idle.transports).commands.length,
    }).toStrictEqual({ terminated: true, commands: 1 });
  });

  test("keeps its worker once another graph's worker runs out of stack", async () => {
    const idle = setup();
    const done = idle.runner.run(runOptions());
    finish(only(idle.transports), targetPositions(idle.cy));
    await done;
    const overflowed = setup();
    const first = overflowed.runner.run(runOptions());
    overflow(only(overflowed.transports));
    await first;

    await idle.runner.run(runOptions());

    expect(only(idle.transports).terminated).toBe(false);
    idle.runner.dispose();
  });

  test("computes a layout that ran out of the worker's stack on the main thread in a graph that mounts later", async () => {
    const overflowed = setup();
    const first = overflowed.runner.run(runOptions());
    overflow(only(overflowed.transports));
    await first;
    overflowed.runner.dispose();
    const { runner, transports } = setup();

    void runner.run(runOptions()).catch(() => {});
    void runner.run(runOptions({ layoutName: "DAGRE_LR" })).catch(() => {});

    expect(
      transports.flatMap(transport =>
        transport.commands.map(command => command.request.layoutName),
      ),
    ).toStrictEqual(["DAGRE_LR"]);
    runner.dispose();
  });

  test("rejects invalid options without stopping the active run", async () => {
    const { cy, runner, transports } = setup();
    const target = targetPositions(cy);

    const active = runner.run(runOptions());
    const invalid = runner.run(
      runOptions({ overrides: { transform: (_node, position) => position } }),
    );
    await expect(invalid).rejects.toThrow(
      new LayoutError(
        "The transform option for the DAGRE_TB layout is a function. Layouts run in a worker, so additionalLayoutsConfig can hold only data.",
      ),
    );
    finish(only(transports), target);
    await active;

    expect(nodePositions(cy)).toStrictEqual(toPoints(target));
  });

  test("stops the run and the worker when disposed", async () => {
    const { runner, transports, phases } = setup();

    const run = runner.run(runOptions());
    runner.dispose();
    const error = await run.catch((error: unknown) => error);

    expect({
      aborted: isCancellationError(error),
      terminated: only(transports).terminated,
      phases: phases.mock.calls,
    }).toStrictEqual({
      aborted: true,
      terminated: true,
      phases: [["computing"], ["idle"]],
    });
  });

  test("stops the worker when disposed after a completed run", async () => {
    const { cy, runner, transports } = setup();

    const run = runner.run(runOptions());
    finish(only(transports), targetPositions(cy));
    await run;
    runner.dispose();

    expect(only(transports).terminated).toBe(true);
  });

  test("keeps two graphs' runs apart", async () => {
    const one = setup();
    const two = setup();
    const target = targetPositions(two.cy);

    void one.runner.run(runOptions()).catch(() => {});
    const twoRun = two.runner.run(runOptions());
    void one.runner.run(runOptions({ layoutName: "DAGRE_LR" })).catch(() => {});
    finish(only(two.transports), target);
    await twoRun;

    expect({
      positions: nodePositions(two.cy),
      twoTerminated: two.transports[0].terminated,
      oneTransports: one.transports.length,
    }).toStrictEqual({
      positions: toPoints(target),
      twoTerminated: false,
      oneTransports: 2,
    });
    one.runner.dispose();
  });

  test("stops a run during compute", async () => {
    const { cy, runner, transports, phases, lastRunId } = setup();
    const before = nodePositions(cy);

    const run = runner.run(runOptions());
    const transport = only(transports);
    runner.cancel(lastRunId());
    const error = await run.catch((reason: unknown) => reason);
    finish(transport, targetPositions(cy));

    expect({
      reason: error instanceof DOMException && [error.name, error.message],
      terminated: transport.terminated,
      positions: nodePositions(cy),
      phases: phases.mock.calls,
    }).toStrictEqual({
      reason: ["AbortError", "The layout was stopped."],
      terminated: true,
      positions: before,
      phases: [["computing"], ["idle"]],
    });
  });

  test("stops a run while its main-thread fallback loads", async () => {
    const { cy, runner, transports, phases, lastRunId } = setup();
    const fallback = holdFallbackLoad();
    const before = nodePositions(cy);

    const run = runner.run(runOptions());
    overflow(only(transports));
    runner.cancel(lastRunId());
    const error = await run.catch((reason: unknown) => reason);
    await fallback.load();

    expect({
      stopped: isCancellationError(error),
      computes: fallback.compute.mock.calls.length,
      positions: nodePositions(cy),
      phases: phases.mock.calls,
    }).toStrictEqual({
      stopped: true,
      computes: 0,
      positions: before,
      phases: [["computing"], ["idle"]],
    });
  });

  test("keeps the worker when a run computing on the main thread is stopped", async () => {
    const { runner, transports, lastRunId } = setup();

    const stopped = runner.run(runOptions());
    const transport = only(transports);
    overflow(transport);
    runner.cancel(lastRunId());
    await stopped.catch(() => {});
    void runner.run(runOptions({ layoutName: "DAGRE_LR" })).catch(() => {});

    expect({
      terminated: transport.terminated,
      transports: transports.length,
      nextLayout: lastCommand(transport).request.layoutName,
    }).toStrictEqual({
      terminated: false,
      transports: 1,
      nextLayout: "DAGRE_LR",
    });
    runner.dispose();
  });

  test("ignores a stop for a run a newer one replaced", async () => {
    const { cy, runner, transports, lastRunId } = setup();
    const target = targetPositions(cy);

    const first = runner.run(runOptions());
    const firstRunId = lastRunId();
    const second = runner.run(runOptions({ layoutName: "DAGRE_LR" }));
    await first.catch(() => {});
    runner.cancel(firstRunId);
    finish(transports[1], target);
    await second;

    expect(nodePositions(cy)).toStrictEqual(toPoints(target));
  });

  test("stops a run during the apply animation", async () => {
    const { cy, runner, transports, phases, lastRunId } = setup();
    const start = { ...cy.nodes()[1].position() };

    const run = runner.run(runOptions({ animate: true }));
    const transport = only(transports);
    finish(transport, targetPositions(cy));
    await waitForMidTween(cy, start);
    runner.cancel(lastRunId());
    const error = await run.catch((reason: unknown) => reason);
    const stoppedAt = nodePositions(cy);
    await wait(700);

    expect({
      stopped: isCancellationError(error),
      positions: nodePositions(cy),
      terminated: transport.terminated,
      phases: phases.mock.calls,
    }).toStrictEqual({
      stopped: true,
      positions: stoppedAt,
      terminated: false,
      phases: [["computing"], ["applying"], ["idle"]],
    });
  });

  test("keeps the nodes it placed when a run that holds them is stopped", async () => {
    const { cy, runner, transports, lastRunId } = setup();
    const target = targetPositions(cy);
    const start = { ...cy.nodes()[1].position() };

    const applied = runner.run(runOptions());
    const transport = only(transports);
    finish(transport, target);
    await applied;
    cy.add({ group: "nodes", data: { id: "new-1" } });
    cy.nodes()[1].position(start);
    const stopped = runner.run(
      runOptions({
        animate: true,
        fixedNodeIds: runner.placed?.nodeIds ?? new Set(),
      }),
    );
    finish(transport, targetPositions(cy));
    await waitForMidTween(cy, start);
    runner.cancel(lastRunId());
    await stopped.catch(() => {});

    expect(runner.placed?.nodeIds).toStrictEqual(
      new Set(Array.from({ length: 40 }, (_, i) => String(1000 + i))),
    );
  });

  test("ignores a stop after the run completed", async () => {
    const { cy, runner, transports, phases, lastRunId } = setup();
    const target = targetPositions(cy);

    const run = runner.run(runOptions());
    finish(only(transports), target);
    await run;
    runner.cancel(lastRunId());

    expect({
      positions: nodePositions(cy),
      terminated: transports[0].terminated,
      phases: phases.mock.calls,
    }).toStrictEqual({
      positions: toPoints(target),
      terminated: false,
      phases: [["computing"], ["applying"], ["idle"]],
    });
  });

  test("applies D3 progress as it streams", async () => {
    const { cy, runner, transports } = setup();
    const frame = targetPositions(cy);
    const done = frame.map(value => value + 10);
    const viewportBefore = { zoom: cy.zoom(), pan: cy.pan() };

    const run = runner.run(runOptions({ layoutName: "D3", animate: true }));
    const transport = only(transports);
    progress(transport, frame);
    await vi.waitFor(() =>
      expect(nodePositions(cy)).toStrictEqual(toPoints(frame)),
    );
    const viewportAfterFrame = { zoom: cy.zoom(), pan: cy.pan() };
    const panningWhileStreaming = cy.userPanningEnabled();
    const zoomingWhileStreaming = cy.userZoomingEnabled();
    const ungrabbableWhileStreaming = cy.autoungrabify();
    finish(transport, done);
    // A tween shows only from its first frame on.
    await wait(50);
    const positionsOnDone = nodePositions(cy);
    await run;

    expect({
      frameFitsViewport:
        viewportAfterFrame.zoom !== viewportBefore.zoom &&
        (viewportAfterFrame.pan.x !== viewportBefore.pan.x ||
          viewportAfterFrame.pan.y !== viewportBefore.pan.y),
      positionsOnDone,
      panningWhileStreaming,
      zoomingWhileStreaming,
      ungrabbableWhileStreaming,
      panningAfter: cy.userPanningEnabled(),
      zoomingAfter: cy.userZoomingEnabled(),
      ungrabbableAfter: cy.autoungrabify(),
    }).toStrictEqual({
      frameFitsViewport: true,
      positionsOnDone: toPoints(done),
      panningWhileStreaming: false,
      zoomingWhileStreaming: false,
      ungrabbableWhileStreaming: true,
      panningAfter: true,
      zoomingAfter: true,
      ungrabbableAfter: false,
    });
  });

  test("forgets what it placed once D3 streams a frame and is superseded", async () => {
    const { cy, runner, transports } = setup();
    const frame = targetPositions(cy);

    const applied = runner.run(runOptions());
    const transport = only(transports);
    finish(transport, new Float64Array(frame.length));
    await applied;
    const streaming = runner.run(
      runOptions({ layoutName: "D3", animate: true }),
    );
    progress(transport, frame);
    await vi.waitFor(() =>
      expect(nodePositions(cy)).toStrictEqual(toPoints(frame)),
    );
    void runner.run(runOptions());
    await streaming.catch(() => {});

    expect(runner.placed).toBe(null);
  });

  test("forgets what it placed once a D3 run that doesn't hold them streams a frame and is superseded", async () => {
    const { cy, runner, transports } = setup();
    const frame = targetPositions(cy);

    const applied = runner.run(runOptions({ layoutName: "D3" }));
    const transport = only(transports);
    finish(transport, new Float64Array(frame.length));
    await applied;
    const streaming = runner.run(
      runOptions({ layoutName: "D3", animate: true }),
    );
    progress(transport, frame);
    await vi.waitFor(() =>
      expect(nodePositions(cy)).toStrictEqual(toPoints(frame)),
    );
    void runner.run(runOptions({ layoutName: "D3" }));
    await streaming.catch(() => {});

    expect(runner.placed).toBe(null);
  });

  test("leaves a node dragged before D3 streams where it was dropped", async () => {
    const { cy, runner, transports } = setup();
    const frame = targetPositions(cy);
    const dropped = { x: -500, y: -400 };

    const run = runner.run(runOptions({ layoutName: "D3", animate: true }));
    const transport = only(transports);
    cy.nodes()[1].position(dropped).emit("drag");
    progress(transport, frame);
    await vi.waitFor(() =>
      expect(nodePositions(cy)[0]).toStrictEqual(toPoints(frame)[0]),
    );
    const positionsAfterFrame = nodePositions(cy);
    finish(transport, frame);
    await run;

    expect({
      positionsAfterFrame,
      positionsOnDone: nodePositions(cy),
    }).toStrictEqual({
      positionsAfterFrame: toPoints(frame).with(1, dropped),
      positionsOnDone: toPoints(frame).with(1, dropped),
    });
  });

  test("leaves a node held when D3 starts to stream where it is", async () => {
    const { cy, runner, transports } = setup();
    const frame = targetPositions(cy);
    const held = cy.nodes()[1];
    const before = { ...held.position() };

    const run = runner.run(runOptions({ layoutName: "D3", animate: true }));
    const transport = only(transports);
    // Headless Cytoscape has no renderer to grab a node.
    vi.spyOn(held, "grabbed").mockReturnValue(true);
    progress(transport, frame);
    await vi.waitFor(() =>
      expect(nodePositions(cy)[0]).toStrictEqual(toPoints(frame)[0]),
    );
    const positionsAfterFrame = nodePositions(cy);
    finish(transport, frame);
    await run;

    expect({
      positionsAfterFrame,
      positionsOnDone: nodePositions(cy),
    }).toStrictEqual({
      positionsAfterFrame: toPoints(frame).with(1, before),
      positionsOnDone: toPoints(frame).with(1, before),
    });
  });

  test("stops a D3 run while it streams progress", async () => {
    const { cy, runner, transports, phases, lastRunId } = setup();
    const frame = targetPositions(cy);

    const run = runner.run(runOptions({ layoutName: "D3", animate: true }));
    const transport = only(transports);
    progress(transport, frame);
    await vi.waitFor(() =>
      expect(nodePositions(cy)).toStrictEqual(toPoints(frame)),
    );
    runner.cancel(lastRunId());
    const error = await run.catch((reason: unknown) => reason);
    progress(transport, new Float64Array(frame.length));
    finish(transport, new Float64Array(frame.length));
    await wait(50);

    expect({
      stopped: isCancellationError(error),
      positions: nodePositions(cy),
      terminated: transport.terminated,
      panning: cy.userPanningEnabled(),
      zooming: cy.userZoomingEnabled(),
      ungrabbable: cy.autoungrabify(),
      phases: phases.mock.calls,
    }).toStrictEqual({
      stopped: true,
      positions: toPoints(frame),
      terminated: true,
      panning: true,
      zooming: true,
      ungrabbable: false,
      phases: [["computing"], ["idle"]],
    });
  });

  test("draws D3 progress on the main thread when the worker fails, for the graph as it is when the fallback starts", async () => {
    const { cy, runner, transports, phases, lastRunId } = setup();
    let drawnWhileComputing: Map<string, cytoscape.Position>[] = [];
    const frames = recordFallbackFrames(count => {
      drawnWhileComputing = [...drawnWhileComputing, positionsById(cy)];
      if (count === 5) {
        queueMicrotask(() => runner.cancel(lastRunId()));
      }
    });

    const run = runner.run(runOptions({ layoutName: "D3", animate: true }));
    only(transports).handlers.onFailure(
      new LayoutError("The layout worker could not load."),
    );
    cy.remove(cy.getElementById("1005"));
    cy.add({ group: "nodes", data: { id: "new-1" } });
    const before = positionsById(cy);
    await run.catch(() => {});

    expect({
      drewAFrame: drawnWhileComputing.some(
        drawn =>
          !equalPositions(drawn, before) &&
          frames.some(frame => equalPositions(drawn, frame)),
      ),
      phases: phases.mock.calls,
    }).toStrictEqual({ drewAFrame: true, phases: [["computing"], ["idle"]] });
  });

  test("doesn't draw a worker frame left pending when the fallback takes over", async () => {
    const { cy, runner, transports, lastRunId } = setup();
    const fallback = holdFallbackLoad();
    // A compute that hasn't drawn its first frame yet.
    fallback.compute.mockImplementation(() => new Promise(() => {}));
    const frames: FrameRequestCallback[] = [];
    const requestFrame = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation(callback => frames.push(callback));

    const run = runner.run(runOptions({ layoutName: "D3", animate: true }));
    const transport = only(transports);
    progress(transport, targetPositions(cy));
    transport.handlers.onFailure(
      new LayoutError("The layout worker could not load."),
    );
    cy.remove(cy.getElementById("1005"));
    const before = positionsById(cy);
    await fallback.load();
    frames[0](0);
    const drawn = positionsById(cy);
    runner.cancel(lastRunId());
    await run.catch(() => {});
    requestFrame.mockRestore();

    expect(equalPositions(drawn, before)).toBe(true);
  });

  test.each([
    {
      name: "stopped",
      end: (runner: LayoutRunner, runId: number) => runner.cancel(runId),
    },
    {
      name: "superseded",
      end: (runner: LayoutRunner) => {
        runner.run(runOptions()).catch(() => {});
      },
    },
  ])(
    "stops a main-thread D3 simulation when the run is $name",
    async ({ end }) => {
      const { runner, transports, lastRunId } = setup();
      const frames = recordFallbackFrames(count => {
        if (count === 1) {
          queueMicrotask(() => end(runner, lastRunId()));
        }
      });

      const run = runner.run(runOptions({ layoutName: "D3", animate: true }));
      only(transports).handlers.onFailure(
        new LayoutError("The layout worker could not load."),
      );
      const error = await run.catch((reason: unknown) => reason);
      await wait(100);

      expect({
        stopped: isCancellationError(error),
        frames: frames.length,
      }).toStrictEqual({ stopped: true, frames: 1 });
    },
  );

  test("gives back pan, zoom, and grabbing when a D3 run fails while streaming", async () => {
    const { cy, runner, transports, phases } = setup();
    const frame = targetPositions(cy);

    const run = runner.run(runOptions({ layoutName: "D3", animate: true }));
    const transport = only(transports);
    progress(transport, frame);
    await vi.waitFor(() =>
      expect(nodePositions(cy)).toStrictEqual(toPoints(frame)),
    );
    transport.handlers.onEvent({
      type: "error",
      runId: lastCommand(transport).runId,
      kind: "failed",
      message: "boom",
    });
    const error = await run.catch((reason: unknown) => reason);

    expect({
      error,
      panning: cy.userPanningEnabled(),
      zooming: cy.userZoomingEnabled(),
      ungrabbable: cy.autoungrabify(),
      phases: phases.mock.calls,
    }).toStrictEqual({
      error: new LayoutError("boom"),
      panning: true,
      zooming: true,
      ungrabbable: false,
      phases: [["computing"], ["idle"]],
    });
  });

  test("applies D3 progress to compound children", async () => {
    const { cy, runner, transports } = setup({ compound: true });
    const frame = targetPositions(cy);

    void runner
      .run(runOptions({ layoutName: "D3", animate: true }))
      .catch(() => {});
    progress(only(transports), frame);
    await vi.waitFor(() =>
      expect(
        cy.nodes(":childless").map(node => ({ ...node.position() })),
      ).toStrictEqual(toPoints(frame).slice(3)),
    );

    const parents = cy.nodes(":parent");
    expect(parents.map(parent => ({ ...parent.position() }))).toStrictEqual(
      parents.map(parent => {
        const bounds = parent.children().boundingBox({});
        return { x: bounds.x1 + bounds.w / 2, y: bounds.y1 + bounds.h / 2 };
      }),
    );
    runner.dispose();
  });

  test("tells onPlace where nodes will land as the result starts to apply", async () => {
    const { cy, runner, transports } = setup();
    const target = targetPositions(cy);
    const [, moved, dragged] = cy.nodes();
    const start = { ...moved.position() };
    let placed: {
      moved: cytoscape.Position | null;
      dragged: cytoscape.Position | null;
      missing: cytoscape.Position | null;
      movedNow: cytoscape.Position;
    } | null = null;

    const run = runner.run(
      runOptions({
        animate: true,
        onPlace: finalPosition => {
          placed = {
            moved: finalPosition(moved.id()),
            dragged: finalPosition(dragged.id()),
            missing: finalPosition("missing"),
            movedNow: { ...moved.position() },
          };
        },
      }),
    );
    dragged.emit("drag");
    finish(only(transports), target);
    await run;

    expect(placed).toStrictEqual({
      moved: { x: 100, y: 50 },
      dragged: null,
      missing: null,
      movedNow: start,
    });
  });

  test("leaves nodes dragged during compute where they were dropped", async () => {
    const { cy, runner, transports } = setup();
    const target = targetPositions(cy);
    const dropped = { x: -500, y: -400 };

    const run = runner.run(runOptions());
    cy.nodes()[1].position(dropped).emit("drag");
    finish(only(transports), target);
    await run;

    expect(nodePositions(cy)).toStrictEqual(toPoints(target).with(1, dropped));
  });

  test("leaves a node held when the result arrives where it is", async () => {
    const { cy, runner, transports } = setup();
    const target = targetPositions(cy);
    const held = cy.nodes()[1];
    const before = { ...held.position() };

    const run = runner.run(runOptions({ animate: true }));
    // Headless Cytoscape has no renderer to grab a node.
    vi.spyOn(held, "grabbed").mockReturnValue(true);
    finish(only(transports), target);
    await run;

    expect(nodePositions(cy)).toStrictEqual(toPoints(target).with(1, before));
  });

  test("lays out nodes dragged before the run started", async () => {
    const { cy, runner, transports } = setup();
    const target = targetPositions(cy);

    cy.nodes()[1].position({ x: -500, y: -400 }).emit("drag");
    const run = runner.run(runOptions());
    finish(only(transports), target);
    await run;

    expect(nodePositions(cy)).toStrictEqual(toPoints(target));
  });
});
