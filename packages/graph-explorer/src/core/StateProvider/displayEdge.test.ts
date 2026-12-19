// @vitest-environment happy-dom

import type { QueryEngine } from "@shared/types";

import { createRandomDate, createRandomName } from "@shared/utils/testing";
import { act as actOnStore } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import type { IriNamespace, RdfPrefix } from "@/utils/rdf";

import { getDisplayValueForScalar } from "@/connector/entities";
import {
  activeConnectionIdAtom,
  type AppStore,
  savedConnectionsAtom,
  createEdge,
  createEdgeId,
  createEdgeType,
  type Edge,
  edgesAtom,
  getAppStore,
  getRawId,
  schemaAtom,
  type SchemaStorageModel,
  userEdgeStylesAtom,
} from "@/core";
import {
  formatDate,
  RESERVED_ID_PROPERTY,
  RESERVED_TYPES_PROPERTY,
} from "@/utils";
import {
  createRandomEdge,
  createRandomEdgeStyleStorage,
  createRandomEdgeTypeConfig,
  createRandomSavedConnection,
  createRandomSchema,
  DbState,
  renderHookWithJotai,
  renderHookWithState,
} from "@/utils/testing";

import type { DisplayAttribute } from "./displayAttribute";

import {
  displayEdgeSelector,
  useDisplayEdgeFromEdge,
  useDisplayEdgeInCanvas,
  useDisplayEdgesInCanvas,
} from "./displayEdge";

describe("useDisplayEdgeFromEdge", () => {
  let dbState = new DbState();

  beforeEach(() => {
    dbState = new DbState();
  });

  function renderHookDisplayEdgeFromEdge(edge: Edge) {
    return renderHookWithState(() => useDisplayEdgeFromEdge(edge), dbState);
  }

  it("should keep the same ID", () => {
    const edge = createRandomEdge();
    expect(act(edge).id).toStrictEqual(edge.id);
  });

  it("should be an edge", () => {
    const edge = createRandomEdge();
    expect(act(edge).entityType).toStrictEqual("edge");
  });

  it("should have a display ID equal to the edge ID", () => {
    const edge = createRandomEdge();
    expect(act(edge).displayId).toStrictEqual(getRawId(edge.id));
  });

  it("should have the display name be the types", () => {
    const edge = createRandomEdge();
    expect(act(edge).displayName).toStrictEqual(edge.type);
  });

  it("should contain the ID of the source and target vertices", () => {
    const edge = createRandomEdge();

    expect(act(edge).sourceId).toStrictEqual(String(edge.sourceId));
    expect(act(edge).targetId).toStrictEqual(String(edge.targetId));
  });

  it("should have display name that matches the attribute value", () => {
    const edge = createRandomEdge();
    // Get the first attribute
    const attribute = Object.entries(edge.attributes).map(([name, value]) => ({
      name,
      value,
    }))[0];

    dbState.addEdgeStyle(edge.type, {
      displayNameAttribute: attribute.name,
    });

    const { result } = renderHookDisplayEdgeFromEdge(edge);

    expect(result.current.displayName).toStrictEqual(
      getDisplayValueForScalar(attribute.value),
    );
  });

  it("ignores a display name attribute stored on the schema", () => {
    const edge = createRandomEdge();
    const schema = createRandomSchema();

    const etConfig = createRandomEdgeTypeConfig();
    etConfig.type = edge.type;
    etConfig.displayNameAttribute = "type";
    schema.edges.push(etConfig);

    expect(
      act(edge, withSchemaAndConnection(schema, "gremlin")).displayName,
    ).toStrictEqual(edge.type);
  });

  it("should ignore display label from schema", () => {
    const dbState = new DbState();
    const edge = createRandomEdge();

    const etConfig = createRandomEdgeTypeConfig();
    etConfig.type = edge.type;
    etConfig.displayLabel = createRandomName("schema");
    dbState.activeSchema.edges.push(etConfig);

    const { result } = renderHookWithState(
      () => useDisplayEdgeFromEdge(edge),
      dbState,
    );

    expect(result.current.displayTypes).toStrictEqual(edge.type);
  });

  it("should use display label from user styles", () => {
    const dbState = new DbState();
    const edge = createRandomEdge();

    const etConfig = createRandomEdgeTypeConfig();
    etConfig.type = edge.type;
    etConfig.displayLabel = createRandomName("schema");
    dbState.activeSchema.edges.push(etConfig);

    const edgePrefs = createRandomEdgeStyleStorage();
    edgePrefs.type = edge.type;
    edgePrefs.displayLabel = createRandomName("prefs");
    dbState.edgeStyles.set(edgePrefs.type, edgePrefs);

    const { result } = renderHookWithState(
      () => useDisplayEdgeFromEdge(edge),
      dbState,
    );

    expect(result.current.displayTypes).toStrictEqual(edgePrefs.displayLabel);
  });

  it("should have display types that list all types in gremlin", () => {
    const edge = createRandomEdge();
    const schema = createRandomSchema();

    const etConfig = createRandomEdgeTypeConfig();
    etConfig.type = edge.type;
    schema.edges.push(etConfig);

    edge.type = etConfig.type;

    expect(
      act(edge, withSchemaAndConnection(schema, "gremlin")).displayTypes,
    ).toStrictEqual(etConfig.type);
  });

  it("should have display types that list all types in sparql", () => {
    const edge = createRandomEdge();
    edge.type = createEdgeType("http://www.example.com/class#bar");
    const schema = createRandomSchema();
    schema.prefixes = [
      {
        prefix: "example-class" as RdfPrefix,
        uri: "http://www.example.com/class#" as IriNamespace,
      },
    ];

    const etConfig = createRandomEdgeTypeConfig();
    etConfig.type = edge.type;
    schema.edges.push(etConfig);

    edge.type = etConfig.type;

    expect(
      act(edge, withSchemaAndConnection(schema, "sparql")).displayTypes,
    ).toStrictEqual(`example-class:bar`);
  });

  it.each<QueryEngine>(["gremlin", "openCypher"])(
    "shortens an IRI type but keeps the IRI ID for %s",
    queryEngine => {
      const edge = createRandomEdge();
      edge.id = createEdgeId("http://www.example.com/resources#e1");
      edge.type = createEdgeType("http://www.example.com/class#bar");
      const schema = createRandomSchema();
      schema.prefixes = [
        {
          prefix: "example" as RdfPrefix,
          uri: "http://www.example.com/resources#" as IriNamespace,
        },
        {
          prefix: "example-class" as RdfPrefix,
          uri: "http://www.example.com/class#" as IriNamespace,
        },
      ];

      const displayEdge = act(
        edge,
        withSchemaAndConnection(schema, queryEngine),
      );

      expect(displayEdge.displayId).toStrictEqual(
        "http://www.example.com/resources#e1",
      );
      expect(displayEdge.displayTypes).toStrictEqual("example-class:bar");
    },
  );

  it("should have sorted attributes", () => {
    const edge = createRandomEdge();
    const attributes: DisplayAttribute[] = Object.entries(edge.attributes)
      .map(([key, value]) => ({
        name: key,
        displayLabel: key,
        displayLabelIri: undefined,
        displayValue: getDisplayValueForScalar(value),
      }))
      .toSorted((a, b) => a.displayLabel.localeCompare(b.displayLabel));

    expect(act(edge).attributes).toStrictEqual(attributes);
  });

  it("should format date values in attribute", () => {
    const edge = createRandomEdge();
    const schema = createRandomSchema();

    const created = createRandomDate();
    edge.attributes = {
      ...edge.attributes,
      created,
    };

    const actualAttribute = act(edge, withSchema(schema)).attributes.find(
      attr => attr.name === "created",
    );
    expect(actualAttribute?.displayValue).toStrictEqual(formatDate(created));
  });

  it("should format date values in attribute", () => {
    const edge = createRandomEdge();
    const schema = createRandomSchema();

    const created = createRandomDate();
    edge.attributes = {
      ...edge.attributes,
      created,
    };

    const actualAttribute = act(edge, withSchema(schema)).attributes.find(
      attr => attr.name === "created",
    );
    expect(actualAttribute?.displayValue).toStrictEqual(formatDate(created));
  });

  // Helpers

  function act(edge: Edge, initializeState?: (store: AppStore) => void) {
    const { result } = renderHookWithJotai(
      () => useDisplayEdgeFromEdge(edge),
      initializeState,
    );
    return result.current;
  }

  function withSchema(schema: SchemaStorageModel) {
    const config = createRandomSavedConnection();
    return (store: AppStore) => {
      store.set(savedConnectionsAtom, new Map([[config.id, config]]));
      store.set(schemaAtom, new Map([[config.id, schema]]));
      store.set(activeConnectionIdAtom, config.id);
    };
  }

  function withSchemaAndConnection(
    schema: SchemaStorageModel,
    queryEngine: QueryEngine,
  ) {
    const config = createRandomSavedConnection();
    config.connection!.queryEngine = queryEngine;
    return (store: AppStore) => {
      store.set(savedConnectionsAtom, new Map([[config.id, config]]));
      store.set(schemaAtom, new Map([[config.id, schema]]));
      store.set(activeConnectionIdAtom, config.id);
    };
  }
});

describe("full IRI behind shortened edge names", () => {
  /** A state whose schema defines the `ont` prefix for `http://example.org/ont#`. */
  function stateWithOntPrefix(queryEngine: QueryEngine) {
    const state = new DbState();
    state.activeConnection.connection!.queryEngine = queryEngine;
    state.activeSchema.prefixes = [
      {
        prefix: "ont" as RdfPrefix,
        uri: "http://example.org/ont#" as IriNamespace,
      },
    ];
    return state;
  }

  function displayEdgeOf(edge: Edge, state: DbState) {
    const { result } = renderHookWithState(
      () => useDisplayEdgeFromEdge(edge),
      state,
    );
    return result.current;
  }

  const knows = createEdge({
    id: "e1",
    type: "http://example.org/ont#knows",
    sourceId: "v1",
    targetId: "v2",
  });

  it("uses the type IRI for the SPARQL ID", () => {
    const state = stateWithOntPrefix("sparql");
    state.addEdgeStyle(knows.type, {
      displayNameAttribute: RESERVED_ID_PROPERTY,
    });

    const result = displayEdgeOf(knows, state);

    expect({
      displayId: result.displayId,
      displayIdIri: result.displayIdIri,
      displayTypes: result.displayTypes,
      displayTypesIri: result.displayTypesIri,
      displayName: result.displayName,
      displayNameIri: result.displayNameIri,
    }).toStrictEqual({
      displayId: "ont:knows",
      displayIdIri: "http://example.org/ont#knows",
      displayTypes: "ont:knows",
      displayTypesIri: "http://example.org/ont#knows",
      displayName: "ont:knows",
      displayNameIri: "http://example.org/ont#knows",
    });
  });

  it.each<QueryEngine>(["gremlin", "openCypher"])(
    "has no IRI for the ID but keeps it for the type for %s",
    queryEngine => {
      const state = stateWithOntPrefix(queryEngine);
      state.addEdgeStyle(knows.type, {
        displayNameAttribute: RESERVED_TYPES_PROPERTY,
      });

      const result = displayEdgeOf(knows, state);

      expect(result.displayId).toBe("e1");
      expect(result.displayIdIri).toBeUndefined();
      expect(result.displayTypesIri).toBe("http://example.org/ont#knows");
      expect(result.displayNameIri).toBe("http://example.org/ont#knows");
    },
  );

  it("has no IRI for a type with a user display label", () => {
    const state = stateWithOntPrefix("sparql");
    state.addEdgeStyle(knows.type, { displayLabel: "Knows" });

    const result = displayEdgeOf(knows, state);

    expect(result.displayTypes).toBe("Knows");
    expect(result.displayTypesIri).toBeUndefined();
    expect(result.displayIdIri).toBeUndefined();
  });

  it("has no IRI for a label written as ont:knows", () => {
    const edge = createEdge({
      id: "e1",
      type: "ont:knows",
      sourceId: "v1",
      targetId: "v2",
    });

    const result = displayEdgeOf(edge, stateWithOntPrefix("gremlin"));

    expect(result.displayTypes).toBe("ont:knows");
    expect(result.displayTypesIri).toBeUndefined();
  });
});

describe("useDisplayEdgeInCanvas", () => {
  it("maps a canvas edge by its id", () => {
    const dbState = new DbState();
    const edge = createRandomEdge();
    dbState.addEdgeToGraph(edge);

    const { result } = renderHookWithState(
      () => useDisplayEdgeInCanvas(edge.id),
      dbState,
    );

    expect({
      id: result.current.id,
      type: result.current.type,
      displayTypes: result.current.displayTypes,
    }).toStrictEqual({ id: edge.id, type: edge.type, displayTypes: edge.type });
  });
});

describe("useDisplayEdgesInCanvas", () => {
  it("follows a canvas edge replaced under the same id", () => {
    const dbState = new DbState();
    const edge = createRandomEdge();
    dbState.addEdgeToGraph(edge);
    const attributeName = createRandomName("attribute");
    const attributeValue = createRandomName("value");

    const { result } = renderHookWithState(
      () => useDisplayEdgesInCanvas(),
      dbState,
    );

    actOnStore(() => {
      getAppStore().set(edgesAtom, prev =>
        new Map(prev).set(edge.id, {
          ...edge,
          attributes: { ...edge.attributes, [attributeName]: attributeValue },
        }),
      );
    });

    expect(
      result.current
        .get(edge.id)
        ?.attributes.find(attribute => attribute.name === attributeName)
        ?.displayValue,
    ).toBe(attributeValue);
  });

  it("adds no family entry when a canvas edge is replaced under the same id", () => {
    const dbState = new DbState();
    const edge = createRandomEdge();
    dbState.addEdgeToGraph(edge);

    renderHookWithState(() => useDisplayEdgesInCanvas(), dbState);
    const entriesBefore = Array.from(displayEdgeSelector.getParams()).length;

    for (const value of ["first", "second", "third"]) {
      actOnStore(() => {
        getAppStore().set(edgesAtom, prev =>
          new Map(prev).set(edge.id, {
            ...edge,
            attributes: { ...edge.attributes, replaced: value },
          }),
        );
      });
    }

    expect(Array.from(displayEdgeSelector.getParams()).length).toBe(
      entriesBefore,
    );
  });

  it("keeps an edge's display object when another type's style changes", () => {
    const dbState = new DbState();
    const worksAt = createEdgeType("WORKS_AT");
    const owns = createEdgeType("OWNS");
    const edge = { ...createRandomEdge(), type: worksAt };
    dbState.addEdgeToGraph(edge);

    const { result } = renderHookWithState(
      () => useDisplayEdgesInCanvas(),
      dbState,
    );
    const before = result.current.get(edge.id);

    actOnStore(() => {
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(owns, {
          ...prev.get(owns),
          lineColor: "#0000ff",
          type: owns,
        }),
      );
    });

    expect(result.current.get(edge.id)).toBe(before);
  });

  it("keeps every display object when a type's line color changes", () => {
    const dbState = new DbState();
    const worksAt = createEdgeType("WORKS_AT");
    const edge = { ...createRandomEdge(), type: worksAt };
    dbState.addEdgeToGraph(edge);

    const { result } = renderHookWithState(
      () => useDisplayEdgesInCanvas(),
      dbState,
    );
    const mapBefore = result.current;
    const before = result.current.get(edge.id);

    actOnStore(() => {
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(worksAt, {
          ...prev.get(worksAt),
          lineColor: "#0000ff",
          type: worksAt,
        }),
      );
    });

    expect(result.current).toBe(mapBefore);
    expect(result.current.get(edge.id)).toBe(before);
  });

  it("re-derives only the edited type's edges when a display field changes", () => {
    const dbState = new DbState();
    const worksAt = createEdgeType("WORKS_AT");
    const owns = createEdgeType("OWNS");
    const worksAtEdge = { ...createRandomEdge(), type: worksAt };
    const ownsEdge = { ...createRandomEdge(), type: owns };
    dbState.addEdgeToGraph(worksAtEdge);
    dbState.addEdgeToGraph(ownsEdge);

    const { result } = renderHookWithState(
      () => useDisplayEdgesInCanvas(),
      dbState,
    );
    const ownsBefore = result.current.get(ownsEdge.id);

    actOnStore(() => {
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(worksAt, {
          ...prev.get(worksAt),
          displayNameAttribute: RESERVED_ID_PROPERTY,
          type: worksAt,
        }),
      );
    });

    const worksAtAfter = result.current.get(worksAtEdge.id);
    expect(worksAtAfter?.displayName).toBe(worksAtAfter?.displayId);
    expect(result.current.get(ownsEdge.id)).toBe(ownsBefore);
  });

  it("re-derives an edge when its type's display label changes", () => {
    const dbState = new DbState();
    const worksAt = createEdgeType("WORKS_AT");
    const edge = { ...createRandomEdge(), type: worksAt };
    dbState.addEdgeToGraph(edge);

    const { result } = renderHookWithState(
      () => useDisplayEdgesInCanvas(),
      dbState,
    );

    actOnStore(() => {
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(worksAt, {
          ...prev.get(worksAt),
          displayLabel: "Employment",
          type: worksAt,
        }),
      );
    });

    expect(result.current.get(edge.id)?.displayTypes).toBe("Employment");
  });
});
