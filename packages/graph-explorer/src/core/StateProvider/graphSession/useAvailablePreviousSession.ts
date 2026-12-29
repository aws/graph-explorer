import { useAtomValue } from "jotai";

import { activeGraphSessionAtom, restoreSessionStateAtom } from "./storage";

/** Returns the available previous session if it exists and no graph manipulations have been made in the current session. */
export function useAvailablePreviousSession() {
  const prevSession = useAtomValue(activeGraphSessionAtom);
  const restoreState = useAtomValue(restoreSessionStateAtom);

  if (!prevSession || restoreState.status === "settled") {
    return null;
  }

  if (prevSession.vertices.size === 0 && prevSession.edges.size === 0) {
    return null;
  }

  return prevSession;
}
