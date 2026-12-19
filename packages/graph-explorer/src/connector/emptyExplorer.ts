/* oxlint-disable @typescript-eslint/require-await -- these methods implement the async Explorer interface and return without awaiting */
import type { Explorer } from "./useGEFetchTypes";

/**
 * Empty explorer for when there is no connection.
 */
export const emptyExplorer: Explorer = {
  connection: {
    graphDbUrl: "",
    queryEngine: "gremlin",
    awsAuthEnabled: false,
  },
  fetchSchema: async () => {
    return {
      totalVertices: 0,
      vertices: [],
      totalEdges: 0,
      edges: [],
    };
  },
  fetchVertexCountsByType: async () => {
    return {
      total: 0,
    };
  },
  fetchNeighbors: async () => ({ vertices: [], edges: [] }),
  neighborCounts: async () => ({ counts: [] }),
  keywordSearch: async () => ({ vertices: [] }),
  vertexDetails: async () => ({ vertices: [] }),
  edgeDetails: async () => ({ edges: [] }),
  rawQuery: async () => ({ results: [], rawResponse: null }),
  fetchEdgeConnections: async () => ({ edgeConnections: [] }),
};
