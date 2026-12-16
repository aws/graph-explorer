// @vitest-environment happy-dom
import type cytoscape from "cytoscape";

import { act, renderHook } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vite-plus/test";

import { isCancellationError } from "@/utils/isCancellationError";
import { createLayoutTestCytoscape } from "@/utils/testing/layoutTesting";

import type { LayoutWorkerCommand } from "./layoutProtocol";
import type { LayoutRunOptions } from "./LayoutRunner";

import { GraphProvider, useGraphLayoutStatus } from "../GraphContext";
import { useLayoutRunner } from "./useLayoutRunner";

class FakeWorker extends EventTarget {
  static all: FakeWorker[] = [];
  commands: LayoutWorkerCommand[] = [];
  terminated = false;

  constructor() {
    super();
    FakeWorker.all.push(this);
  }

  postMessage(command: LayoutWorkerCommand) {
    this.commands.push(command);
  }

  terminate() {
    this.terminated = true;
  }

  /** Answers the last command with every node at the origin. */
  finish() {
    const command = this.commands.at(-1);
    if (!command) {
      throw new Error("No layout command was posted.");
    }
    this.dispatchEvent(
      new MessageEvent("message", {
        data: {
          type: "done",
          runId: command.runId,
          positions: new Float64Array(2 * command.request.nodeIds.length),
        },
      }),
    );
  }
}

const RUN_OPTIONS: LayoutRunOptions = {
  layoutName: "DAGRE_TB",
  overrides: {},
  animate: false,
  fixedNodeIds: new Set<string>(),
};

const graphs: cytoscape.Core[] = [];

beforeEach(() => {
  FakeWorker.all = [];
  vi.stubGlobal("Worker", FakeWorker);
});

afterEach(() => {
  graphs.splice(0).forEach(cy => cy.destroy());
});

function createGraph() {
  const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
  graphs.push(cy);
  return cy;
}

function renderRunner(cy: cytoscape.Core) {
  const hook = renderHook(
    ({ cy }) => {
      const layoutStatus = useGraphLayoutStatus();
      return {
        runner: useLayoutRunner(cy),
        layoutStatus,
        layoutPhase: layoutStatus.phase,
      };
    },
    { wrapper: GraphProvider, initialProps: { cy } },
  );
  function runner() {
    const runner = hook.result.current.runner;
    if (!runner) {
      throw new Error("The runner hasn't started.");
    }
    return runner;
  }
  /** The run the graph provider shows. */
  function runId() {
    const status = hook.result.current.layoutStatus;
    if (status.phase === "idle") {
      throw new Error("No layout is running.");
    }
    return status.runId;
  }
  return { ...hook, runner, runId };
}

function onlyWorker(): FakeWorker {
  expect(FakeWorker.all).toHaveLength(1);
  return FakeWorker.all[0];
}

describe("useLayoutRunner", () => {
  test("reports its phase to the graph provider", async () => {
    const { result, runner } = renderRunner(createGraph());

    let run: Promise<void> = Promise.resolve();
    act(() => {
      run = runner().run(RUN_OPTIONS);
    });
    const whileRunning = result.current.layoutPhase;
    await act(async () => {
      onlyWorker().finish();
      await run;
    });

    expect({
      whileRunning,
      afterRun: result.current.layoutPhase,
    }).toStrictEqual({
      whileRunning: "computing",
      afterRun: "idle",
    });
  });

  test("reports applying to the graph provider once the result arrives", async () => {
    const { result, runner } = renderRunner(createGraph());

    let run: Promise<void> = Promise.resolve();
    act(() => {
      run = runner().run({ ...RUN_OPTIONS, animate: true });
    });
    const whileComputing = result.current.layoutPhase;
    act(() => {
      onlyWorker().finish();
    });
    const whileApplying = result.current.layoutPhase;
    await act(() => run);

    expect({ whileComputing, whileApplying }).toStrictEqual({
      whileComputing: "computing",
      whileApplying: "applying",
    });
  });

  test("stops the active run on cancel", async () => {
    const { result, runner, runId } = renderRunner(createGraph());

    let run: Promise<void> = Promise.resolve();
    act(() => {
      run = runner().run(RUN_OPTIONS);
    });
    let error: unknown;
    await act(async () => {
      runner().cancel(runId());
      error = await run.catch((error: unknown) => error);
    });

    expect({
      aborted: isCancellationError(error),
      layoutPhase: result.current.layoutPhase,
    }).toStrictEqual({ aborted: true, layoutPhase: "idle" });
  });

  test("stops the old graph's runner when the graph changes", async () => {
    const { rerender, runner } = renderRunner(createGraph());

    let run: Promise<void> = Promise.resolve();
    act(() => {
      run = runner().run(RUN_OPTIONS);
    });
    rerender({ cy: createGraph() });
    const error = await run.catch((error: unknown) => error);

    expect({
      aborted: isCancellationError(error),
      terminated: onlyWorker().terminated,
    }).toStrictEqual({ aborted: true, terminated: true });
  });

  test("stops the runner on unmount", () => {
    const { unmount, runner } = renderRunner(createGraph());

    act(() => {
      void runner()
        .run(RUN_OPTIONS)
        .catch(() => {});
    });
    unmount();

    expect(onlyWorker().terminated).toBe(true);
  });
});
