import { atom } from "jotai";

import type { EdgeId, VertexId } from "@/core";

/** The vertex or edge a Graph View details panel holds focus on. */
export type GraphViewFocusPin =
  | { type: "vertex"; id: VertexId }
  | { type: "edge"; id: EdgeId };

/** The Graph View's pinned focus, set by the Focus button in the details panel. */
export const graphViewFocusPinAtom = atom<GraphViewFocusPin | null>(null);
