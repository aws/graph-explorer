// @vitest-environment happy-dom

import type { QueryEngine } from "@shared/types";

import { createRandomDate, createRandomName } from "@shared/utils/testing";
import { act as actOnStore } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";

import type { IriNamespace, RdfPrefix } from "@/utils/rdf";

import { getDisplayValueForScalar } from "@/connector/entities";
import {
  activeConnectionIdAtom,
  type AppStore,
  savedConnectionsAtom,
  createVertex,
  createVertexId,
  createVertexType,
  type DisplayAttribute,
  type EntityProperties,
  displayVertexSelector,
  getAppStore,
  getRawId,
  nodesAtom,
  schemaAtom,
  type SchemaStorageModel,
  useDisplayVertexFromVertex,
  useDisplayVerticesFromVertices,
  useDisplayVerticesInCanvas,
  userVertexStylesAtom,
  type Vertex,
  type VertexStyleStorage,
} from "@/core";
import {
  formatDate,
  LABELS,
  RESERVED_ID_PROPERTY,
  RESERVED_TYPES_PROPERTY,
} from "@/utils";
import {
  createRandomSavedConnection,
  createRandomSchema,
  createRandomVertex,
  createRandomVertexId,
  createRandomVertexStyleStorage,
  createRandomVertexTypeConfig,
  DbState,
  renderHookWithJotai,
  renderHookWithState,
} from "@/utils/testing";

describe("useDisplayVertexFromVertex", () => {
  it("should keep the same ID", () => {
    const vertex = createRandomVertex();
    expect(act(vertex).id).toStrictEqual(vertex.id);
  });

  it("should be a vertex", () => {
    const vertex = createRandomVertex();
    expect(act(vertex).entityType).toStrictEqual("vertex");
  });

  it("should have a display ID equal to the vertex ID", () => {
    const vertex = createRandomVertex();
    expect(act(vertex).displayId).toStrictEqual(getRawId(vertex.id));
  });

  it("should have the display name be the sanitized vertex ID", () => {
    const vertex = createRandomVertex();
    expect(act(vertex).displayName).toStrictEqual(getRawId(vertex.id));
  });

  it("should have the display description be the vertex type", () => {
    const vertex = createRandomVertex();
    expect(act(vertex).displayDescription).toStrictEqual(vertex.type);
  });

  it("should have the display types be missing type label when no types", () => {
    const vertex = createVertex({
      id: createRandomVertexId(),
      types: [],
    });
    expect(act(vertex).displayTypes).toStrictEqual(LABELS.MISSING_TYPE);
  });

  it("should use the display label from user styles", () => {
    const dbState = new DbState();
    const vertex = createRandomVertex();

    // Schema vertex config
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.type = vertex.type;
    vtConfig.displayLabel = createRandomName("schema");
    dbState.activeSchema.vertices.push(vtConfig);

    // User vertex styles
    const userPrefs = createRandomVertexStyleStorage();
    userPrefs.type = vertex.type;
    userPrefs.displayLabel = createRandomName("userPrefs");
    dbState.vertexStyles.set(userPrefs.type, userPrefs);

    const { result } = renderHookWithState(
      () => useDisplayVertexFromVertex(vertex),
      dbState,
    );

    expect(result.current.displayTypes).toStrictEqual(userPrefs.displayLabel);
  });

  it("falls back to the type when the stored display label is empty", () => {
    const dbState = new DbState();
    const vertex = createRandomVertex();
    dbState.addVertexStyle(vertex.type, { displayLabel: "" });

    const { result } = renderHookWithState(
      () => useDisplayVertexFromVertex(vertex),
      dbState,
    );

    expect(result.current.displayTypes).toStrictEqual(vertex.type);
  });

  it("should have display types that list all types in gremlin", () => {
    const vertex = createRandomVertex();
    const schema = createRandomSchema();

    const vtConfig1 = createRandomVertexTypeConfig();
    vtConfig1.type = vertex.type;
    schema.vertices.push(vtConfig1);

    const vtConfig2 = createRandomVertexTypeConfig();
    schema.vertices.push(vtConfig2);

    vertex.types = [vtConfig1.type, vtConfig2.type];

    expect(
      act(vertex, withSchemaAndConnection(schema, "gremlin")).displayTypes,
    ).toStrictEqual(`${vtConfig1.type}, ${vtConfig2.type}`);
  });

  it("should have display types that list all types in sparql", () => {
    const vertex = createRandomVertex();
    vertex.type = createVertexType("http://www.example.com/class#bar");
    const schema = createRandomSchema();
    schema.prefixes = [
      {
        prefix: "example-class" as RdfPrefix,
        uri: "http://www.example.com/class#" as IriNamespace,
      },
    ];

    const vtConfig1 = createRandomVertexTypeConfig();
    delete vtConfig1.displayLabel;
    vtConfig1.type = vertex.type;
    schema.vertices.push(vtConfig1);

    const vtConfig2 = createRandomVertexTypeConfig();
    vtConfig2.type = createVertexType("http://www.example.com/class#baz");
    delete vtConfig2.displayLabel;
    schema.vertices.push(vtConfig2);

    vertex.types = [vtConfig1.type, vtConfig2.type];

    expect(
      act(vertex, withSchemaAndConnection(schema, "sparql")).displayTypes,
    ).toStrictEqual(`example-class:bar, example-class:baz`);
  });

  it("should have sorted attributes", () => {
    const vertex = createRandomVertex();
    const attributes: DisplayAttribute[] = Object.entries(vertex.attributes)
      .map(([key, value]) => ({
        name: key,
        displayLabel: key,
        displayValue: getDisplayValueForScalar(value),
      }))
      .toSorted((a, b) => a.displayLabel.localeCompare(b.displayLabel));

    expect(act(vertex).attributes).toStrictEqual(attributes);
  });

  it("should format date values in attribute", () => {
    const vertex = createRandomVertex();
    const schema = createRandomSchema();

    const created = createRandomDate();
    vertex.attributes = {
      ...vertex.attributes,
      created,
    };

    const actualAttribute = act(vertex, withSchema(schema)).attributes.find(
      attr => attr.name === "created",
    );
    expect(actualAttribute?.displayValue).toStrictEqual(formatDate(created));
  });

  it("should not add missing attributes from schema config", () => {
    const vertex = createRandomVertex();
    const schema = createRandomSchema();
    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.type = vertex.type;
    schema.vertices.push(vtConfig);

    const result = act(vertex, withSchema(schema));

    expect(Object.keys(result.attributes)).not.toBe(
      expect.arrayContaining(vtConfig.attributes.map(a => a.name)),
    );
  });

  it("should replace uri with prefixes when available", () => {
    const vertex = createRandomVertex();
    vertex.id = createVertexId("http://www.example.com/resources#foo");
    vertex.type = createVertexType("http://www.example.com/class#bar");
    vertex.types = [createVertexType("http://www.example.com/class#bar")];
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

    const displayVertex = act(
      vertex,
      withSchemaAndConnection(schema, "sparql"),
    );
    expect(displayVertex.displayId).toStrictEqual("example:foo");
    expect(displayVertex.displayTypes).toStrictEqual("example-class:bar");
  });

  // Helpers

  function act(vertex: Vertex, initializeState?: (store: AppStore) => void) {
    const { result } = renderHookWithJotai(
      () => useDisplayVertexFromVertex(vertex),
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

describe("useDisplayVerticesFromVertices", () => {
  it("maps vertices that are not on the canvas", () => {
    const first = createRandomVertex();
    const second = createRandomVertex();

    const { result } = renderHookWithState(() =>
      useDisplayVerticesFromVertices([first, second]),
    );

    expect(
      Array.from(result.current, ([id, vertex]) => [id, vertex.displayTypes]),
    ).toStrictEqual([
      [first.id, first.type],
      [second.id, second.type],
    ]);
  });

  it("uses the display label from user styles", () => {
    const dbState = new DbState();
    const vertex = createRandomVertex();

    const vtConfig = createRandomVertexTypeConfig();
    vtConfig.type = vertex.type;
    vtConfig.displayLabel = createRandomName("schema");
    dbState.activeSchema.vertices.push(vtConfig);

    const userPrefs = createRandomVertexStyleStorage();
    userPrefs.type = vertex.type;
    userPrefs.displayLabel = createRandomName("userPrefs");
    dbState.vertexStyles.set(userPrefs.type, userPrefs);

    const { result } = renderHookWithState(
      () => useDisplayVerticesFromVertices([vertex]),
      dbState,
    );

    expect(result.current.get(vertex.id)?.displayTypes).toStrictEqual(
      userPrefs.displayLabel,
    );
  });
});

describe("useDisplayVerticesInCanvas", () => {
  it("keeps an unchanged vertex's display object when another vertex is added", () => {
    const dbState = new DbState();
    const vertex = createRandomVertex();
    dbState.addVertexToGraph(vertex);

    const { result } = renderHookWithState(
      () => useDisplayVerticesInCanvas(),
      dbState,
    );
    const before = result.current.get(vertex.id);

    const added = createRandomVertex();
    actOnStore(() => {
      getAppStore().set(nodesAtom, prev => new Map(prev).set(added.id, added));
    });

    expect(result.current.has(added.id)).toBe(true);
    expect(result.current.get(vertex.id)).toBe(before);
  });

  it("follows a canvas vertex replaced under the same id", () => {
    const dbState = new DbState();
    const vertex = createRandomVertex();
    dbState.addVertexToGraph(vertex);
    const attributeName = createRandomName("attribute");
    const attributeValue = createRandomName("value");

    const { result } = renderHookWithState(
      () => useDisplayVerticesInCanvas(),
      dbState,
    );

    actOnStore(() => {
      getAppStore().set(nodesAtom, prev =>
        new Map(prev).set(vertex.id, {
          ...vertex,
          attributes: { ...vertex.attributes, [attributeName]: attributeValue },
        }),
      );
    });

    expect(
      result.current
        .get(vertex.id)
        ?.attributes.find(attribute => attribute.name === attributeName)
        ?.displayValue,
    ).toBe(attributeValue);
  });

  it("adds no family entry when a canvas vertex is replaced under the same id", () => {
    const dbState = new DbState();
    const vertex = createRandomVertex();
    dbState.addVertexToGraph(vertex);

    renderHookWithState(() => useDisplayVerticesInCanvas(), dbState);
    const entriesBefore = Array.from(displayVertexSelector.getParams()).length;

    for (const value of ["first", "second", "third"]) {
      actOnStore(() => {
        getAppStore().set(nodesAtom, prev =>
          new Map(prev).set(vertex.id, {
            ...vertex,
            attributes: { ...vertex.attributes, replaced: value },
          }),
        );
      });
    }

    expect(Array.from(displayVertexSelector.getParams()).length).toBe(
      entriesBefore,
    );
  });

  it("keeps a vertex's display object when another type's style changes", () => {
    const dbState = new DbState();
    const person = createVertexType("Person");
    const company = createVertexType("Company");
    const vertex = createVertex({
      id: createRandomVertexId(),
      types: [person],
    });
    dbState.addVertexToGraph(vertex);
    dbState.addVertexStyle(company, { color: "#00ff00" });

    const { result } = renderHookWithState(
      () => useDisplayVerticesInCanvas(),
      dbState,
    );
    const before = result.current.get(vertex.id);

    actOnStore(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(company, {
          ...prev.get(company),
          color: "#0000ff",
          type: company,
        }),
      );
    });

    expect(result.current.get(vertex.id)).toBe(before);
  });

  it("keeps every display object when a type's color changes", () => {
    const dbState = new DbState();
    const person = createVertexType("Person");
    const vertex = createVertex({
      id: createRandomVertexId(),
      types: [person],
    });
    dbState.addVertexToGraph(vertex);

    const { result } = renderHookWithState(
      () => useDisplayVerticesInCanvas(),
      dbState,
    );
    const mapBefore = result.current;
    const before = result.current.get(vertex.id);

    actOnStore(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(person, {
          ...prev.get(person),
          color: "#0000ff",
          type: person,
        }),
      );
    });

    expect(result.current).toBe(mapBefore);
    expect(result.current.get(vertex.id)).toBe(before);
  });

  it("re-derives only the edited type's vertices when a display field changes", () => {
    const dbState = new DbState();
    const person = createVertexType("Person");
    const company = createVertexType("Company");
    const personVertex = createVertex({
      id: createRandomVertexId(),
      types: [person],
    });
    const companyVertex = createVertex({
      id: createRandomVertexId(),
      types: [company],
    });
    dbState.addVertexToGraph(personVertex);
    dbState.addVertexToGraph(companyVertex);

    const { result } = renderHookWithState(
      () => useDisplayVerticesInCanvas(),
      dbState,
    );
    const companyBefore = result.current.get(companyVertex.id);

    actOnStore(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(person, {
          ...prev.get(person),
          displayNameAttribute: RESERVED_TYPES_PROPERTY,
          type: person,
        }),
      );
    });

    const personAfter = result.current.get(personVertex.id);
    expect(personAfter?.displayName).toBe(personAfter?.displayTypes);
    expect(result.current.get(companyVertex.id)).toBe(companyBefore);
  });

  it("re-derives a vertex when any of its types' display label changes", () => {
    const dbState = new DbState();
    const person = createVertexType("Person");
    const company = createVertexType("Company");
    const vertex = createVertex({
      id: createRandomVertexId(),
      types: [person, company],
    });
    dbState.addVertexToGraph(vertex);

    const { result } = renderHookWithState(
      () => useDisplayVerticesInCanvas(),
      dbState,
    );

    actOnStore(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(company, {
          ...prev.get(company),
          displayLabel: "Firm",
          type: company,
        }),
      );
    });

    expect(result.current.get(vertex.id)?.displayTypes).toBe("Person, Firm");
  });

  it("re-derives a vertex when its type's description attribute changes", () => {
    const dbState = new DbState();
    const person = createVertexType("Person");
    const vertex = createVertex({
      id: createRandomVertexId(),
      types: [person],
    });
    dbState.addVertexToGraph(vertex);

    const { result } = renderHookWithState(
      () => useDisplayVerticesInCanvas(),
      dbState,
    );

    actOnStore(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(person, {
          ...prev.get(person),
          longDisplayNameAttribute: RESERVED_ID_PROPERTY,
          type: person,
        }),
      );
    });

    const after = result.current.get(vertex.id);
    expect(after?.displayDescription).toBe(after?.displayId);
    expect(after?.displayDescription).not.toBe(after?.displayTypes);
  });
});

describe("isHighlighted", () => {
  const person = createVertexType("Person");

  function isHighlighted(
    attributes: EntityProperties,
    style: Partial<VertexStyleStorage>,
  ) {
    const dbState = new DbState();
    dbState.addVertexStyle(person, style);
    const vertex = createVertex({
      id: createRandomVertexId(),
      types: [person],
      attributes,
    });
    const { result } = renderHookWithState(
      () => useDisplayVertexFromVertex(vertex),
      dbState,
    );
    return result.current.isHighlighted;
  }

  it.each([true, "true", "True", " TRUE "])(
    "highlights a vertex whose property is %j by default",
    value => {
      expect(
        isHighlighted({ enabled: value }, { highlightProperty: "enabled" }),
      ).toBe(true);
    },
  );

  it.each([false, "false", "", 0, 1])(
    "does not highlight a vertex whose property is %j",
    value => {
      expect(
        isHighlighted({ enabled: value }, { highlightProperty: "enabled" }),
      ).toBe(false);
    },
  );

  it("does not highlight a vertex without the property", () => {
    expect(
      isHighlighted({ other: true }, { highlightProperty: "enabled" }),
    ).toBe(false);
  });

  it("does not highlight when the style names no property", () => {
    expect(isHighlighted({ enabled: true }, {})).toBe(false);
  });

  it("does not read inherited object members as properties", () => {
    expect(
      isHighlighted(
        {},
        {
          highlightProperty: "toString",
          highlightValue: String(Object.prototype.toString),
        },
      ),
    ).toBe(false);
  });

  it("compares against the chosen value", () => {
    const style = { highlightProperty: "level", highlightValue: "3" };

    expect(isHighlighted({ level: 3 }, style)).toBe(true);
    expect(isHighlighted({ level: 30 }, style)).toBe(false);
  });
});
