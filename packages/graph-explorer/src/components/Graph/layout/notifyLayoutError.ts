import { toast } from "sonner";

import { logger } from "@/utils";
import { isCancellationError } from "@/utils/isCancellationError";

import { LayoutError } from "./LayoutError";

/** Logs a failed layout and tells the user with a toast. */
export function notifyLayoutError(error: LayoutError): void {
  logger.error("Layout failed", error);
  // One id, so repeated failures replace the toast instead of stacking.
  toast.error("Layout failed", {
    id: "layout-failed",
    description:
      "Graph Explorer couldn't arrange the graph with this layout. Try a different layout.",
  });
}

/**
 * Handles a rejected layout run: ignores an aborted run, sends a
 * `LayoutError` to `onError`, and rethrows anything else.
 */
export function reportLayoutRejection(
  error: unknown,
  onError: (error: LayoutError) => void,
): void {
  if (isCancellationError(error)) {
    return;
  }
  if (!(error instanceof LayoutError)) {
    throw error;
  }
  onError(error);
}
