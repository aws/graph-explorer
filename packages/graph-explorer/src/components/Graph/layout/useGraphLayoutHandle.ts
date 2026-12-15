import type { LayoutName } from "@/core/graphLayout";

import type { LayoutError } from "./LayoutError";
import type { LayoutsConfig } from "./layoutRequest";
import type { LayoutRunner } from "./LayoutRunner";

import { notifyLayoutError, reportLayoutRejection } from "./notifyLayoutError";

const NO_FIXED_NODES: ReadonlySet<string> = new Set<string>();

/** The layout members of a graph's `GraphRef`. */
export type GraphLayoutHandle = {
  runLayout(): Promise<void>;
  cancelLayout(): void;
};

/**
 * Gives a graph's `GraphRef` its layout members. `runLayout` resolves once
 * the run ends, stopped or not, and sends a failed run to `onLayoutError`, or
 * to a toast without one; `cancelLayout` stops the current run.
 */
export function useGraphLayoutHandle({
  runner,
  layout,
  additionalLayoutsConfig,
  useAnimation,
  onLayoutError,
}: {
  runner: LayoutRunner | undefined;
  layout: LayoutName;
  additionalLayoutsConfig: LayoutsConfig;
  useAnimation: boolean;
  onLayoutError?: (error: LayoutError) => void;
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
        reportLayoutRejection(error, onLayoutError ?? notifyLayoutError);
      }
    },
    cancelLayout() {
      runner?.cancel();
    },
  };
}
