// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from "vite-plus/test";

import { createResultScalar } from "@/connector/entities";
import {
  createVertexId,
  createVertexType,
  type DisplayAttribute,
  type DisplayVertex,
} from "@/core";
import {
  createRandomQueryEngine,
  DbState,
  renderHookWithState,
} from "@/utils/testing";

import { useVertexAttributesAsScalars } from "./useVertexAttributesAsScalars";

describe("useVertexAttributesAsScalars", () => {
  let dbState = new DbState();

  const vertex: DisplayVertex = {
    entityType: "vertex",
    id: createVertexId("vertex-1"),
    primaryType: createVertexType("Person"),
    types: [createVertexType("Person")],
    displayId: "vertex-1",
    displayTypes: "Person",
    displayName: "John Doe",
    displayDescription: "A person",
    attributes: [
      {
        name: "name",
        displayLabel: "Name",
        displayValue: "John Doe",
      },
      {
        name: "age",
        displayLabel: "Age",
        displayValue: "30",
      },
    ] as DisplayAttribute[],
    isBlankNode: false,
    original: {
      types: ["Person"],
    } as any,
  };

  beforeEach(() => {
    // Start with a fresh state for each test
    dbState = new DbState();
  });

  describe("in Gremlin/OpenCypher", () => {
    beforeEach(() => {
      dbState.activeConnection.connection!.queryEngine =
        createRandomQueryEngine("pg");
    });

    it("should return ID, Label, and attributes for vertex", () => {
      const { result } = renderHookWithState(
        () => useVertexAttributesAsScalars(vertex),
        dbState,
      );

      const scalars = result.current;
      expect(scalars).toHaveLength(4); // ID + Label + 2 attributes

      expect(scalars[0]).toEqual(
        createResultScalar({
          name: "Node Id",
          value: "vertex-1",
        }),
      );

      expect(scalars[1]).toEqual(
        createResultScalar({
          name: "Node Label",
          value: "Person",
        }),
      );

      expect(scalars[2]).toEqual(
        createResultScalar({
          name: "Name",
          value: "John Doe",
        }),
      );

      expect(scalars[3]).toEqual(
        createResultScalar({
          name: "Age",
          value: "30",
        }),
      );
    });
  });

  describe("SPARQL", () => {
    beforeEach(() => {
      dbState.activeConnection.connection!.queryEngine = "sparql";
    });

    it("should return URI, Class, and attributes for vertex", () => {
      const { result } = renderHookWithState(
        () => useVertexAttributesAsScalars(vertex),
        dbState,
      );

      const scalars = result.current;
      expect(scalars).toHaveLength(4);

      expect(scalars[0]).toEqual(
        createResultScalar({
          name: "Resource Id",
          value: "vertex-1",
        }),
      );

      expect(scalars[1]).toEqual(
        createResultScalar({
          name: "Class",
          value: "Person",
        }),
      );
    });

    it("should use 'Blank node ID' for blank nodes", () => {
      const blankNodeVertex = {
        ...vertex,
        isBlankNode: true,
        original: {
          types: ["Person"],
        } as any,
      };

      const { result } = renderHookWithState(
        () => useVertexAttributesAsScalars(blankNodeVertex),
        dbState,
      );

      const scalars = result.current;
      expect(scalars[0]).toEqual(
        createResultScalar({
          name: "Blank Node Id",
          value: "vertex-1",
        }),
      );
    });
  });

  it("carries the full IRI of shortened names into the scalars", () => {
    dbState.activeConnection.connection!.queryEngine = "sparql";
    const shortenedVertex: DisplayVertex = {
      ...vertex,
      displayId: "ont:alice",
      displayIdIri: "http://example.org/ont#alice",
      displayTypes: "ont:Person",
      displayTypesIri: "http://example.org/ont#Person",
      attributes: [
        {
          name: "http://example.org/ont#name",
          displayLabel: "ont:name",
          displayLabelIri: "http://example.org/ont#name",
          displayValue: "Alice",
        },
      ],
    };

    const { result } = renderHookWithState(
      () => useVertexAttributesAsScalars(shortenedVertex),
      dbState,
    );

    expect(result.current).toStrictEqual([
      {
        ...createResultScalar({ name: "Resource Id", value: "ont:alice" }),
        valueIri: "http://example.org/ont#alice",
      },
      {
        ...createResultScalar({ name: "Class", value: "ont:Person" }),
        valueIri: "http://example.org/ont#Person",
      },
      {
        ...createResultScalar({ name: "ont:name", value: "Alice" }),
        nameIri: "http://example.org/ont#name",
      },
    ]);
  });

  it("should handle vertex with no attributes", () => {
    const vertexWithNoAttributes = {
      ...vertex,
      attributes: [],
      original: {
        types: ["Person"],
      } as any,
    };

    const { result } = renderHookWithState(
      () => useVertexAttributesAsScalars(vertexWithNoAttributes),
      dbState,
    );

    const scalars = result.current;
    expect(scalars).toHaveLength(2); // Only ID and Label
  });

  it("should handle empty displayTypes", () => {
    dbState.activeConnection.connection!.queryEngine = "openCypher";

    const vertexWithEmptyTypes: DisplayVertex = {
      entityType: "vertex",
      id: createVertexId("vertex-1"),
      primaryType: createVertexType(""),
      types: [],
      displayId: "vertex-1",
      displayTypes: "",
      displayName: "John Doe",
      displayDescription: "A person",
      attributes: [],
      isBlankNode: false,
      original: { types: [] } as any,
    };

    const { result } = renderHookWithState(
      () => useVertexAttributesAsScalars(vertexWithEmptyTypes),
      dbState,
    );

    const scalars = result.current;
    expect(scalars[1]).toEqual(
      createResultScalar({
        name: "Node Label",
        value: "",
      }),
    );
  });
});
