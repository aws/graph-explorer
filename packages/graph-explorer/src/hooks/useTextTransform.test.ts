// @vitest-environment happy-dom

import type { QueryEngine } from "@shared/types";

import { describe, expect, it } from "vite-plus/test";

import type { IriNamespace, RdfPrefix } from "@/utils/rdf";

import { DbState, renderHookWithState } from "@/utils/testing";

import useTextTransform, {
  iriIfShortened,
  useValueTransform,
} from "./useTextTransform";

const queryEngines: QueryEngine[] = ["gremlin", "openCypher", "sparql"];

function stateWithPrefixes(queryEngine: QueryEngine) {
  const state = new DbState();
  state.activeConnection.connection!.queryEngine = queryEngine;
  state.activeSchema.prefixes = [
    {
      prefix: "ex" as RdfPrefix,
      uri: "http://example.org/" as IriNamespace,
    },
  ];
  return state;
}

describe("useTextTransform", () => {
  it.each(queryEngines)("shortens an IRI with a user prefix for %s", engine => {
    const { result } = renderHookWithState(
      () => useTextTransform(),
      stateWithPrefixes(engine),
    );

    expect(result.current("http://example.org/Person")).toBe("ex:Person");
  });

  it.each(queryEngines)(
    "shortens an IRI with a common prefix for %s",
    engine => {
      const { result } = renderHookWithState(
        () => useTextTransform(),
        stateWithPrefixes(engine),
      );

      expect(
        result.current("http://www.w3.org/1999/02/22-rdf-syntax-ns#type"),
      ).toBe("rdf:type");
    },
  );

  it.each(queryEngines)(
    "keeps an IRI no prefix covers as written for %s",
    engine => {
      const { result } = renderHookWithState(
        () => useTextTransform(),
        stateWithPrefixes(engine),
      );

      expect(result.current("http://www.some-uri.com/thing")).toBe(
        "http://www.some-uri.com/thing",
      );
    },
  );

  describe.each(queryEngines)("text that is not an IRI for %s", engine => {
    it.each([
      "Person",
      "this is a test",
      "a:b",
      "Person/Employee",
      "http-ish",
      "user:42",
      "12:30",
      "urn:isbn:123",
      "http://host/",
      "http://example.org/a b",
      "str\u{1F600}abcdef",
    ])("passes %s through unchanged", text => {
      const { result } = renderHookWithState(
        () => useTextTransform(),
        stateWithPrefixes(engine),
      );

      expect(result.current(text)).toBe(text);
    });
  });

  it("returns an empty string for empty text", () => {
    const { result } = renderHookWithState(() => useTextTransform());

    expect(result.current("")).toBe("");
  });
});

describe("useValueTransform", () => {
  it.each<QueryEngine>(["gremlin", "openCypher"])(
    "keeps an IRI value as written for %s",
    engine => {
      const { result } = renderHookWithState(
        () => useValueTransform(),
        stateWithPrefixes(engine),
      );

      expect(result.current("http://example.org/Person")).toBe(
        "http://example.org/Person",
      );
    },
  );

  it("shortens an IRI value for SPARQL", () => {
    const { result } = renderHookWithState(
      () => useValueTransform(),
      stateWithPrefixes("sparql"),
    );

    expect(result.current("http://example.org/Person")).toBe("ex:Person");
  });
});

describe("iriIfShortened", () => {
  it("returns the full IRI when the shown text is shorter", () => {
    expect(iriIfShortened("http://example.org/Person", "ex:Person")).toBe(
      "http://example.org/Person",
    );
  });

  it("returns undefined when the text shows as written", () => {
    expect(iriIfShortened("ex:Person", "ex:Person")).toBeUndefined();
  });

  it("returns undefined for empty text", () => {
    expect(iriIfShortened("", "")).toBeUndefined();
  });

  it.each(queryEngines)(
    "returns undefined for a literal prefixed name for %s",
    engine => {
      const { result } = renderHookWithState(
        () => useTextTransform(),
        stateWithPrefixes(engine),
      );

      expect(
        iriIfShortened("ex:Person", result.current("ex:Person")),
      ).toBeUndefined();
    },
  );
});
