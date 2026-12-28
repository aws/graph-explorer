import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";

import { useActiveSavedConnection } from "@/connections";
import {
  edgeConnectionsQuery,
  schemaSyncQuery,
  schemaSyncQueryKey,
} from "@/connector";
import { activeConnectionIdAtom, maybeActiveSchemaAtom } from "@/core";
import { logger } from "@/utils";

/** Returns true if any schema sync query is running. Will not trigger the query to run. */
export function useIsSyncing() {
  return useIsFetching({ queryKey: ["schema"] }) > 0;
}

/** Returns a function that cancels all in-flight schema sync queries. */
export function useCancelSchemaSync() {
  const queryClient = useQueryClient();
  return () => {
    logger.log("Cancelling schema sync");
    return queryClient.cancelQueries({ queryKey: ["schema"] });
  };
}

/**
 * Subscribes to the schema discovery and edge connection discovery queries.
 *
 * Both queries use `staleTime: Infinity` and `initialData` from the Jotai
 * store. This means:
 * - If a synced schema exists in localforage, it seeds the query cache and no
 *   fetch occurs.
 * - If none exists, TanStack Query fetches automatically unless the last sync
 *   failed.
 * - Manual refetch is available via `refreshSchema()`.
 * - On refetch failure, TanStack Query preserves the previous successful data.
 */
export function useSchemaSync() {
  const queryClient = useQueryClient();
  const savedConnection = useActiveSavedConnection();
  // Read the atom directly instead of useMaybeActiveSchema() because that hook
  // wraps the value in useDeferredValue, which delays the update by one render.
  // The schema and connectionId must update in the same render so the query
  // options stay consistent when switching connections.
  const activeSchema = useAtomValue(maybeActiveSchemaAtom);
  const connectionId = useAtomValue(activeConnectionIdAtom);

  const schemaDiscoveryQuery = useQuery(
    schemaSyncQuery({
      connectionId,
      activeSchema,
      hasConnection: savedConnection != null,
    }),
  );
  const edgeDiscoveryQuery = useQuery(
    edgeConnectionsQuery(schemaDiscoveryQuery.data),
  );

  const isFetching =
    schemaDiscoveryQuery.isFetching || edgeDiscoveryQuery.isFetching;

  /**
   * Refetches the schema, then the edge connections for the edge types that
   * schema returned. The edge query this render observes is keyed on the edge
   * types from before the refresh, so the edge phase runs on the fresh schema
   * instead of refetching that query.
   */
  const refreshSchema = async () => {
    logger.log("Refreshing schema");
    const previousSchema = queryClient.getQueryData(
      schemaSyncQueryKey(connectionId),
    );
    const result = await schemaDiscoveryQuery.refetch();
    // A failed schema fetch leaves the previous schema in place, whose edge
    // types this render's edge query is keyed on, so refresh that query.
    if (result.isError) {
      await edgeDiscoveryQuery.refetch();
      return;
    }
    // A cancelled schema fetch leaves the previous data in place, so there is
    // no new schema to discover edge connections for.
    if (!result.data || result.data === previousSchema) {
      return;
    }
    const edgeQuery = edgeConnectionsQuery(result.data);
    // The sync cleared the stored edge connections, so drop any result an
    // earlier sync cached for these edge types. Otherwise a cancel reverts the
    // query to that result while the stored value stays empty.
    if (!result.data.edgeConnections) {
      queryClient.removeQueries({ queryKey: edgeQuery.queryKey, exact: true });
    }
    // The edge query holds any error, so the prefetch needs no handling here.
    await queryClient.prefetchQuery({ ...edgeQuery, staleTime: 0 });
  };

  /**
   * Whether the last schema sync failed. Read from the stored schema so the
   * failure survives a reload, when the query holds no error and is disabled.
   */
  const lastSyncFailed =
    schemaDiscoveryQuery.isError || activeSchema?.lastSyncFail === true;

  return {
    /** Query state for schema discovery */
    schemaDiscoveryQuery,
    /** Query state for edge connection discovery */
    edgeDiscoveryQuery,
    /** Refetches both schema and edge connections */
    refreshSchema,
    /** True if either query is fetching */
    isFetching,
    lastSyncFailed,
  };
}
