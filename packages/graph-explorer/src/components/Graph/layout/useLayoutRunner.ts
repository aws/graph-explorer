import { useEffect, useState } from "react";

import type { CytoscapeType } from "../Graph.model";

import { useSetGraphLayoutStatus } from "../GraphContext";
import { LayoutRunner } from "./LayoutRunner";
import { createWorkerTransport } from "./layoutTransport";

/**
 * Gives a graph its own layout runner, disposed with the graph, and reports
 * its status to the graph's `GraphProvider`.
 */
export function useLayoutRunner(
  cy: CytoscapeType | undefined,
): LayoutRunner | undefined {
  const [runner, setRunner] = useState<LayoutRunner | undefined>();
  const setLayoutStatus = useSetGraphLayoutStatus();

  useEffect(() => {
    if (!cy) {
      return;
    }
    const runner = new LayoutRunner({
      cy,
      createTransport: createWorkerTransport,
      onStatusChange: setLayoutStatus,
    });
    // oxlint-disable-next-line react-compiler/set-state-in-effect -- the runner owns a worker, an external system; setRunner synchronizes it
    setRunner(runner);

    return () => {
      runner.dispose();
      setRunner(undefined);
    };
  }, [cy, setLayoutStatus]);

  return runner;
}
