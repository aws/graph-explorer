import { createRandomName } from "@shared/utils/testing";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  activeConnectionIdAtom,
  type AppStore,
  createEdgeType,
  savedConnectionsAtom,
  createPrefixTypeConfig,
  createVertexType,
  explorerForTestingAtom,
  getAppStore,
  type PrefixTypeConfig,
  schemaAtom,
} from "@/core";
import { createQueryClient } from "@/core/queryClient";
import {
  createCancelledError,
  createRandomEdgeConnection,
  createRandomSavedConnection,
  createTestableVertex,
  DbState,
  FakeExplorer,
} from "@/utils/testing";

import type {
  ExplorerRequestOptions,
  SchemaResponse,
} from "../useGEFetchTypes";

import { schemaSyncQuery } from "./schemaSyncQuery";

describe("schemaSyncQuery", () => {
  let explorer: FakeExplorer;
  let store: AppStore;

  beforeEach(() => {
    vi.restoreAllMocks();
    explorer = new FakeExplorer();
    store = getAppStore();

    // Set up a configuration so the schema can be stored
    const config = createRandomSavedConnection();
    store.set(savedConnectionsAtom, new Map([[config.id, config]]));
    store.set(activeConnectionIdAtom, config.id);
    store.set(schemaAtom, new Map());
    store.set(explorerForTestingAtom, explorer);
  });

  function defaultOptions(
    overrides?: Partial<Parameters<typeof schemaSyncQuery>[0]>,
  ) {
    return schemaSyncQuery({
      connectionId: store.get(activeConnectionIdAtom),
      activeSchema: undefined,
      hasConnection: true,
      ...overrides,
    });
  }

  it("should fetch schema and update the store", async () => {
    const vertex = createTestableVertex().with({
      types: [createVertexType("Person")],
    });
    explorer.addTestableVertex(vertex);

    const queryClient = createQueryClient();

    const result = await queryClient.fetchQuery(defaultOptions());

    expect(result.vertices).toHaveLength(1);
    expect(result.vertices[0].type).toBe("Person");

    // Verify schema was stored
    const activeConnectionId = store.get(activeConnectionIdAtom);
    const storedSchema = store.get(schemaAtom).get(activeConnectionId!);
    expect(storedSchema?.lastSyncFail).toBe(false);
    expect(storedSchema?.vertices).toHaveLength(1);
  });

  it("should set lastUpdate to current time", async () => {
    // Only the clock: faking every timer would strand the storage writes
    // `beforeEach` started.
    vi.useFakeTimers({ toFake: ["Date"] });
    const fakeNow = new Date("2025-06-15T12:00:00Z");
    vi.setSystemTime(fakeNow);

    const queryClient = createQueryClient();

    await queryClient.fetchQuery(defaultOptions());

    const activeConnectionId = store.get(activeConnectionIdAtom);
    const storedSchema = store.get(schemaAtom).get(activeConnectionId!);
    expect(storedSchema?.lastUpdate).toStrictEqual(fakeNow);

    vi.useRealTimers();
  });

  it("should replace existing schema for active config", async () => {
    // Set up initial schema with different data
    const activeConnectionId = store.get(activeConnectionIdAtom)!;
    const oldVertexType = createVertexType("OldType");
    store.set(schemaAtom, prev => {
      const updated = new Map(prev);
      updated.set(activeConnectionId, {
        vertices: [{ type: oldVertexType, attributes: [] }],
        edges: [],
      });
      return updated;
    });

    // Mock new schema from explorer
    const fetchSchemaSpy = vi.spyOn(explorer, "fetchSchema");
    const newVertexType = createVertexType("NewType");
    fetchSchemaSpy.mockResolvedValue({
      vertices: [{ type: newVertexType, attributes: [] }],
      edges: [],
    });

    const queryClient = createQueryClient();

    await queryClient.fetchQuery(defaultOptions());

    // Verify old schema was replaced
    const storedSchema = store.get(schemaAtom).get(activeConnectionId);
    expect(storedSchema?.vertices).toHaveLength(1);
    expect(storedSchema?.vertices[0].type).toBe(newVertexType);
  });

  it("should return empty schema when no data exists", async () => {
    const queryClient = createQueryClient();

    const result = await queryClient.fetchQuery(defaultOptions());

    expect(result.vertices).toStrictEqual([]);
    expect(result.edges).toStrictEqual([]);
  });

  it("should be disabled when hasConnection is false", () => {
    const options = defaultOptions({ hasConnection: false });

    expect(options.enabled).toBe(false);
  });

  it("should be disabled when lastSyncFail is true", () => {
    const options = defaultOptions({
      activeSchema: { vertices: [], edges: [], lastSyncFail: true },
    });

    expect(options.enabled).toBe(false);
  });

  it("should set lastSyncFail when fetch fails", async () => {
    vi.spyOn(explorer, "fetchSchema").mockRejectedValue(
      new Error("Network error"),
    );

    const queryClient = createQueryClient();

    await expect(queryClient.fetchQuery(defaultOptions())).rejects.toThrow(
      new Error("Network error"),
    );

    const activeConnectionId = store.get(activeConnectionIdAtom);
    const storedSchema = store.get(schemaAtom).get(activeConnectionId!);
    expect(storedSchema?.lastSyncFail).toBe(true);
  });

  it("should clear edgeConnections on success when the edge types change", async () => {
    const activeConnectionId = store.get(activeConnectionIdAtom)!;
    const existingEdgeConnections = [createRandomEdgeConnection()];
    store.set(schemaAtom, prev => {
      const updated = new Map(prev);
      updated.set(activeConnectionId, {
        vertices: [],
        edges: [{ type: createEdgeType("removed"), attributes: [] }],
        edgeConnections: existingEdgeConnections,
        lastEdgeConnectionSyncFail: true,
      });
      return updated;
    });

    const queryClient = createQueryClient();
    await queryClient.fetchQuery(defaultOptions());

    const storedSchema = store.get(schemaAtom).get(activeConnectionId);
    expect(storedSchema?.edgeConnections).toBeUndefined();
    expect(storedSchema?.lastEdgeConnectionSyncFail).toBe(false);
  });

  it("should keep edgeConnections on success when the edge types are unchanged", async () => {
    const activeConnectionId = store.get(activeConnectionIdAtom)!;
    const existingEdgeConnections = [createRandomEdgeConnection()];
    store.set(schemaAtom, prev => {
      const updated = new Map(prev);
      updated.set(activeConnectionId, {
        vertices: [],
        edges: [],
        edgeConnections: existingEdgeConnections,
      });
      return updated;
    });

    const queryClient = createQueryClient();
    await queryClient.fetchQuery(defaultOptions());

    const storedSchema = store.get(schemaAtom).get(activeConnectionId);
    expect(storedSchema?.edgeConnections).toStrictEqual(
      existingEdgeConnections,
    );
  });

  it("should clear lastSyncFail on success", async () => {
    // Set up a schema with lastSyncFail
    const activeConnectionId = store.get(activeConnectionIdAtom)!;
    store.set(schemaAtom, prev => {
      const updated = new Map(prev);
      updated.set(activeConnectionId, {
        vertices: [],
        edges: [],
        lastSyncFail: true,
      });
      return updated;
    });

    const queryClient = createQueryClient();
    await queryClient.fetchQuery(defaultOptions());

    const storedSchema = store.get(schemaAtom).get(activeConnectionId);
    expect(storedSchema?.lastSyncFail).toBe(false);
  });

  it("should preserve existing schema in store on failure", async () => {
    // Set up initial schema
    const activeConnectionId = store.get(activeConnectionIdAtom)!;
    const initialVertexType = createVertexType(createRandomName("VertexType"));
    store.set(schemaAtom, prev => {
      const updated = new Map(prev);
      updated.set(activeConnectionId, {
        vertices: [{ type: initialVertexType, attributes: [] }],
        edges: [],
      });
      return updated;
    });

    vi.spyOn(explorer, "fetchSchema").mockRejectedValue(
      new Error("Network error"),
    );

    const queryClient = createQueryClient();

    await expect(queryClient.fetchQuery(defaultOptions())).rejects.toThrow(
      new Error("Network error"),
    );

    // Verify existing data was preserved
    const storedSchema = store.get(schemaAtom).get(activeConnectionId);
    expect(storedSchema?.vertices).toHaveLength(1);
    expect(storedSchema?.vertices[0].type).toBe(initialVertexType);
  });

  it("should generate prefixes for URI-like vertex types", async () => {
    const fetchSchemaSpy = vi.spyOn(explorer, "fetchSchema");
    const mockSchema: SchemaResponse = {
      vertices: [
        {
          type: createVertexType("http://example.org/ontology/Person"),
          attributes: [
            { name: "http://example.org/ontology/name", dataType: "String" },
          ],
        },
      ],
      edges: [],
    };
    fetchSchemaSpy.mockResolvedValue(mockSchema);

    const queryClient = createQueryClient();

    await queryClient.fetchQuery(defaultOptions());

    const activeConnectionId = store.get(activeConnectionIdAtom);
    const storedSchema = store.get(schemaAtom).get(activeConnectionId!);

    // Verify prefixes were generated for the URI
    expect(storedSchema?.prefixes).toBeDefined();
    expect(storedSchema?.prefixes?.length).toBeGreaterThan(0);
  });

  it("should pass signal to explorer fetchSchema", async () => {
    const fetchSchemaSpy = vi.spyOn(explorer, "fetchSchema");

    const queryClient = createQueryClient();

    await queryClient.fetchQuery(defaultOptions());

    expect(fetchSchemaSpy).toHaveBeenCalledWith(
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("should abort when signal is aborted", async () => {
    const fetchSchemaSpy = vi.spyOn(explorer, "fetchSchema");
    fetchSchemaSpy.mockImplementation(
      (options?: ExplorerRequestOptions): Promise<SchemaResponse> => {
        return new Promise((_resolve, reject) => {
          if (options?.signal?.aborted) {
            reject(new DOMException("Aborted", "AbortError"));
            return;
          }
          options?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
          // Never resolve to simulate a long-running request
        });
      },
    );

    const queryClient = createQueryClient();

    const queryPromise = queryClient.fetchQuery(defaultOptions());

    // Cancel the query
    await queryClient.cancelQueries({ queryKey: ["schema"] });

    await expect(queryPromise).rejects.toThrow(await createCancelledError());
  });

  it("should handle schema with multiple vertex and edge types", async () => {
    const vertex1 = createTestableVertex();
    const vertex2 = createTestableVertex();
    explorer.addTestableVertex(vertex1);
    explorer.addTestableVertex(vertex2);

    const queryClient = createQueryClient();

    const result = await queryClient.fetchQuery(defaultOptions());

    expect(result.vertices.length).toBeGreaterThanOrEqual(2);
    expect(result.totalVertices).toBe(2);
  });

  it("should update schema with totals from response", async () => {
    const fetchSchemaSpy = vi.spyOn(explorer, "fetchSchema");
    const mockSchema: SchemaResponse = {
      vertices: [
        { type: createVertexType(createRandomName("Type")), attributes: [] },
      ],
      edges: [],
      totalVertices: 100,
      totalEdges: 50,
    };
    fetchSchemaSpy.mockResolvedValue(mockSchema);

    const queryClient = createQueryClient();

    const result = await queryClient.fetchQuery(defaultOptions());

    expect(result.totalVertices).toBe(100);
    expect(result.totalEdges).toBe(50);
  });

  it("should preserve existing edgeConnections on failure", async () => {
    const activeConnectionId = store.get(activeConnectionIdAtom)!;
    const existingEdgeConnections = [createRandomEdgeConnection()];
    store.set(schemaAtom, prev => {
      const updated = new Map(prev);
      updated.set(activeConnectionId, {
        vertices: [],
        edges: [],
        edgeConnections: existingEdgeConnections,
      });
      return updated;
    });

    vi.spyOn(explorer, "fetchSchema").mockRejectedValue(
      new Error("Network error"),
    );

    const queryClient = createQueryClient();

    await expect(queryClient.fetchQuery(defaultOptions())).rejects.toThrow(
      new Error("Network error"),
    );

    const storedSchema = store.get(schemaAtom).get(activeConnectionId);
    expect(storedSchema?.lastSyncFail).toBe(true);
    expect(storedSchema?.edgeConnections).toStrictEqual(
      existingEdgeConnections,
    );
  });

  describe("custom namespaces", () => {
    const schemaWithIris: SchemaResponse = {
      vertices: [
        {
          type: createVertexType("http://example.org/ontology/Person"),
          attributes: [],
        },
      ],
      edges: [
        {
          type: createEdgeType("http://other.example.com/rel/knows"),
          attributes: [],
        },
      ],
    };

    async function syncWithPrefixes(prefixes: PrefixTypeConfig[]) {
      const fakeExplorer = new FakeExplorer();
      vi.spyOn(fakeExplorer, "fetchSchema").mockResolvedValue(schemaWithIris);
      const state = new DbState(fakeExplorer);
      state.activeSchema.prefixes = prefixes;
      const appStore = getAppStore();
      state.applyTo(appStore);

      await createQueryClient().fetchQuery(
        schemaSyncQuery({
          connectionId: state.activeConnection.id,
          activeSchema: undefined,
          hasConnection: true,
        }),
      );

      return appStore.get(schemaAtom).get(state.activeConnection.id)?.prefixes;
    }

    it("should keep custom namespaces and regenerate generated ones", async () => {
      const custom = createPrefixTypeConfig({
        prefix: "mine",
        uri: "http://custom.example.net/ns#",
      });
      const staleGenerated = createPrefixTypeConfig({
        prefix: "stale",
        uri: "http://stale.example.net/ns/",
        inferred: true,
      });

      const prefixes = await syncWithPrefixes([custom, staleGenerated]);

      expect(prefixes).toStrictEqual([
        custom,
        createPrefixTypeConfig({
          prefix: "example-o",
          uri: "http://example.org/ontology/",
          inferred: true,
        }),
        createPrefixTypeConfig({
          prefix: "rel",
          uri: "http://other.example.com/rel/",
          inferred: true,
        }),
      ]);
    });

    it("should not generate a prefix for a namespace a custom prefix covers", async () => {
      const custom = createPrefixTypeConfig({
        prefix: "ont",
        uri: "http://example.org/ontology/",
      });

      const prefixes = await syncWithPrefixes([custom]);

      expect(prefixes).toStrictEqual([
        custom,
        createPrefixTypeConfig({
          prefix: "rel",
          uri: "http://other.example.com/rel/",
          inferred: true,
        }),
      ]);
    });

    it("should rename a generated prefix whose name a custom prefix already uses", async () => {
      const custom = createPrefixTypeConfig({
        prefix: "example-o",
        uri: "http://custom.example.net/ns#",
      });

      const prefixes = await syncWithPrefixes([custom]);

      expect(prefixes).toStrictEqual([
        custom,
        createPrefixTypeConfig({
          prefix: "example-o2",
          uri: "http://example.org/ontology/",
          inferred: true,
        }),
        createPrefixTypeConfig({
          prefix: "rel",
          uri: "http://other.example.com/rel/",
          inferred: true,
        }),
      ]);
    });
  });
});
