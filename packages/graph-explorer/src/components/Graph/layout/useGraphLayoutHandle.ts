import type { LayoutName } from "@/core/graphLayout";

import type { LayoutsConfig } from "./layoutRequest";
import type { LayoutRunner } from "./LayoutRunner";

import { notifyLayoutError, reportLayoutRejection } from "./notifyLayoutError";

const NO_FIXED_NODES: ReadonlySet<string> = new Set<string>();

/** The layout members of a graph's `GraphRef`. */
export type GraphLayoutHandle = {
  runLayout(): Promise<void>;
  cancelLayout(runId: number): void;
};

/**
 * Gives a graph's `GraphRef` its layout members. `runLayout` resolves once
 * the run ends, stopped or not, and shows a toast for a failed run;
 * `cancelLayout` stops the run `runId` if it's still the current run.
 */
export function useGraphLayoutHandle({
  runner,
  layout,
  additionalLayoutsConfig,
  useAnimation,
}: {
  runner: LayoutRunner | undefined;
  layout: LayoutName;
  additionalLayoutsConfig: LayoutsConfig;
  useAnimation: boolean;
}): GraphLayoutHandle {
  return {
    async runLayout() {
      if (!runner) {
        return;
      }
      try {
        await runner.run({
          layoutName: layout,
          overrides: additionalLayoutsConfig[layout] ?? {},
          animate: useAnimation,
          fixedNodeIds: NO_FIXED_NODES,
        });
      } catch (error) {
        reportLayoutRejection(error, notifyLayoutError);
      }
    },
    cancelLayout(runId) {
      runner?.cancel(runId);
    },
  };
}
