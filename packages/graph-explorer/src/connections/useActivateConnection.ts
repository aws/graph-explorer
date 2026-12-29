import { useAtomCallback } from "jotai/utils";
import { useCallback } from "react";

import { activeConnectionIdStorageAtom } from "@/core/StateProvider/activeConnectionStorage";
import useResetState from "@/core/StateProvider/useResetState";
import { logger } from "@/utils";

import type { ConnectionId } from "./types";

/**
 * Returns a callback that changes the active connection, or clears it with
 * `null`, and resets the state that belongs to the active connection: the
 * graph canvas, its graph session, and the restore offer. It is the only
 * writer of the active connection id, so no change can skip the reset.
 * Activating the connection that is already active is a no-op, so the session
 * survives.
 */
export default function useActivateConnection() {
  const resetState = useResetState();
  return useAtomCallback(
    useCallback(
      (get, set, connectionId: ConnectionId | null) => {
        if (get(activeConnectionIdStorageAtom) === connectionId) {
          return;
        }
        logger.debug("Setting active connection to", connectionId);
        set(activeConnectionIdStorageAtom, connectionId);
        resetState();
      },
      [resetState],
    ),
  );
}
