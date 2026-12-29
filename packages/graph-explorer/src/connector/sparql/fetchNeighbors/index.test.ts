import { createRandomUrlString } from "@shared/utils/testing";
import { describe, expect, test, vi } from "vite-plus/test";

import { createVertex, createVertexId } from "@/core";
import {
  createQuadBindingsForEntities,
  createQuadSparqlResponse,
  createTestableEdge,
  createTestableVertex,
  validationErrorFor,
} from "@/utils/testing";

import type { SPARQLNeighborsRequest } from "../types";

import { sparqlQuadBindingSchema, sparqlResponseSchema } from "../types";
import fetchNeighbors from "./index";

describe("fetchNeighbors", () => {
  const mockSparqlFetch = vi.fn();

  test("should fetch neighbors successfully with valid response", async () => {
    // Arrange
    const sourceVertex = createTestableVertex().withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: sourceVertex.id,
    };
    const neighborVertex = createTestableVertex().withRdfValues();
    const edge = createTestableEdge()
      .withSource(sourceVertex)
      .withTarget(neighborVertex)
      .withRdfValues();

    const bindings = createQuadBindingsForEntities(
      [sourceVertex, neighborVertex],
      [edge],
    );
    const mockResponse = createQuadSparqlResponse(bindings);
    mockSparqlFetch.mockResolvedValue(mockResponse);

    // Act
    const result = await fetchNeighbors(mockSparqlFetch, request);

    // Assert
    expect(mockSparqlFetch).toHaveBeenCalledOnce();
    expect(result.vertices).toStrictEqual([neighborVertex.asVertex()]);
    expect(result.edges).toStrictEqual([edge.asEdge()]);
  });

  test("should filter out source vertex from results", async () => {
    // Arrange
    const sourceVertex = createTestableVertex().withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: sourceVertex.id,
    };
    const neighbor1 = createTestableVertex().withRdfValues();
    const neighbor2 = createTestableVertex().withRdfValues();

    const bindings = createQuadBindingsForEntities(
      [sourceVertex, neighbor1, neighbor2],
      [],
    );
    const mockResponse = createQuadSparqlResponse(bindings);
    mockSparqlFetch.mockResolvedValue(mockResponse);

    // Act
    const result = await fetchNeighbors(mockSparqlFetch, request);

    // Assert
    expect(result.vertices).toStrictEqual([
      neighbor1.asVertex(),
      neighbor2.asVertex(),
    ]);
  });

  test("should handle empty results", async () => {
    // Arrange
    const sourceVertex = createTestableVertex().withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: sourceVertex.id,
    };
    const mockResponse = createQuadSparqlResponse([]);
    mockSparqlFetch.mockResolvedValue(mockResponse);

    // Act
    const result = await fetchNeighbors(mockSparqlFetch, request);

    // Assert
    expect(result.vertices).toStrictEqual([]);
    expect(result.edges).toStrictEqual([]);
  });

  test("should handle response with only source vertex", async () => {
    // Arrange
    const sourceVertex = createTestableVertex().withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: sourceVertex.id,
    };

    const bindings = createQuadBindingsForEntities([sourceVertex], []);
    const mockResponse = createQuadSparqlResponse(bindings);
    mockSparqlFetch.mockResolvedValue(mockResponse);

    // Act
    const result = await fetchNeighbors(mockSparqlFetch, request);

    // Assert
    expect(result.vertices).toStrictEqual([]);
    expect(result.edges).toStrictEqual([]);
  });

  test("should throw validation error for malformed SPARQL response", async () => {
    // Arrange
    const sourceVertex = createTestableVertex().withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: sourceVertex.id,
    };
    const malformedResponse = {
      head: { vars: ["subject", "predicate", "object"] },
      results: {
        bindings: [
          {
            subject: { type: "invalid", value: "test" }, // Invalid type
            predicate: { type: "uri", value: "http://example.com/pred" },
            object: { type: "literal", value: "test" },
          },
        ],
      },
    };
    mockSparqlFetch.mockResolvedValue(malformedResponse);

    // Act & Assert
    await expect(fetchNeighbors(mockSparqlFetch, request)).rejects.toThrow(
      validationErrorFor(
        sparqlResponseSchema(sparqlQuadBindingSchema),
        malformedResponse,
      ),
    );
  });

  test("should throw validation error for missing required fields", async () => {
    // Arrange
    const sourceVertex = createTestableVertex().withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: sourceVertex.id,
    };
    const invalidResponse = {
      head: { vars: ["subject", "predicate", "object"] },
      results: {
        bindings: [
          {
            // Missing subject field
            predicate: { type: "uri", value: "http://example.com/pred" },
            object: { type: "literal", value: "test" },
          },
        ],
      },
    };
    mockSparqlFetch.mockResolvedValue(invalidResponse);

    // Act & Assert
    await expect(fetchNeighbors(mockSparqlFetch, request)).rejects.toThrow(
      validationErrorFor(
        sparqlResponseSchema(sparqlQuadBindingSchema),
        invalidResponse,
      ),
    );
  });

  test("should throw validation error for response without head", async () => {
    // Arrange
    const sourceVertex = createTestableVertex().withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: sourceVertex.id,
    };
    const invalidResponse = {
      // Missing head
      results: {
        bindings: [],
      },
    };
    mockSparqlFetch.mockResolvedValue(invalidResponse);

    // Act & Assert
    await expect(fetchNeighbors(mockSparqlFetch, request)).rejects.toThrow(
      validationErrorFor(
        sparqlResponseSchema(sparqlQuadBindingSchema),
        invalidResponse,
      ),
    );
  });

  test("should throw validation error for response without results", async () => {
    // Arrange
    const sourceVertex = createTestableVertex().withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: sourceVertex.id,
    };
    const invalidResponse = {
      head: { vars: ["subject", "predicate", "object"] },
      // Missing results
    };
    mockSparqlFetch.mockResolvedValue(invalidResponse);

    // Act & Assert
    await expect(fetchNeighbors(mockSparqlFetch, request)).rejects.toThrow(
      validationErrorFor(
        sparqlResponseSchema(sparqlQuadBindingSchema),
        invalidResponse,
      ),
    );
  });

  test("should handle blank node vertices correctly", async () => {
    // Arrange
    const sourceVertex = createTestableVertex().withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: sourceVertex.id,
    };
    const blankNodeVertex = createTestableVertex().withRdfValues({
      isBlankNode: true,
    });
    const edge = createTestableEdge()
      .withSource(sourceVertex)
      .withTarget(blankNodeVertex)
      .withRdfValues();

    const bindings = createQuadBindingsForEntities(
      [sourceVertex, blankNodeVertex],
      [edge],
    );
    const mockResponse = createQuadSparqlResponse(bindings);
    mockSparqlFetch.mockResolvedValue(mockResponse);

    // Act
    const result = await fetchNeighbors(mockSparqlFetch, request);

    // Assert
    expect(result.vertices).toStrictEqual([blankNodeVertex.asVertex()]);
    expect(result.edges).toStrictEqual([edge.asEdge()]);
  });

  test("should pass request parameters to oneHopNeighborsTemplate", async () => {
    // Arrange
    const request: SPARQLNeighborsRequest = {
      resourceURI: createVertexId(createRandomUrlString()),
      subjectClasses: [createRandomUrlString()],
      attributeFilters: [{ name: "http://example.com/name", value: "test" }],
      excludedVertices: new Set([createVertexId(createRandomUrlString())]),
      limit: 10,
    };

    const mockResponse = createQuadSparqlResponse([]);
    mockSparqlFetch.mockResolvedValue(mockResponse);

    // Act
    await fetchNeighbors(mockSparqlFetch, request);

    // Assert
    expect(mockSparqlFetch).toHaveBeenCalledOnce();
    const [queryTemplate] = mockSparqlFetch.mock.calls[0];

    // Verify the query template contains expected elements
    expect(queryTemplate).toContain(request.resourceURI);
    expect(queryTemplate).toContain("LIMIT 10");
  });

  test("should handle sparqlFetch rejection", async () => {
    // Arrange
    const sourceVertex = createTestableVertex().withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: sourceVertex.id,
    };
    const fetchError = new Error("Network error");
    mockSparqlFetch.mockRejectedValue(fetchError);

    // Act & Assert
    await expect(fetchNeighbors(mockSparqlFetch, request)).rejects.toThrow(
      new Error("Network error"),
    );
  });

  test("should add missing source vertex from edge to vertices results", async () => {
    // Arrange
    const sourceVertex = createTestableVertex().withRdfValues();
    const targetVertex = createTestableVertex().withRdfValues();
    const edge = createTestableEdge()
      .withSource(sourceVertex)
      .withTarget(targetVertex)
      .withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: targetVertex.id,
    };

    // Only include target vertex in bindings, not the edge source
    const bindings = createQuadBindingsForEntities([targetVertex], [edge]);
    const mockResponse = createQuadSparqlResponse(bindings);
    mockSparqlFetch.mockResolvedValue(mockResponse);

    // Act
    const result = await fetchNeighbors(mockSparqlFetch, request);

    // Assert
    expect(result.vertices).toStrictEqual([
      createVertex({ id: edge.source.id }),
    ]);
    expect(result.edges).toStrictEqual([edge.asEdge()]);
  });

  test("should add missing target vertex from edge to vertices results", async () => {
    // Arrange
    const sourceVertex = createTestableVertex().withRdfValues();
    const targetVertex = createTestableVertex().withRdfValues();
    const edge = createTestableEdge()
      .withSource(sourceVertex)
      .withTarget(targetVertex)
      .withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: sourceVertex.id,
    };

    // Only include source vertex in bindings, not the edge source
    const bindings = createQuadBindingsForEntities([sourceVertex], [edge]);
    const mockResponse = createQuadSparqlResponse(bindings);
    mockSparqlFetch.mockResolvedValue(mockResponse);

    // Act
    const result = await fetchNeighbors(mockSparqlFetch, request);

    // Assert
    expect(result.vertices).toStrictEqual([
      createVertex({ id: edge.target.id }),
    ]);
    expect(result.edges).toStrictEqual([edge.asEdge()]);
  });

  test("should mark a blank node neighbor that has no bindings of its own", async () => {
    const sourceVertex = createTestableVertex().withRdfValues();
    const blankVertex = createTestableVertex().withRdfValues({
      isBlankNode: true,
    });
    const edge = createTestableEdge()
      .withSource(sourceVertex)
      .withTarget(blankVertex)
      .withRdfValues();
    const request: SPARQLNeighborsRequest = {
      resourceURI: sourceVertex.id,
    };

    const bindings = createQuadBindingsForEntities([sourceVertex], [edge]);
    mockSparqlFetch.mockResolvedValue(createQuadSparqlResponse(bindings));

    const result = await fetchNeighbors(mockSparqlFetch, request);

    expect(result.vertices).toStrictEqual([
      createVertex({ id: blankVertex.id, isBlankNode: true }),
    ]);
    expect(result.edges).toStrictEqual([edge.asEdge()]);
  });
});
