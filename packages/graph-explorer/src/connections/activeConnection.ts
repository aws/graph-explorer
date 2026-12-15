import { atom, useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { isEqual } from "lodash";

import {
  activeConnectionIdAtom,
  savedConnectionsAtom,
} from "@/core/StateProvider/storageAtoms";

import { normalizeConnection } from "./normalizeConnection";

/** Gets the active saved connection, or null. */
export const activeSavedConnectionSelector = atom(get => {
  const connectionMap = get(savedConnectionsAtom);
  const id = get(activeConnectionIdAtom);
  // The id may point at a connection deleted in another tab, so a map miss
  // resolves to null (no active connection) rather than a dangling pointer.
  return (id && connectionMap.get(id)) ?? null;
});

/** Gets the active saved connection, or null when none is active. */
export function useActiveSavedConnection() {
  return useAtomValue(activeSavedConnectionSelector);
}

// Built once: a selectAtom made inside a getter is a new dependency on every
// read, and some Jotai versions leave it unmounted.
const activeConnectionConfigSelector = selectAtom(
  activeSavedConnectionSelector,
  c => c?.connection,
  isEqual,
);

export const activeConnectionAtom = atom(get => {
  const connection = get(activeConnectionConfigSelector);
  if (!connection) {
    return null;
  }
  return normalizeConnection(connection);
});

export const queryEngineSelector = selectAtom(
  activeConnectionAtom,
  c => c?.queryEngine ?? "gremlin",
);

export function useQueryEngine() {
  return useAtomValue(queryEngineSelector);
}
