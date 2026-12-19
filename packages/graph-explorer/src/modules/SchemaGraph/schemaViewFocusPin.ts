import { atom } from "jotai";

import type { SchemaGraphSelectionItem } from "./SchemaGraph";

/** The Schema View's pinned focus, set by the Focus button in the details panel. */
export const schemaViewFocusPinAtom = atom<SchemaGraphSelectionItem | null>(
  null,
);
