import { useAtomValue } from "jotai";
import { useAtomCallback } from "jotai/utils";
import { useCallback } from "react";

import {
  activeConnectionIdAtom,
  allGraphSessionsAtom,
  savedConnectionsAtom,
  schemaAtom,
} from "@/core/StateProvider/storageAtoms";
import { logger } from "@/utils";

import type { ConnectionId } from "./types";

import useActivateConnection from "./useActivateConnection";

export function useDeleteConnection() {
  const activateConnection = useActivateConnection();
  return useAtomCallback(
    useCallback(
      (get, set, id: ConnectionId) => {
        logger.log("Deleting connection:", id);
        if (get(activeConnectionIdAtom) === id) {
          activateConnection(null);
        }

        set(savedConnectionsAtom, prevConnections => {
          const updatedConnections = new Map(prevConnections);
          updatedConnections.delete(id);
          return updatedConnections;
        });

        set(schemaAtom, prevSchemas => {
          const updatedSchemas = new Map(prevSchemas);
          updatedSchemas.delete(id);
          return updatedSchemas;
        });

        set(allGraphSessionsAtom, prev => {
          const updatedGraphs = new Map(prev);
          updatedGraphs.delete(id);
          return updatedGraphs;
        });
      },
      [activateConnection],
    ),
  );
}

export function useDeleteActiveConnection() {
  const activeConnectionId = useAtomValue(activeConnectionIdAtom);
  const deleteConnection = useDeleteConnection();

  return () => {
    if (!activeConnectionId) {
      return;
    }

    deleteConnection(activeConnectionId);
  };
}
