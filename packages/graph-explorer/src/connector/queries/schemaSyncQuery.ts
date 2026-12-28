import { queryOptions } from "@tanstack/react-query";
import { atom } from "jotai";

import type { ConnectionId } from "@/connections";

import { activeConnectionIdAtom, schemaAtom } from "@/core";
import {
  activeSchemaAtom,
  generateSchemaPrefixes,
  getSchemaUris,
  isSameEdgeTypes,
  isSyncedSchema,
  sortedEdgeTypes,
  type SchemaStorageModel,
} from "@/core/StateProvider/schema";
import { logger } from "@/utils";

import type { SchemaResponse } from "../useGEFetchTypes";

import { getExplorer, getStore } from "./helpers";

/** Returns the query key for the schema sync query for the given connection. */
export function schemaSyncQueryKey(connectionId: ConnectionId | null) {
  return ["schema", "discovery", connectionId] as const;
}

/**
 * Fetches the schema from the given explorer and persists it to the local cache on success.
 *
 * Uses `staleTime: Infinity` so the query only runs when no cached data exists
 * or when manually triggered via `refetch()`.
 *
 * On failure, persists `lastSyncFail` so the UI can show the failure after
 * a browser refresh and automatic retry is suppressed.
 */
export function schemaSyncQuery({
  connectionId,
  activeSchema,
  hasConnection,
}: {
  connectionId: ConnectionId | null;
  activeSchema: SchemaStorageModel | undefined;
  hasConnection: boolean;
}) {
  return queryOptions({
    queryKey: schemaSyncQueryKey(connectionId),
    staleTime: Infinity,
    retryOnMount: false,
    // A failed first sync persists a schema that was never synced. Seeding
    // from it would replace the error the query already holds.
    initialData: isSyncedSchema(activeSchema) ? activeSchema : undefined,
    enabled: hasConnection && !activeSchema?.lastSyncFail,
    queryFn: async ({ signal, meta }) => {
      const explorer = getExplorer(meta);
      const store = getStore(meta);

      try {
        const schema = await explorer.fetchSchema({ signal });

        // Persist the schema to the local cache
        store.set(replaceSchemaAtom, schema);
        const newSchema = store.get(activeSchemaAtom);
        return newSchema;
      } catch (error) {
        if (signal.aborted) {
          throw error;
        }
        store.set(setSyncFailedAtom);
        throw error;
      }
    },
  });
}

/**
 * Setter-only atom that replaces the stored schema with the given schema
 * response.
 *
 * Keeps the user's custom prefixes and regenerates the inferred ones. A
 * generated prefix never takes a custom prefix's namespace or name.
 */
const replaceSchemaAtom = atom(null, (get, set, schema: SchemaResponse) => {
  const id = get(activeConnectionIdAtom);
  if (!id) {
    logger.warn("Cannot update schema: no active configuration");
    return;
  }

  set(schemaAtom, prev => {
    const customPrefixes = (prev.get(id)?.prefixes ?? []).filter(
      p => !p.__inferred,
    );
    const generatedPrefixes = generateSchemaPrefixes(
      getSchemaUris(schema),
      customPrefixes,
    );

    // Edge connections belong to one set of edge types, the key of the edge
    // connections query. Keep them while that set is unchanged so the stored
    // value and that query's cache agree, even when the edge sync that follows
    // is cancelled or fails.
    const existing = prev.get(id);
    const edgeState = isSameEdgeTypes(
      sortedEdgeTypes(existing),
      sortedEdgeTypes(schema),
    )
      ? {
          edgeConnections: existing?.edgeConnections,
          lastEdgeConnectionSyncFail: existing?.lastEdgeConnectionSyncFail,
        }
      : { edgeConnections: undefined, lastEdgeConnectionSyncFail: false };

    const updated = new Map(prev);
    updated.set(id, {
      ...schema,
      prefixes: [...customPrefixes, ...generatedPrefixes],
      ...edgeState,

      // Mark as completed successfully
      lastUpdate: new Date(),
      lastSyncFail: false,
    });
    return updated;
  });
});

/** Setter-only atom that marks the last schema sync as failed while preserving existing data. */
const setSyncFailedAtom = atom(null, (get, set) => {
  const id = get(activeConnectionIdAtom);
  if (!id) {
    logger.warn("Cannot update schema: no active configuration");
    return;
  }

  set(schemaAtom, prev => {
    const existing = prev.get(id);
    const updated = new Map(prev);
    updated.set(id, {
      ...existing,
      vertices: existing?.vertices ?? [],
      edges: existing?.edges ?? [],
      lastSyncFail: true,
    });
    return updated;
  });
});
