import { atom, useAtomValue } from "jotai";
import { atomFamily } from "jotai-family";
import { useAtomCallback } from "jotai/utils";
import { useCallback } from "react";

import {
  activeSchemaAtom,
  type AttributeConfig,
  edgeStyleByTypeAtom,
  type EdgeType,
  type EdgeTypeConfig,
  edgeTypeConfigSelector,
  vertexStyleByTypeAtom,
  type VertexType,
  type VertexTypeConfig,
  vertexTypeConfigSelector,
} from "@/core";
import {
  iriIfShortened,
  type TextTransformer,
  textTransformSelector,
} from "@/hooks";
import { LABELS, SEARCH_TOKENS } from "@/utils";

import { sortAttributeByName } from "./sortAttributeByName";

export type DisplayVertexTypeConfig = {
  type: VertexType;
  displayLabel: string;
  /** The full type, set only when a namespace prefix shortened `displayLabel`. */
  displayLabelIri?: string;
  attributes: DisplayConfigAttribute[];
};

export type DisplayEdgeTypeConfig = {
  type: EdgeType;
  displayLabel: string;
  /** The full type, set only when a namespace prefix shortened `displayLabel`. */
  displayLabelIri?: string;
  attributes: DisplayConfigAttribute[];
};

export type DisplayConfigAttribute = {
  name: string;
  displayLabel: string;
  /** The full attribute name, set only when a namespace prefix shortened `displayLabel`. */
  displayLabelIri?: string;
  dataType: string;
  isSearchable: boolean;
};

/** Gets the matching vertex type config or a generated default value. */
export function useDisplayVertexTypeConfig(type: VertexType) {
  return useAtomValue(displayVertexTypeConfigSelector(type));
}

/** All vertex types sorted by display label */
export function useDisplayVertexTypeConfigs() {
  return useAtomValue(displayVertexTypeConfigsSelector);
}

/** Gets a callback that can retrieve the given type config or generate a default value. */
export function useDisplayVertexTypeConfigCallback() {
  return useAtomCallback(
    useCallback(
      (get, _set, type: VertexType) =>
        get(displayVertexTypeConfigSelector(type)),
      [],
    ),
  );
}

/** Gets the matching edge type config or a generated default value. */
export function useDisplayEdgeTypeConfig(type: EdgeType) {
  return useAtomValue(displayEdgeTypeConfigSelector(type));
}

/** All edge types sorted by display label */
export function useDisplayEdgeTypeConfigs() {
  return useAtomValue(displayEdgeTypeConfigsSelector);
}

/**
 * Returns a list of searchable attributes for the given vertex type.
 *
 * Only attributes marked as searchable (String data type) are included.
 * When the type is `SEARCH_TOKENS.ALL_VERTEX_TYPES`, returns a deduplicated
 * list of searchable attributes from all vertex types. Otherwise, returns only
 * the searchable attributes for the specified type.
 *
 * @param type - The vertex type to get attributes for, or
 *   `SEARCH_TOKENS.ALL_VERTEX_TYPES` to get attributes from all types.
 * @returns A list of searchable display config attributes sorted by display label.
 */
export function useSearchableAttributes(type: string) {
  const displayTypeConfigs = useDisplayVertexTypeConfigs();

  const includeAllTypes = type === SEARCH_TOKENS.ALL_VERTEX_TYPES;

  const alreadyAdded = new Set<string>();
  const results: DisplayConfigAttribute[] = [];

  for (const [, value] of displayTypeConfigs) {
    if (!includeAllTypes && value.type !== type) {
      continue;
    }
    for (const attr of value.attributes) {
      if (!attr.isSearchable || alreadyAdded.has(attr.name)) {
        continue;
      }
      alreadyAdded.add(attr.name);
      results.push(attr);
    }
  }

  // Sort by name
  return results.toSorted((a, b) =>
    a.displayLabel.localeCompare(b.displayLabel),
  );
}

/** A type's user display label, so a color edit does not rebuild the type's display config. */
const vertexDisplayLabelByTypeAtom = atomFamily((type: VertexType) =>
  atom(get => get(vertexStyleByTypeAtom(type)).displayLabel),
);

/** A type's user display label, so a color edit does not rebuild the type's display config. */
const edgeDisplayLabelByTypeAtom = atomFamily((type: EdgeType) =>
  atom(get => get(edgeStyleByTypeAtom(type)).displayLabel),
);

/** Gets the matching vertex type config or a generated default value. */
export const displayVertexTypeConfigSelector = atomFamily((type: VertexType) =>
  atom(get => {
    const textTransform = get(textTransformSelector);
    const displayLabel = get(vertexDisplayLabelByTypeAtom(type));
    const typeConfig = get(vertexTypeConfigSelector(type));
    return mapToDisplayVertexTypeConfig(
      typeConfig,
      displayLabel,
      textTransform,
    );
  }),
);

/** All vertex types sorted by display label */
export const displayVertexTypeConfigsSelector = atom(get => {
  const schema = get(activeSchemaAtom);
  return new Map(
    schema.vertices
      .map(vtConfig => get(displayVertexTypeConfigSelector(vtConfig.type)))
      .toSorted((a, b) => a.displayLabel.localeCompare(b.displayLabel))
      .map(vtConfig => [vtConfig.type, vtConfig]),
  );
});

/** Gets the matching edge type config or a generated default value. */
export const displayEdgeTypeConfigSelector = atomFamily((type: EdgeType) =>
  atom(get => {
    const textTransform = get(textTransformSelector);
    const displayLabel = get(edgeDisplayLabelByTypeAtom(type));
    const typeConfig = get(edgeTypeConfigSelector(type));
    return mapToDisplayEdgeTypeConfig(typeConfig, displayLabel, textTransform);
  }),
);

/** All edge types sorted by display label */
export const displayEdgeTypeConfigsSelector = atom(get => {
  const schema = get(activeSchemaAtom);
  return new Map(
    schema.edges
      .map(etConfig => get(displayEdgeTypeConfigSelector(etConfig.type)))
      .toSorted((a, b) => a.displayLabel.localeCompare(b.displayLabel))
      .map(etConfig => [etConfig.type, etConfig]),
  );
});

/** The label a type is shown by, and the full IRI when a namespace prefix shortened it. */
export type TypeDisplayLabel = Pick<
  DisplayVertexTypeConfig,
  "displayLabel" | "displayLabelIri"
>;

/**
 * The label a type is shown by: the user's display label, otherwise the
 * transformed type name. Only the transformed name can carry an IRI, since a
 * label the user typed is not shortening.
 */
export function typeDisplayLabel(
  type: VertexType | EdgeType,
  displayLabel: string | undefined,
  textTransform: TextTransformer,
): TypeDisplayLabel {
  if (displayLabel) {
    return { displayLabel, displayLabelIri: undefined };
  }
  const transformed = textTransform(type);
  return {
    displayLabel: transformed || LABELS.MISSING_TYPE,
    displayLabelIri: iriIfShortened(type, transformed),
  };
}

export function mapToDisplayVertexTypeConfig(
  typeConfig: VertexTypeConfig,
  displayLabel: string | undefined,
  textTransform: TextTransformer,
): DisplayVertexTypeConfig {
  return {
    type: typeConfig.type,
    ...typeDisplayLabel(typeConfig.type, displayLabel, textTransform),
    attributes: mapToDisplayConfigAttributes(typeConfig, textTransform),
  };
}

export function mapToDisplayEdgeTypeConfig(
  typeConfig: EdgeTypeConfig,
  displayLabel: string | undefined,
  textTransform: TextTransformer,
): DisplayEdgeTypeConfig {
  return {
    type: typeConfig.type,
    ...typeDisplayLabel(typeConfig.type, displayLabel, textTransform),
    attributes: mapToDisplayConfigAttributes(typeConfig, textTransform),
  };
}

function mapToDisplayConfigAttributes(
  typeConfig: VertexTypeConfig | EdgeTypeConfig,
  textTransform: TextTransformer,
): DisplayConfigAttribute[] {
  return typeConfig.attributes
    .map(attr => {
      const displayLabel = textTransform(attr.name);
      return {
        name: attr.name,
        displayLabel,
        displayLabelIri: iriIfShortened(attr.name, displayLabel),
        dataType: attr.dataType ?? LABELS.MISSING_TYPE,
        isSearchable: isAttributeSearchable(attr),
      };
    })
    .toSorted(sortAttributeByName);
}

function isAttributeSearchable(attribute: AttributeConfig) {
  return attribute.dataType === "String";
}
