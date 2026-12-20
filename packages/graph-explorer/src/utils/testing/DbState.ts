import type { SavedConnection } from "@/connections";
import type { Explorer } from "@/connector";
import type { SchemaViewLayout } from "@/core/StateProvider/schemaViewLayoutDefaults";

import {
  activeConnectionIdAtom,
  allGraphSessionsAtom,
  allowLoggingDbQueryAtom,
  type AppStore,
  savedConnectionsAtom,
  defaultNeighborExpansionLimitAtom,
  type Edge,
  type EdgeId,
  type EdgeStyleStorage,
  edgesAtom,
  edgesFilteredIdsAtom,
  edgesTypesFilteredAtom,
  type EdgeType,
  explorerForTestingAtom,
  type FocusDepth,
  focusDepthAtom,
  type FocusMode,
  focusModeAtom,
  type GraphViewLayout,
  graphViewLayoutAtom,
  mapEdgeToTypeConfig,
  mapVertexToTypeConfigs,
  nodesAtom,
  nodesFilteredIdsAtom,
  nodesTypesFilteredAtom,
  schemaAtom,
  type SchemaStorageModel,
  schemaViewLayoutAtom,
  toEdgeMap,
  toNodeMap,
  type Vertex,
  type VertexId,
  type VertexStyleStorage,
  userEdgeStylesAtom,
  userVertexStylesAtom,
  type VertexType,
} from "@/core";

import { createMockExplorer } from "./createMockExplorer";
import {
  createRandomEdge,
  createRandomGraphViewLayout,
  createRandomSavedConnection,
  createRandomSchema,
  createRandomSchemaViewLayout,
  createRandomVertex,
  createRandomEdgeStyles,
  createRandomVertexStyles,
  type TestableEdge,
  type TestableVertex,
} from "./randomData";

/**
 * Helps build up the state of the Jotai database with common data.
 */
export class DbState {
  #activeSchema: SchemaStorageModel | null;
  #hasActiveConnection = true;
  #inactiveConnections: SavedConnection[] = [];
  #allowLoggingDbQuery: boolean | undefined;
  #defaultNeighborExpansionLimit: number | undefined;
  #focusMode: FocusMode | undefined;
  #focusDepth: FocusDepth | undefined;
  activeConnection: SavedConnection;
  vertexStyles: Map<VertexType, VertexStyleStorage>;
  edgeStyles: Map<EdgeType, EdgeStyleStorage>;
  graphViewLayout: GraphViewLayout;
  schemaViewLayout: SchemaViewLayout;

  explorer: Explorer;

  vertices: Vertex[] = [];
  filteredVertices: Set<VertexId> = new Set();
  filteredVertexTypes: Set<string> = new Set();

  edges: Edge[] = [];
  filteredEdges: Set<EdgeId> = new Set();
  filteredEdgeTypes: Set<string> = new Set();

  constructor(explorer: Explorer = createMockExplorer()) {
    this.#activeSchema = createRandomSchema();

    this.activeConnection = createRandomSavedConnection();

    this.vertexStyles = createRandomVertexStyles();
    this.edgeStyles = createRandomEdgeStyles();

    this.graphViewLayout = createRandomGraphViewLayout();
    this.schemaViewLayout = createRandomSchemaViewLayout();

    this.explorer = explorer;
  }

  /**
   * Gets the active schema, asserting it exists.
   * Use this for tests that expect a schema to be present.
   */
  get activeSchema(): SchemaStorageModel {
    if (!this.#activeSchema) {
      throw new Error(
        "activeSchema is null. Use withNoActiveSchema() only when testing the no-schema case.",
      );
    }
    return this.#activeSchema;
  }

  /**
   * Sets the active schema.
   */
  set activeSchema(schema: SchemaStorageModel) {
    this.#activeSchema = schema;
  }

  /** Removes the active schema from the state. */
  withNoActiveSchema() {
    this.#activeSchema = null;
    return this;
  }

  /** Simulates a fresh deployment with no connection configured as active. */
  withNoActiveConnection() {
    this.#hasActiveConnection = false;
    return this;
  }

  /** Stores a connection alongside the active one without activating it. */
  addInactiveConnection(connection: SavedConnection) {
    this.#inactiveConnections.push(connection);
    return this;
  }

  /** Adds the vertex to the graph and updates the schema to include the type config. */
  addVertexToGraph(vertex: Vertex) {
    this.vertices.push(vertex);
    this.#activeSchema?.vertices.push(...mapVertexToTypeConfigs(vertex));
  }

  /** Creates a new randome vertex and adds it to the graph. */
  createVertexInGraph() {
    this.addVertexToGraph(createRandomVertex());
  }

  filterVertex(vertexId: VertexId) {
    this.filteredVertices.add(vertexId);
  }

  filterVertexType(vertexType: VertexType) {
    this.filteredVertexTypes.add(vertexType);
  }

  addEdgeToGraph(edge: Edge) {
    this.edges.push(edge);
    this.#activeSchema?.edges.push(mapEdgeToTypeConfig(edge));
  }

  addTestableVertexToGraph(vertex: TestableVertex) {
    this.vertices.push(vertex.asVertex());
    this.#activeSchema?.vertices.push(
      ...mapVertexToTypeConfigs(vertex.asVertex()),
    );
  }

  addTestableEdgeToGraph(edge: TestableEdge) {
    this.edges.push(edge.asEdge());
    this.#activeSchema?.edges.push(mapEdgeToTypeConfig(edge.asEdge()));
    this.addTestableVertexToGraph(edge.source);
    this.addTestableVertexToGraph(edge.target);
  }

  /** Creates a new random edge with the given source and target, and adds it to the graph. */
  createEdgeInGraph(source: Vertex, target: Vertex) {
    this.addEdgeToGraph(createRandomEdge(source, target));
  }

  filterEdge(edgeId: EdgeId) {
    this.filteredEdges.add(edgeId);
  }

  filterEdgeType(edgeType: EdgeType) {
    this.filteredEdgeTypes.add(edgeType);
  }

  /* User Styles Helpers */

  /**
   * Adds a style configuration for the vertex type to the user styles.
   * @param vertexType The type of the vertex to add the style to.
   * @param style The style configuration to add.
   * @returns The fully composed style configuration.
   */
  addVertexStyle(
    vertexType: VertexType,
    style: Omit<VertexStyleStorage, "type">,
  ): VertexStyleStorage {
    const composedStyle = { ...style, type: vertexType };
    this.vertexStyles.set(vertexType, composedStyle);
    return composedStyle;
  }

  /**
   * Adds a style configuration for the edge type to the user styles.
   * @param edgeType The type of the edge to add the style to.
   * @param style The style configuration to add.
   * @returns The fully composed style configuration.
   */
  addEdgeStyle(
    edgeType: EdgeType,
    style: Omit<EdgeStyleStorage, "type">,
  ): EdgeStyleStorage {
    const composedStyle = { ...style, type: edgeType };
    this.edgeStyles.set(edgeType, composedStyle);
    return composedStyle;
  }

  /* View Layout Helpers */

  /**
   * Sets the graph view layout, replacing the random default. Applied verbatim
   * so callers can seed legacy shapes (cast with `as GraphViewLayout`) to
   * exercise backward-compat handling.
   */
  withGraphViewLayout(layout: GraphViewLayout) {
    this.graphViewLayout = layout;
    return this;
  }

  /**
   * Sets the schema view layout, replacing the random default. Applied verbatim
   * so callers can seed legacy shapes (cast with `as SchemaViewLayout`) to
   * exercise backward-compat handling.
   */
  withSchemaViewLayout(layout: SchemaViewLayout) {
    this.schemaViewLayout = layout;
    return this;
  }

  /* Settings Helpers */

  /** Sets whether the proxy server logs the generated database queries. */
  withAllowLoggingDbQuery(allowed: boolean) {
    this.#allowLoggingDbQuery = allowed;
    return this;
  }

  /** Sets the default limit for neighbor expansion. */
  withDefaultNeighborExpansionLimit(limit: number) {
    this.#defaultNeighborExpansionLimit = limit;
    return this;
  }

  /** Sets what makes a vertex or edge the focus target. */
  withFocusMode(mode: FocusMode) {
    this.#focusMode = mode;
    return this;
  }

  /** Sets how many hops from the focus target stay in focus. */
  withFocusDepth(depth: FocusDepth) {
    this.#focusDepth = depth;
    return this;
  }

  /** Applies the state to the given Jotai store. */
  applyTo(store: AppStore) {
    // Connections
    store.set(
      savedConnectionsAtom,
      new Map(
        [this.activeConnection, ...this.#inactiveConnections].map(
          connection => [connection.id, connection],
        ),
      ),
    );
    if (this.#activeSchema) {
      store.set(
        schemaAtom,
        new Map([[this.activeConnection.id, this.#activeSchema]]),
      );
    } else {
      store.set(schemaAtom, new Map());
    }
    store.set(
      activeConnectionIdAtom,
      this.#hasActiveConnection ? this.activeConnection.id : null,
    );

    // Styling
    store.set(userVertexStylesAtom, this.vertexStyles);
    store.set(userEdgeStylesAtom, this.edgeStyles);

    // View Layout
    store.set(graphViewLayoutAtom, this.graphViewLayout);
    store.set(schemaViewLayoutAtom, this.schemaViewLayout);

    // Vertices
    store.set(nodesAtom, toNodeMap(this.vertices));
    store.set(nodesFilteredIdsAtom, this.filteredVertices);
    store.set(nodesTypesFilteredAtom, this.filteredVertexTypes);

    // Edges
    store.set(edgesAtom, toEdgeMap(this.edges));
    store.set(edgesFilteredIdsAtom, this.filteredEdges);
    store.set(edgesTypesFilteredAtom, this.filteredEdgeTypes);

    // Graph Storage
    store.set(
      allGraphSessionsAtom,
      new Map([
        [
          this.activeConnection.id,
          {
            vertices: new Set(this.vertices.map(v => v.id)),
            edges: new Set(this.edges.map(e => e.id)),
            layout: this.graphViewLayout.layoutAlgorithm,
          },
        ],
      ]),
    );

    // Explorer
    store.set(explorerForTestingAtom, this.explorer);

    // Settings, left at their defaults unless a test sets them
    if (this.#allowLoggingDbQuery !== undefined) {
      store.set(allowLoggingDbQueryAtom, this.#allowLoggingDbQuery);
    }
    if (this.#defaultNeighborExpansionLimit !== undefined) {
      store.set(
        defaultNeighborExpansionLimitAtom,
        this.#defaultNeighborExpansionLimit,
      );
    }
    if (this.#focusMode !== undefined) {
      store.set(focusModeAtom, this.#focusMode);
    }
    if (this.#focusDepth !== undefined) {
      store.set(focusDepthAtom, this.#focusDepth);
    }
  }
}
