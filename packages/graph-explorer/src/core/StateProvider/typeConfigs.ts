import { atom, useAtomValue } from "jotai";
import { atomFamily } from "jotai-family";

import type { EdgeType, VertexType } from "../entities";
import type {
  AttributeConfig,
  EdgeTypeConfig,
  VertexTypeConfig,
} from "./typeConfigTypes";

import { appDefaultEdgeStyle, appDefaultVertexStyle } from "./graphStyles";
import { activeSchemaAtom } from "./schema";

/** The schema's vertex type over the app defaults, without the display labels old versions cached. */
function applyVertexTypeDefaults(
  schemaVertex: VertexTypeConfig,
): VertexTypeConfig {
  const patchedSchema = patchToRemoveDisplayLabel(schemaVertex);

  return {
    // Defaults
    ...getDefaultVertexTypeConfig(schemaVertex.type),
    // Automatic schema override
    ...patchedSchema,
  };
}

/** The schema's edge type over the app defaults, without the display labels old versions cached. */
function applyEdgeTypeDefaults(schemaEdge: EdgeTypeConfig): EdgeTypeConfig {
  const patchedSchema = patchToRemoveDisplayLabel(schemaEdge);

  return {
    // Defaults
    ...getDefaultEdgeTypeConfig(schemaEdge.type),
    // Automatic schema override
    ...patchedSchema,
  };
}

const schemaVertexTypesByTypeAtom = atom(
  get => new Map(get(activeSchemaAtom).vertices.map(vt => [vt.type, vt])),
);

const schemaEdgeTypesByTypeAtom = atom(
  get => new Map(get(activeSchemaAtom).edges.map(et => [et.type, et])),
);

export const vertexTypeConfigSelector = atomFamily((vertexType: VertexType) =>
  atom(get => {
    const schemaVertex = get(schemaVertexTypesByTypeAtom).get(vertexType);
    return schemaVertex
      ? applyVertexTypeDefaults(schemaVertex)
      : getDefaultVertexTypeConfig(vertexType);
  }),
);

/** Gets the matching vertex type config or a generated default value. */
export function useVertexTypeConfig(vertexType: VertexType) {
  return useAtomValue(vertexTypeConfigSelector(vertexType));
}

export const edgeTypeConfigSelector = atomFamily((edgeType: EdgeType) =>
  atom(get => {
    const schemaEdge = get(schemaEdgeTypesByTypeAtom).get(edgeType);
    return schemaEdge
      ? applyEdgeTypeDefaults(schemaEdge)
      : getDefaultEdgeTypeConfig(edgeType);
  }),
);

export const defaultVertexTypeConfig = {
  attributes: [],
  ...appDefaultVertexStyle,
} satisfies Omit<VertexTypeConfig, "type">;

export function getDefaultVertexTypeConfig(
  vertexType: VertexType,
): VertexTypeConfig {
  return {
    ...defaultVertexTypeConfig,
    type: vertexType,
  };
}

export const defaultEdgeTypeConfig = {
  attributes: [],
  ...appDefaultEdgeStyle,
} satisfies Omit<EdgeTypeConfig, "type">;

export function getDefaultEdgeTypeConfig(edgeType: EdgeType): EdgeTypeConfig {
  return {
    ...defaultEdgeTypeConfig,
    type: edgeType,
  };
}

/**
 * Removes the displayLabel property from a vertex or edge config and any
 * attributes.
 *
 * This is to ensure cached schema values that have been persisted do not impact
 * displayLabel behavior going forward.
 * @param config The config without any displayLabel values
 */
export function patchToRemoveDisplayLabel<
  TypeConfig extends VertexTypeConfig | EdgeTypeConfig,
>(config: TypeConfig): TypeConfig {
  const { displayLabel: _, ...rest } = config;

  return {
    ...rest,
    // Remove any displayLabel values that were cached in old versions of Graph Explorer
    attributes: config.attributes.map(attr => {
      const { displayLabel: _, ...attrRest } = attr as AttributeConfig & {
        displayLabel?: string;
      };
      return attrRest;
    }),
  } as TypeConfig;
}
