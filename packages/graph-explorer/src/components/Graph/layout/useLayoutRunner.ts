import { useEffect, useState } from "react";

import type { CytoscapeType } from "../Graph.model";

import { useSetGraphLayoutPhase } from "../GraphContext";
import { LayoutRunner } from "./LayoutRunner";
import { createWorkerTransport } from "./layoutTransport";

/**
 * Gives a graph its own layout runner, disposed with the graph, and reports
 * its phase to the graph's `GraphProvider`.
 */
export function useLayoutRunner(
  cy: CytoscapeType | undefined,
): LayoutRunner | undefined {
  const [runner, setRunner] = useState<LayoutRunner | undefined>();
  const setLayoutPhase = useSetGraphLayoutPhase();

  useEffect(() => {
    if (!cy) {
      return;
    }
    const runner = new LayoutRunner({
      cy,
      createTransport: createWorkerTransport,
      onPhaseChange: setLayoutPhase,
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
