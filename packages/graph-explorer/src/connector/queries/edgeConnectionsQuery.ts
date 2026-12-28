import { queryOptions } from "@tanstack/react-query";
import { atom } from "jotai";

import {
  activeConnectionIdAtom,
  activeSchemaAtom,
  type EdgeConnection,
  schemaAtom,
  type SchemaStorageModel,
} from "@/core";
import { sortedEdgeTypes } from "@/core/StateProvider/schema";
import { logger } from "@/utils";

import { getExplorer, getStore } from "./helpers";
import { schemaSyncQueryKey } from "./schemaSyncQuery";

/**
 * Fetches edge connections for the edge types in the active schema and persists
 * them to the local cache on success.
 *
 * Uses `staleTime: Infinity` so the query only runs when no cached data exists
 * for the given set of edge types, or when manually triggered via `refetch()`.
 *
 * On failure, persists `lastEdgeConnectionSyncFail` so the UI can show the
 * failure after a browser refresh and automatic retry is suppressed.
 *
 * A result is persisted only when no schema sync completed while it was in
 * flight, so a request for the edge types of an older schema never overwrites
 * the newer state.
 *
 * @param activeSchema - The active schema to derive edge types from. `undefined`
 *   disables the query.
 */
export function edgeConnectionsQuery(
  activeSchema: SchemaStorageModel | undefined,
) {
  // Sort edge types to keep the order consistent over time to increase the chance of hitting cache
  const edgeTypes = sortedEdgeTypes(activeSchema);

  return queryOptions({
    queryKey: ["schema", "edgeConnections", edgeTypes],
    staleTime: Infinity,
    retryOnMount: false,
    enabled: activeSchema != null && !activeSchema.lastEdgeConnectionSyncFail,
    initialData: activeSchema?.edgeConnections,
    queryFn: async ({ signal, meta, client }) => {
      const explorer = getExplorer(meta);
      const store = getStore(meta);
      const syncedAt = schemaSyncedAt(store.get(activeSchemaAtom));

      if (edgeTypes.length === 0) {
        logger.log(
          "Edge type list is empty, so writing empty edge connections list",
        );
        store.set(setEdgeConnectionsAtom, { syncedAt, edgeConnections: [] });
        return [];
      }

      logger.log("Fetching edge connections", edgeTypes);

      try {
        const results = await explorer.fetchEdgeConnections(
          { edgeTypes },
          { signal },
        );

        logger.debug(
          "Setting edge connections in store",
          results.edgeConnections,
        );
        const written = store.set(setEdgeConnectionsAtom, {
          syncedAt,
          edgeConnections: results.edgeConnections,
        });

        if (written) {
          // Update the cached schema for the schema sync query
          const newSchema = store.get(activeSchemaAtom);
          const connectionId = store.get(activeConnectionIdAtom);
          client.setQueryData(schemaSyncQueryKey(connectionId), newSchema);
        }

        return results.edgeConnections;
      } catch (error) {
        if (signal.aborted) {
          throw error;
        }
        logger.warn("Failed to discover edge connections", error);
        store.set(setEdgeConnectionSyncFailedAtom, syncedAt);
        throw error;
      }
    },
  });
}

/**
 * When the schema was last synced, which identifies the sync a request for
 * edge connections belongs to. Exploring the graph changes the stored schema
 * but not this value.
 */
function schemaSyncedAt(schema: SchemaStorageModel | undefined) {
  return schema?.lastUpdate?.getTime();
}

/**
 * Setter-only atom to update edge connections in the active schema. Writes
 * only when the stored schema is from the sync the request started under, and
 * returns whether it wrote.
 */
const setEdgeConnectionsAtom = atom(
  null,
  (
    get,
    set,
    {
      syncedAt,
      edgeConnections,
    }: { syncedAt: number | undefined; edgeConnections: EdgeConnection[] },
  ) => {
    const activeConnectionId = get(activeConnectionIdAtom);
    if (!activeConnectionId) {
      return false;
    }
    const activeSchema = get(schemaAtom).get(activeConnectionId);
    if (!activeSchema || schemaSyncedAt(activeSchema) !== syncedAt) {
      logger.log("Skipping edge connections from an earlier schema sync");
      return false;
    }
    set(schemaAtom, prev => {
      const updated = new Map(prev);
      updated.set(activeConnectionId, {
        ...activeSchema,
        edgeConnections,
        lastEdgeConnectionSyncFail: false,
      });
      return updated;
    });
    return true;
  },
);

/** Setter-only atom that marks edge connection sync as failed while preserving existing data. */
const setEdgeConnectionSyncFailedAtom = atom(
  null,
  (get, set, syncedAt: number | undefined) => {
    const id = get(activeConnectionIdAtom);
    if (!id) {
      logger.warn("Cannot update schema: no active configuration");
      return;
    }
    const existing = get(schemaAtom).get(id);
    if (existing && schemaSyncedAt(existing) !== syncedAt) {
      logger.log(
        "Skipping edge connection failure from an earlier schema sync",
      );
      return;
    }

    set(schemaAtom, prev => {
      const existing = prev.get(id);
      const updated = new Map(prev);
      updated.set(id, {
        ...existing,
        vertices: existing?.vertices ?? [],
        edges: existing?.edges ?? [],
        lastEdgeConnectionSyncFail: true,
      });
      return updated;
    });
  },
);
