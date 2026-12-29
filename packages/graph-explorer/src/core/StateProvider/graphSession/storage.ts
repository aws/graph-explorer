import { atom } from "jotai";
import { atomWithReset, RESET } from "jotai/utils";

import { activeConnectionIdAtom, allGraphSessionsAtom } from "@/core";
import { type LayoutName, optionalLayoutNameSchema } from "@/core/graphLayout";

import type { EdgeId, VertexId } from "../../entities";

/** A model for the graph data that is stored in local storage. */
export type GraphSessionStorageModel = {
  vertices: Set<VertexId>;
  edges: Set<EdgeId>;
  /** Absent when the Session predates saving the layout or names one this build lacks. */
  layout?: LayoutName;
};

/**
 * Where the active connection's stored Session stands against the canvas.
 *
 * - `offered`: the stored Session is not on the canvas yet and can be restored.
 * - `restoring`: a restore of `session` is in flight. Edits union with it, so a
 *   failed restore keeps its ids.
 * - `settled`: the canvas is the Session, because the user restored it, edited
 *   the canvas, or cleared it.
 *
 * Held in memory only. Resetting it returns to `offered`, which drops the
 * write of any restore still in flight.
 */
export type RestoreSessionState =
  | { status: "offered" }
  | { status: "restoring"; session: GraphSessionStorageModel }
  | { status: "settled" };

export const restoreSessionStateAtom = atomWithReset<RestoreSessionState>({
  status: "offered",
});

/** Gets or sets the active connection's graph session data. */
export const activeGraphSessionAtom = atom(
  get => {
    const connectionId = get(activeConnectionIdAtom);

    if (!connectionId) {
      return null;
    }

    const graphs = get(allGraphSessionsAtom);
    const stored = graphs.get(connectionId);

    if (!stored) {
      return null;
    }

    return {
      ...stored,
      layout: optionalLayoutNameSchema.parse(stored.layout),
    };
  },
  (get, set, newValue: GraphSessionStorageModel | typeof RESET) => {
    const graphs = get(allGraphSessionsAtom);
    const connectionId = get(activeConnectionIdAtom);

    // Do nothing if there is no active connection
    if (!connectionId) {
      return;
    }

    const newGraphs = new Map(graphs);

    // Delete the active graph if we receive a default value
    if (newValue === RESET || !newValue) {
      newGraphs.delete(connectionId);
      set(allGraphSessionsAtom, newGraphs);
      return;
    }

    newGraphs.set(connectionId, newValue);
    set(allGraphSessionsAtom, newGraphs);
  },
);
