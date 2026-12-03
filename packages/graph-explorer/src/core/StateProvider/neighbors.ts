import { useQuery, useQueryClient } from "@tanstack/react-query";
import { atom, useAtomValue } from "jotai";
import { atomFamily } from "jotai-family";
import { useAtomCallback } from "jotai/utils";
import { useCallback, useMemo } from "react";

import type { Vertex, VertexId, VertexType } from "@/core";

import { bulkNeighborCountsQuery, neighborsCountQuery } from "@/connector";

import { edgesAtom } from "./edges";
import { nodesAtom } from "./nodes";

export type NeighborCounts = {
  all: number;
  fetched: number;
  unfetched: number;
  byType: Map<VertexType, { all: number; fetched: number; unfetched: number }>;
};

const defaultNeighborCounts: NeighborCounts = {
  all: 0,
  fetched: 0,
  unfetched: 0,
  byType: new Map(),
};

/** Represents the minimum information needed about a neighbor to calculate the neighbor counts. */
export type NeighborStub = {
  id: VertexId;
  types: string[];
};

/**
 * Provides a callback to fetch the neighbor counts for a given vertex.
 * @returns The neighbor counts for the given vertex.
 */
export function useNeighborsCallback() {
  const queryClient = useQueryClient();

  return useAtomCallback(
    useCallback(
      async (get, _set, vertexId: VertexId) => {
        const fetchedNeighbors = get(fetchedNeighborsSelector(vertexId));
        const response = await queryClient.fetchQuery(
          neighborsCountQuery(vertexId),
        );

        const neighbors = calculateNeighbors(
          response.totalCount,
          response.counts,
          fetchedNeighbors,
        );

        return neighbors;
      },
      [queryClient],
    ),
  );
}

/**
 * Provides the neighbor counts for a given vertex ID.
 * @param vertexId The vertex ID for which to fetch the neighbor counts.
 * @returns The neighbor counts for the given vertex.
 */
export function useNeighbors(vertexId: VertexId) {
  const fetchedNeighbors = useAtomValue(fetchedNeighborsSelector(vertexId));
  const query = useQuery(neighborsCountQuery(vertexId));

  if (!query.data) {
    return defaultNeighborCounts;
  }

  const neighbors = calculateNeighbors(
    query.data.totalCount,
    query.data.counts,
    fetchedNeighbors,
  );

  return neighbors;
}

/**
 * Provides the neighbor counts for a given vertex ID and neighbor type.
 * @param vertexId The vertex ID for which to fetch the neighbors counts.
 * @param type The neighbor type for which to fetch the neighbors counts.
 * @returns The neighbor counts for the given vertex and neighbor type.
 */
export function useNeighborByType(vertexId: VertexId, type: VertexType) {
  const neighbors = useNeighbors(vertexId)?.byType.get(type);
  if (!neighbors) {
    return { all: 0, fetched: 0, unfetched: 0 };
  }
  return neighbors;
}

export function useAllNeighbors() {
  const vertices = useAtomValue(nodesAtom);
  const vertexIds = useMemo(() => Array.from(vertices.keys()), [vertices]);

  const queryClient = useQueryClient();
  const fetchedNeighbors = useAtomValue(allFetchedNeighborsAtom);
  const { data } = useQuery(bulkNeighborCountsQuery(vertexIds, queryClient));

  return useMemo(() => {
    if (!data) {
      return new Map(vertexIds.map(id => [id, defaultNeighborCounts]));
    }

    const result = new Map<VertexId, NeighborCounts>();
    for (const d of data.values()) {
      if (d == null) {
        continue;
      }
      const neighbors = fetchedNeighbors.get(d.vertexId) ?? [];
      result.set(
        d.vertexId,
        calculateNeighbors(d.totalCount, d.counts, neighbors),
      );
    }
    return result;
  }, [data, fetchedNeighbors, vertexIds]);
}

/**
 * Calculates the neighbor counts for a given vertex.
 * @param total The total number of neighbors.
 * @param totalByType The total number of neighbors by type.
 * @param fetchedNeighbors A list of neighbors that have been fetched.
 * @returns The neighbor counts for the given vertex.
 */
export function calculateNeighbors(
  total: number,
  totalByType: Map<VertexType, number>,
  fetchedNeighbors: NeighborStub[],
): NeighborCounts {
  const fetchNeighborsMap = new Map(fetchedNeighbors.map(n => [n.id, n]));

  const fetchedTotal = fetchNeighborsMap.size;
  const totals = {
    all: total,
    fetched: fetchedTotal,
    unfetched: Math.max(0, total - fetchedTotal),
  };

  const fetchedNeighborsByType = new Map<string, number>();
  for (const neighbor of fetchNeighborsMap.values()) {
    for (const type of neighbor.types) {
      fetchedNeighborsByType.set(
        type,
        (fetchedNeighborsByType.get(type) ?? 0) + 1,
      );
    }
  }

  const byType = new Map(
    Array.from(totalByType.entries()).map(([type, count]) => {
      // Count of unique neighbors that have been fetched
      const fetched = fetchedNeighborsByType.get(type) ?? 0;

      // Total neighbors minus the fetched neighbors
      const unfetched = Math.max(0, count - fetched);

      return [
        type,
        {
          all: count,
          fetched,
          unfetched,
        },
      ];
    }),
  );

  return {
    ...totals,
    byType,
  };
}

/** Each vertex's neighbor ids across every edge on the canvas, built once per edge change. */
const neighborIdsByVertexAtom = atom(get => {
  const neighborIdsByVertex = new Map<VertexId, Set<VertexId>>();
  for (const edge of get(edgesAtom).values()) {
    addNeighborId(neighborIdsByVertex, edge.sourceId, edge.targetId);
    addNeighborId(neighborIdsByVertex, edge.targetId, edge.sourceId);
  }
  return neighborIdsByVertex;
});

function addNeighborId(
  neighborIdsByVertex: Map<VertexId, Set<VertexId>>,
  vertexId: VertexId,
  neighborId: VertexId,
) {
  const neighborIds = neighborIdsByVertex.get(vertexId);
  if (neighborIds) {
    neighborIds.add(neighborId);
  } else {
    neighborIdsByVertex.set(vertexId, new Set([neighborId]));
  }
}

const fetchedNeighborsSelector = atomFamily((id: VertexId) =>
  atom(get => {
    const nodes = get(nodesAtom);
    const neighbors: Vertex[] = [];
    for (const neighborId of get(neighborIdsByVertexAtom).get(id) ?? []) {
      const neighbor = nodes.get(neighborId);
      if (neighbor) {
        neighbors.push(neighbor);
      }
    }
    return neighbors;
  }),
);

/**
 * Provides a callback for getting the unique set of neighbors for a given vertex ID.
 * @returns A callback that returns the unique set of neighbors for a given vertex ID.
 */
export function useFetchedNeighborsCallback() {
  return useAtomCallback(
    useCallback(
      (get, _set, vertexId: VertexId) => get(fetchedNeighborIdsAtom(vertexId)),
      [],
    ),
  );
}

const fetchedNeighborIdsAtom = atomFamily((id: VertexId) =>
  atom(get => {
    const neighbors = get(fetchedNeighborsSelector(id));
    return new Set(neighbors.map(n => n.id));
  }),
);

/** Each canvas vertex's fetched neighbors, keyed by its id. */
const allFetchedNeighborsAtom = atom(
  get =>
    new Map(
      Array.from(get(nodesAtom).keys(), id => [
        id,
        get(fetchedNeighborsSelector(id)),
      ]),
    ),
);
