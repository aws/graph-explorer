import { atom, useAtomValue } from "jotai";

import type { ConfigurationContextProps } from "./typeConfigTypes";

import { mergedConfigurationSelector } from "./typeConfigs";

const assembledConfigSelector = atom(get => {
  const configuration = get(mergedConfigurationSelector);
  if (!configuration) {
    return;
  }

  const vertexTypesMap = new Set(
    configuration.schema.vertices.map(v => v.type),
  );

  const edgeTypesMap = new Set(configuration.schema.edges.map(e => e.type));

  const result: ConfigurationContextProps = {
    ...configuration,
    totalVertices: configuration.schema.totalVertices ?? 0,
    vertexTypes: Array.from(vertexTypesMap.keys()),
    totalEdges: configuration.schema.totalEdges ?? 0,
    edgeTypes: Array.from(edgeTypesMap.keys()),
  };
  return result;
});

/** Gets the fully merged and augmented configuration & schema */
export default function useConfiguration() {
  return useAtomValue(assembledConfigSelector);
}
