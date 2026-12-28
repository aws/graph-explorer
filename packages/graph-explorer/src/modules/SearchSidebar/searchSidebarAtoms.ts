import { atomWithReset } from "jotai/utils";

import { SEARCH_TOKENS } from "@/utils/constants";

// These atoms live apart from the sidebar components so that resetting state
// doesn't import the sidebar UI, which every test reaching
// `@/connections` would otherwise load.

/** The sidebar tab the user last selected. */
export const selectedTabAtom = atomWithReset("filter");

/**
 * Stores the current query text.
 *
 * This is used to restore the query text when the user switches tabs in the
 * sidebar, which forces React to create this view from scratch.
 */
export const queryTextAtom = atomWithReset("");

/** The inputs of the filter tab's keyword search. */
export const searchTermAtom = atomWithReset("");
export const selectedVertexTypeAtom = atomWithReset<string>(
  SEARCH_TOKENS.ALL_VERTEX_TYPES,
);
export const selectedAttributeAtom = atomWithReset<string>(
  SEARCH_TOKENS.NODE_ID,
);
export const partialMatchAtom = atomWithReset(false);
