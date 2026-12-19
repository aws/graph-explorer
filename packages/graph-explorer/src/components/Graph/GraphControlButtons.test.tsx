// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  Profiler,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vite-plus/test";

import { TooltipProvider } from "@/components";

import type { GraphRef } from "./Graph";
import type { LayoutPhase } from "./layout/LayoutRunner";

import {
  GraphProvider,
  useGraphLayoutStatus,
  useGraphRef,
  useSetGraphLayoutStatus,
} from "./GraphContext";
import { RerunLayoutButton } from "./GraphControlButtons";
import { useGraphGlobalActions } from "./useGraphGlobalActions";

function FakeGraph({
  phase,
  runId,
  runLayout,
  cancelLayout,
}: {
  phase: LayoutPhase;
  runId: number;
  runLayout: GraphRef["runLayout"];
  cancelLayout: GraphRef["cancelLayout"];
}) {
  const graphRef = useGraphRef();
  const setLayoutStatus = useSetGraphLayoutStatus();
  useImperativeHandle(graphRef, () => ({ runLayout, cancelLayout }), [
    runLayout,
    cancelLayout,
  ]);
  useEffect(() => {
    setLayoutStatus(phase === "idle" ? { phase } : { phase, runId });
  }, [phase, runId, setLayoutStatus]);
  return null;
}

function GraphWithButton({
  phase,
  runId = 1,
  runLayout = vi.fn(() => Promise.resolve()),
  cancelLayout = vi.fn(),
  children,
}: {
  phase: LayoutPhase;
  /** The run the phase belongs to, while one runs. */
  runId?: number;
  runLayout?: GraphRef["runLayout"];
  cancelLayout?: GraphRef["cancelLayout"];
  children?: React.ReactNode;
}) {
  return (
    <GraphProvider>
      <FakeGraph
        phase={phase}
        runId={runId}
        runLayout={runLayout}
        cancelLayout={cancelLayout}
      />
      <RerunLayoutButton />
      {children}
    </GraphProvider>
  );
}

/**
 * Clicks the button in the commit where the graph's run ends, before that
 * commit's passive effects run.
 */
function ClickWhenRunEnds() {
  const layoutPhase = useGraphLayoutStatus().phase;
  const wasRunning = useRef(false);
  useLayoutEffect(() => {
    if (wasRunning.current && layoutPhase === "idle") {
      screen.getByRole("button").click();
    }
    wasRunning.current = layoutPhase !== "idle";
  }, [layoutPhase]);
  return null;
}

function renderButton(props: Parameters<typeof GraphWithButton>[0]) {
  return render(
    <TooltipProvider>
      <GraphWithButton {...props} />
    </TooltipProvider>,
  );
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function buttonLabel() {
  return screen.getByRole("button").getAttribute("aria-label");
}

function rerenderButton(
  rerender: (ui: React.ReactNode) => void,
  props: Parameters<typeof GraphWithButton>[0],
) {
  rerender(
    <TooltipProvider>
      <GraphWithButton {...props} />
    </TooltipProvider>,
  );
}

describe("RerunLayoutButton", () => {
  test("re-runs the layout when idle", async () => {
    const runLayout = vi.fn(() => Promise.resolve());
    renderButton({ phase: "idle", runLayout });

    await userEvent.click(
      screen.getByRole("button", { name: "Re-run Layout" }),
    );

    expect(runLayout).toHaveBeenCalledTimes(1);
  });

  test("stops the layout while it runs", async () => {
    const runLayout = vi.fn(() => Promise.resolve());
    const cancelLayout = vi.fn();
    renderButton({ phase: "computing", runLayout, cancelLayout });

    await userEvent.click(
      await screen.findByRole("button", { name: "Stop Layout" }),
    );

    expect({
      cancels: cancelLayout.mock.calls.length,
      runs: runLayout.mock.calls.length,
    }).toStrictEqual({ cancels: 1, runs: 0 });
  });

  test("returns to Re-run Layout when the run ends", async () => {
    const { rerender } = renderButton({ phase: "computing" });
    await screen.findByRole("button", { name: "Stop Layout" });

    rerender(
      <TooltipProvider>
        <GraphWithButton phase="idle" />
      </TooltipProvider>,
    );

    expect(
      await screen.findByRole("button", { name: "Re-run Layout" }),
    ).toBeInTheDocument();
  });

  test("re-renders no other user of the graph's actions or ref when the layout phase changes", async () => {
    const onActionsRender = vi.fn();
    const onRefRender = vi.fn();
    function UsesActions() {
      useGraphGlobalActions();
      return null;
    }
    function UsesRef() {
      useGraphRef();
      return null;
    }
    const children = (
      <>
        <Profiler id="actions" onRender={onActionsRender}>
          <UsesActions />
        </Profiler>
        <Profiler id="ref" onRender={onRefRender}>
          <UsesRef />
        </Profiler>
      </>
    );
    const { rerender } = renderButton({ phase: "idle", children });
    const rendersBefore = {
      actions: onActionsRender.mock.calls.length,
      ref: onRefRender.mock.calls.length,
    };

    rerenderButton(rerender, { phase: "computing", children });
    await screen.findByRole("button", { name: "Stop Layout" });
    rerenderButton(rerender, { phase: "idle", children });
    await screen.findByRole("button", { name: "Re-run Layout" });

    expect({
      actions: onActionsRender.mock.calls.length,
      ref: onRefRender.mock.calls.length,
    }).toStrictEqual(rendersBefore);
  });

  test("keeps two graphs' running state apart", async () => {
    render(
      <TooltipProvider>
        <GraphWithButton phase="computing" />
        <GraphWithButton phase="idle" />
      </TooltipProvider>,
    );

    await screen.findByRole("button", { name: "Stop Layout" });

    expect(
      screen
        .getAllByRole("button")
        .map(button => button.getAttribute("aria-label")),
    ).toStrictEqual(["Stop Layout", "Re-run Layout"]);
  });

  describe("the 400 ms wait before Stop Layout", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    test("keeps Re-run Layout for a run that ends sooner", () => {
      const { rerender } = renderButton({ phase: "computing" });
      advance(399);
      const whileRunning = buttonLabel();
      rerenderButton(rerender, { phase: "idle" });
      advance(1000);

      expect({ whileRunning, after: buttonLabel() }).toStrictEqual({
        whileRunning: "Re-run Layout",
        after: "Re-run Layout",
      });
    });

    test("shows Stop Layout once the run passes 400 ms", () => {
      renderButton({ phase: "computing" });
      advance(400);

      expect(buttonLabel()).toBe("Stop Layout");
    });

    test("keeps Re-run Layout through the animation of a quick result", () => {
      const { rerender } = renderButton({ phase: "computing" });
      advance(100);
      rerenderButton(rerender, { phase: "applying" });
      advance(500);
      const whileApplying = buttonLabel();
      rerenderButton(rerender, { phase: "idle" });

      expect({ whileApplying, after: buttonLabel() }).toStrictEqual({
        whileApplying: "Re-run Layout",
        after: "Re-run Layout",
      });
    });

    test("keeps Stop Layout through the animation of a slow result", () => {
      const { rerender } = renderButton({ phase: "computing" });
      advance(400);
      rerenderButton(rerender, { phase: "applying" });
      advance(500);
      const whileApplying = buttonLabel();
      rerenderButton(rerender, { phase: "idle" });

      expect({ whileApplying, after: buttonLabel() }).toStrictEqual({
        whileApplying: "Stop Layout",
        after: "Re-run Layout",
      });
    });

    test("starts the wait again for the next run", () => {
      const { rerender } = renderButton({ phase: "computing" });
      advance(500);
      rerenderButton(rerender, { phase: "idle" });
      rerenderButton(rerender, { phase: "computing", runId: 2 });
      const atStart = buttonLabel();
      advance(400);

      expect({ atStart, after: buttonLabel() }).toStrictEqual({
        atStart: "Re-run Layout",
        after: "Stop Layout",
      });
    });

    test("drops a quick run's wait when the next run starts", () => {
      const { rerender } = renderButton({ phase: "computing" });
      advance(300);
      rerenderButton(rerender, { phase: "idle" });
      rerenderButton(rerender, { phase: "computing", runId: 2 });
      advance(300);
      const atThreeHundred = buttonLabel();
      advance(100);

      expect({ atThreeHundred, atFourHundred: buttonLabel() }).toStrictEqual({
        atThreeHundred: "Re-run Layout",
        atFourHundred: "Stop Layout",
      });
    });

    test("starts the wait again when a newer run replaces a computing run", () => {
      const { rerender } = renderButton({ phase: "computing" });
      advance(350);
      rerenderButton(rerender, { phase: "computing", runId: 2 });
      advance(50);
      const atFourHundred = buttonLabel();
      advance(350);

      expect({
        atFourHundred,
        atNewRunsFourHundred: buttonLabel(),
      }).toStrictEqual({
        atFourHundred: "Re-run Layout",
        atNewRunsFourHundred: "Stop Layout",
      });
    });

    test.each(["computing", "applying"] as const)(
      "keeps Stop Layout, for the newer run, when it replaces a run that shows it while %s",
      phase => {
        const cancelLayout = vi.fn();
        const { rerender } = renderButton({ phase: "computing", cancelLayout });
        advance(400);
        rerenderButton(rerender, { phase, cancelLayout });
        rerenderButton(rerender, {
          phase: "computing",
          runId: 2,
          cancelLayout,
        });
        const atReplacement = buttonLabel();

        fireEvent.click(screen.getByRole("button"));

        expect({
          atReplacement,
          cancels: cancelLayout.mock.calls,
        }).toStrictEqual({ atReplacement: "Stop Layout", cancels: [[2]] });
      },
    );

    test("stops the run it shows Stop Layout for", () => {
      const cancelLayout = vi.fn();
      renderButton({ phase: "computing", runId: 7, cancelLayout });
      advance(400);

      fireEvent.click(screen.getByRole("button"));

      expect(cancelLayout.mock.calls).toStrictEqual([[7]]);
    });

    test("re-runs the layout when clicked", () => {
      const runLayout = vi.fn(() => Promise.resolve());
      const cancelLayout = vi.fn();
      renderButton({ phase: "computing", runLayout, cancelLayout });

      fireEvent.click(screen.getByRole("button"));

      expect({
        runs: runLayout.mock.calls.length,
        cancels: cancelLayout.mock.calls.length,
      }).toStrictEqual({ runs: 1, cancels: 0 });
    });
  });

  describe("the pause after Stop Layout turns back", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    function stopThenEnd(children?: React.ReactNode) {
      const runLayout = vi.fn(() => Promise.resolve());
      const cancelLayout = vi.fn();
      const props = { runLayout, cancelLayout, children };
      const { rerender } = renderButton({ ...props, phase: "computing" });
      advance(400);
      rerenderButton(rerender, { ...props, phase: "idle" });
      return {
        runLayout,
        cancelLayout,
        startRun: () =>
          rerenderButton(rerender, { ...props, phase: "computing", runId: 2 }),
      };
    }

    test("ignores a click in the commit where Stop Layout turns back", () => {
      const { runLayout, cancelLayout } = stopThenEnd(<ClickWhenRunEnds />);

      expect({
        label: buttonLabel(),
        runs: runLayout.mock.calls.length,
        cancels: cancelLayout.mock.calls.length,
      }).toStrictEqual({ label: "Re-run Layout", runs: 0, cancels: 0 });
    });

    test("ignores a click just after Stop Layout turns back", () => {
      const { runLayout, cancelLayout } = stopThenEnd();
      advance(299);

      fireEvent.click(screen.getByRole("button"));

      expect({
        label: buttonLabel(),
        runs: runLayout.mock.calls.length,
        cancels: cancelLayout.mock.calls.length,
      }).toStrictEqual({ label: "Re-run Layout", runs: 0, cancels: 0 });
    });

    test("re-runs the layout once the pause ends", () => {
      const { runLayout } = stopThenEnd();
      advance(300);

      fireEvent.click(screen.getByRole("button"));

      expect(runLayout).toHaveBeenCalledTimes(1);
    });

    test("ends the pause after 300 ms even if the system clock moves back", () => {
      const { runLayout } = stopThenEnd();
      vi.setSystemTime(Date.now() - 60 * 60 * 1000);
      advance(300);

      fireEvent.click(screen.getByRole("button"));

      expect(runLayout).toHaveBeenCalledTimes(1);
    });

    test("re-runs the layout on a click while a run started in the pause computes", () => {
      const { runLayout, startRun } = stopThenEnd();
      advance(100);
      startRun();

      fireEvent.click(screen.getByRole("button"));

      expect(runLayout).toHaveBeenCalledTimes(1);
    });

    test("shows Stop Layout for a run started in the pause at its own 400 ms", () => {
      const { runLayout, cancelLayout, startRun } = stopThenEnd();
      advance(100);
      startRun();
      advance(399);
      const atThreeNinetyNine = buttonLabel();
      advance(1);
      const atFourHundred = buttonLabel();

      fireEvent.click(screen.getByRole("button"));

      expect({
        atThreeNinetyNine,
        atFourHundred,
        runs: runLayout.mock.calls.length,
        cancels: cancelLayout.mock.calls.length,
      }).toStrictEqual({
        atThreeNinetyNine: "Re-run Layout",
        atFourHundred: "Stop Layout",
        runs: 0,
        cancels: 1,
      });
    });

    test("stops the layout as soon as Stop Layout shows", () => {
      const runLayout = vi.fn(() => Promise.resolve());
      const cancelLayout = vi.fn();
      renderButton({ phase: "computing", runLayout, cancelLayout });
      advance(400);

      fireEvent.click(screen.getByRole("button"));

      expect({
        runs: runLayout.mock.calls.length,
        cancels: cancelLayout.mock.calls.length,
      }).toStrictEqual({ runs: 0, cancels: 1 });
    });

    test("re-runs the layout at once after a run that never showed Stop Layout", () => {
      const runLayout = vi.fn(() => Promise.resolve());
      const { rerender } = renderButton({ phase: "computing", runLayout });
      advance(100);
      rerenderButton(rerender, { phase: "idle", runLayout });

      fireEvent.click(screen.getByRole("button"));

      expect(runLayout).toHaveBeenCalledTimes(1);
    });
  });
});
