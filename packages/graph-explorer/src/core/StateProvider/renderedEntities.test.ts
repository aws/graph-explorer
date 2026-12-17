// @vitest-environment happy-dom

import { act, waitFor } from "@testing-library/react";
import cytoscape from "cytoscape";
import { describe, expect, it } from "vite-plus/test";

import {
  createEdge,
  createEdgeId,
  createEdgeType,
  createVertex,
  createVertexId,
  createVertexType,
} from "@/core/entities";
import {
  createRandomEdge,
  createRandomVertex,
  createTestableVertex,
  createRandomVertexId,
  DbState,
  renderHookWithJotai,
  renderHookWithState,
} from "@/utils/testing";

import { getAppStore } from "./appStore";
import {
  createRenderedEdgeId,
  createRenderedVertexId,
  getEdgeIdFromRenderedEdgeId,
  getVertexIdFromRenderedVertexId,
  type RenderedEdgeId,
  type RenderedVertexId,
  useRenderedEntities,
} from "./renderedEntities";
import { userEdgeStylesAtom, userVertexStylesAtom } from "./storageAtoms";

describe("createRenderedVertexId", () => {
  it("should create a rendered vertex id out of a string", () => {
    const id = createRenderedVertexId(createVertexId("123"));
    expect(id).toBe("(str)123");
  });

  it("should create a rendered vertex id out of a number", () => {
    const id = createRenderedVertexId(createVertexId(123));
    expect(id).toBe("(num)123");
  });
});

describe("createRenderedEdgeId", () => {
  it("should create a rendered edge id out of a string", () => {
    const id = createRenderedEdgeId(createEdgeId("123"));
    expect(id).toBe("(str)123");
  });

  it("should create a rendered edge id out of a number", () => {
    const id = createRenderedEdgeId(createEdgeId(123));
    expect(id).toBe("(num)123");
  });
});

describe("getVertexIdFromRenderedVertexId", () => {
  it("should return the raw string id without the prefix", () => {
    const id = getVertexIdFromRenderedVertexId(
      createRenderedVertexId(createVertexId("123")),
    );
    expect(id).toBe("123");
  });

  it("should return the raw number id without the prefix", () => {
    const id = getVertexIdFromRenderedVertexId(
      createRenderedVertexId(createVertexId(123)),
    );
    expect(id).toBe(123);
  });

  it("should return the id as is if it is not marked as a string or number", () => {
    const id = getVertexIdFromRenderedVertexId("123" as RenderedVertexId);
    expect(id).toBe("123");
  });
});

describe("getEdgeIdFromRenderedEdgeId", () => {
  it("should return the raw string id without the prefix", () => {
    const id = getEdgeIdFromRenderedEdgeId(
      createRenderedEdgeId(createEdgeId("123")),
    );
    expect(id).toBe("123");
  });

  it("should return the raw number id without the prefix", () => {
    const id = getEdgeIdFromRenderedEdgeId(
      createRenderedEdgeId(createEdgeId(123)),
    );
    expect(id).toBe(123);
  });

  it("should return the id as is if it is not marked as a string or number", () => {
    const id = getEdgeIdFromRenderedEdgeId("123" as RenderedEdgeId);
    expect(id).toBe("123");
  });
});

describe("useRenderedEntities vertices", () => {
  it("should return the filtered vertices by ID", async () => {
    const dbState = new DbState();
    dbState.addVertexToGraph(createRandomVertex());
    dbState.addVertexToGraph(createRandomVertex());
    dbState.addVertexToGraph(createRandomVertex());
    dbState.filterVertex(dbState.vertices[0].id);

    const expectedRenderedVertices = [
      createRenderedVertexId(dbState.vertices[1].id),
      createRenderedVertexId(dbState.vertices[2].id),
    ];

    const { result } = renderHookWithJotai(
      () => useRenderedEntities(),
      store => dbState.applyTo(store),
    );

    await waitFor(() => {
      const vertexIds = result.current.vertices.map(v => v.data.id);
      expect(vertexIds).toEqual(expectedRenderedVertices);
    });
  });

  it("should return the filtered vertices by type", async () => {
    const dbState = new DbState();

    const vertex1 = createTestableVertex();
    const vertex2 = createTestableVertex().with({ types: vertex1.types });
    const vertex3 = createTestableVertex();

    dbState.addTestableVertexToGraph(vertex1);
    dbState.addTestableVertexToGraph(vertex2);
    dbState.addTestableVertexToGraph(vertex3);

    dbState.filterVertexType(createVertexType(vertex1.types[0]));

    const { result } = renderHookWithJotai(
      () => useRenderedEntities(),
      store => dbState.applyTo(store),
    );

    await waitFor(() => {
      const vertexIds = result.current.vertices.map(v => v.data.vertexId);
      expect(vertexIds).toStrictEqual([vertex3.id]);
    });
  });

  it("should hide a vertex when any of its types is filtered", async () => {
    const dbState = new DbState();

    const multiTypeVertex = createTestableVertex().with({
      types: [createVertexType("Person"), createVertexType("Employee")],
    });
    const plainVertex = createTestableVertex();

    dbState.addTestableVertexToGraph(multiTypeVertex);
    dbState.addTestableVertexToGraph(plainVertex);

    dbState.filterVertexType(createVertexType("Employee"));

    const { result } = renderHookWithJotai(
      () => useRenderedEntities(),
      store => dbState.applyTo(store),
    );

    await waitFor(() => {
      const vertexIds = result.current.vertices.map(v => v.data.vertexId);
      expect(vertexIds).toStrictEqual([plainVertex.id]);
    });
  });
});

describe("useRenderedEntities edges", () => {
  it("should return the filtered edges by ID", async () => {
    const dbState = new DbState();
    dbState.addVertexToGraph(createRandomVertex());
    dbState.addVertexToGraph(createRandomVertex());
    dbState.addVertexToGraph(createRandomVertex());

    // Create edges
    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[0], dbState.vertices[1]),
    );
    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[1], dbState.vertices[0]),
    );
    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[0], dbState.vertices[2]),
    );
    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[2], dbState.vertices[0]),
    );

    dbState.filterEdge(dbState.edges[0].id);

    const expectedRenderedEdges = [
      createRenderedEdgeId(dbState.edges[1].id),
      createRenderedEdgeId(dbState.edges[2].id),
      createRenderedEdgeId(dbState.edges[3].id),
    ];

    const { result } = renderHookWithJotai(
      () => useRenderedEntities(),
      store => dbState.applyTo(store),
    );

    await waitFor(() => {
      const edgeIds = result.current.edges.map(e => e.data.id);
      expect(edgeIds).toEqual(expectedRenderedEdges);
    });
  });

  it("should return the filtered edges by type", async () => {
    const dbState = new DbState();
    dbState.addVertexToGraph(createRandomVertex());
    dbState.addVertexToGraph(createRandomVertex());
    dbState.addVertexToGraph(createRandomVertex());

    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[0], dbState.vertices[1]),
    );
    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[1], dbState.vertices[0]),
    );
    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[0], dbState.vertices[2]),
    );
    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[2], dbState.vertices[0]),
    );

    // Ensure two edges have the same type
    dbState.edges[0].type = dbState.edges[1].type;

    dbState.filterEdgeType(dbState.edges[0].type);

    const expectedRenderedEdges = [
      createRenderedEdgeId(dbState.edges[2].id),
      createRenderedEdgeId(dbState.edges[3].id),
    ];

    const { result } = renderHookWithJotai(
      () => useRenderedEntities(),
      store => dbState.applyTo(store),
    );

    await waitFor(() => {
      const edgeIds = result.current.edges.map(e => e.data.id);
      expect(edgeIds).toEqual(expectedRenderedEdges);
    });
  });

  it("should filter out edges where source or target vertex is filtered out", async () => {
    const dbState = new DbState();
    dbState.addVertexToGraph(createRandomVertex());
    dbState.addVertexToGraph(createRandomVertex());
    dbState.addVertexToGraph(createRandomVertex());

    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[0], dbState.vertices[1]),
    );
    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[1], dbState.vertices[0]),
    );
    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[0], dbState.vertices[2]),
    );
    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[2], dbState.vertices[0]),
    );

    dbState.filterVertex(dbState.vertices[1].id);

    // Only expect the edges connected to vertex indices 0 and 2
    const expectedRenderedEdges = [
      createRenderedEdgeId(dbState.edges[2].id),
      createRenderedEdgeId(dbState.edges[3].id),
    ];

    const { result } = renderHookWithJotai(
      () => useRenderedEntities(),
      store => dbState.applyTo(store),
    );

    await waitFor(() => {
      const edgeIds = result.current.edges.map(e => e.data.id);
      expect(edgeIds).toEqual(expectedRenderedEdges);
    });
  });

  it("should filter out edges where source or target vertex doesn't exist", async () => {
    const dbState = new DbState();
    const missingVertex = createRandomVertex();
    dbState.addVertexToGraph(createRandomVertex());
    dbState.addVertexToGraph(createRandomVertex());

    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[0], dbState.vertices[1]),
    );
    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[1], dbState.vertices[0]),
    );
    dbState.addEdgeToGraph(
      createRandomEdge(dbState.vertices[0], missingVertex),
    );
    dbState.addEdgeToGraph(
      createRandomEdge(missingVertex, dbState.vertices[0]),
    );

    // Only expect the edges connected to vertex indices 0 and 2
    const expectedRenderedEdges = [
      createRenderedEdgeId(dbState.edges[0].id),
      createRenderedEdgeId(dbState.edges[1].id),
    ];

    const { result } = renderHookWithJotai(
      () => useRenderedEntities(),
      store => dbState.applyTo(store),
    );

    await waitFor(() => {
      const edgeIds = result.current.edges.map(e => e.data.id);
      expect(edgeIds).toEqual(expectedRenderedEdges);
    });
  });
});

describe("useRenderedEntities", () => {
  it("keeps the drawn vertices and edges when an undrawn type's style changes", async () => {
    const dbState = new DbState();
    const person = createVertexType("Person");
    const company = createVertexType("Company");
    const worksAt = createEdgeType("WORKS_AT");
    const source = createVertex({
      id: createRandomVertexId(),
      types: [person],
    });
    const target = createVertex({
      id: createRandomVertexId(),
      types: [person],
    });
    dbState.addVertexToGraph(source);
    dbState.addVertexToGraph(target);
    dbState.addEdgeToGraph(createRandomEdge(source, target));
    dbState.addVertexStyle(company, { color: "#00ff00" });
    dbState.addEdgeStyle(worksAt, { lineColor: "#00ff00" });

    const { result } = renderHookWithState(
      () => useRenderedEntities(),
      dbState,
    );
    await waitFor(() => {
      expect(result.current.edges).toHaveLength(1);
    });
    const { vertices, edges } = result.current;

    act(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(company, { type: company, color: "#0000ff" }),
      );
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(worksAt, { type: worksAt, lineColor: "#0000ff" }),
      );
    });

    expect(result.current.vertices).toBe(vertices);
    expect(result.current.edges).toBe(edges);
  });

  it("keeps the drawn vertices and edges when a drawn type's color changes", async () => {
    const dbState = new DbState();
    const person = createVertexType("Person");
    const worksAt = createEdgeType("WORKS_AT");
    const source = createVertex({
      id: createRandomVertexId(),
      types: [person],
    });
    const target = createVertex({
      id: createRandomVertexId(),
      types: [person],
    });
    dbState.addVertexToGraph(source);
    dbState.addVertexToGraph(target);
    dbState.addEdgeToGraph({
      ...createRandomEdge(source, target),
      type: worksAt,
    });

    const { result } = renderHookWithState(
      () => useRenderedEntities(),
      dbState,
    );
    await waitFor(() => {
      expect(result.current.edges).toHaveLength(1);
    });
    const { vertices, edges } = result.current;

    act(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(person, { type: person, color: "#0000ff" }),
      );
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(worksAt, { type: worksAt, lineColor: "#0000ff" }),
      );
    });

    expect(result.current.vertices).toBe(vertices);
    expect(result.current.edges).toBe(edges);
  });
});

describe("useRenderedEntities ids shared by a vertex and an edge", () => {
  it.each([
    { kind: "string", ids: ["1", "2"] as const },
    { kind: "number", ids: [1, 2] as const },
  ])(
    "draws an edge whose $kind id matches a vertex id",
    async ({ ids: [firstId, secondId] }) => {
      const dbState = new DbState();
      const first = createVertex({ id: firstId, types: ["person"] });
      const second = createVertex({ id: secondId, types: ["person"] });
      const edge = createEdge({
        id: firstId,
        type: "knows",
        sourceId: firstId,
        targetId: secondId,
      });
      dbState.addVertexToGraph(first);
      dbState.addVertexToGraph(second);
      dbState.addEdgeToGraph(edge);

      const { result } = renderHookWithState(
        () => useRenderedEntities(),
        dbState,
      );
      await waitFor(() => {
        expect(result.current.edges).toHaveLength(1);
      });

      const { vertices, edges } = result.current;
      const cy = cytoscape({
        headless: true,
        elements: [...vertices, ...edges],
      });
      expect(cy.nodes().map(node => node.id())).toStrictEqual(
        vertices.map(vertex => vertex.data.id),
      );
      expect(cy.edges().map(e => e.id())).toStrictEqual(
        edges.map(e => e.data.id),
      );
      cy.destroy();
    },
  );
});
