import { useEffect, useEffectEvent, useState } from "react";

import type { CytoscapeType } from "../Graph.model";

import { useSetGraphLayoutPhase } from "../GraphContext";
import { LayoutRunner } from "./LayoutRunner";
import { createWorkerTransport } from "./layoutTransport";

/**
 * Gives a graph its own layout runner, disposed with the graph, and reports
 * its phase to the graph's `GraphProvider` and when it starts and stops
 * running to `onRunningChange`.
 */
export function useLayoutRunner(
  cy: CytoscapeType | undefined,
  onRunningChange: (running: boolean) => void,
): LayoutRunner | undefined {
  const [runner, setRunner] = useState<LayoutRunner | undefined>();
  const setLayoutPhase = useSetGraphLayoutPhase();
  const onRunningChangeEvent = useEffectEvent(onRunningChange);

  useEffect(() => {
    if (!cy) {
      return;
    }
    let running = false;
    const runner = new LayoutRunner({
      cy,
      createTransport: createWorkerTransport,
      onPhaseChange: phase => {
        setLayoutPhase(phase);
        const nowRunning = phase !== "idle";
        if (nowRunning !== running) {
          running = nowRunning;
          onRunningChangeEvent(running);
        }
      },
    });
    // oxlint-disable-next-line react-compiler/set-state-in-effect -- the runner owns a worker, an external system; setRunner synchronizes it
    setRunner(runner);

    return () => {
      runner.dispose();
      setRunner(undefined);
    };
  }, [cy, setLayoutPhase]);

  return runner;
}
