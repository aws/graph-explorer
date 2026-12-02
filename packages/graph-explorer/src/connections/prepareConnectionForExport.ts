import type { SchemaStorageModel } from "@/core/StateProvider/schema";

import {
  applyEdgeTypeDefaults,
  applyVertexTypeDefaults,
} from "@/core/StateProvider/typeConfigs";

import type { SavedConnection } from "./types";

import { normalizeConnection } from "./normalizeConnection";

/** A saved connection with the schema its Exported Connection File records. */
export type ConnectionWithSchema = SavedConnection & {
  schema: SchemaStorageModel;
};

/** Shapes the saved connection and its schema the way the Exported Connection File records them: the connection with the app's defaults, each schema type over its defaults, vertex types sorted by type, and prefixes only for SPARQL. */
export function prepareConnectionForExport(
  savedConnection: SavedConnection,
  schema: SchemaStorageModel | undefined,
): ConnectionWithSchema {
  return {
    id: savedConnection.id,
    displayLabel: savedConnection.displayLabel,
    connection: normalizeConnection(
      savedConnection.connection || { graphDbUrl: "" },
    ),
    schema: {
      vertices: (schema?.vertices ?? [])
        .map(applyVertexTypeDefaults)
        .toSorted((a, b) => a.type.localeCompare(b.type)),
      edges: (schema?.edges ?? []).map(applyEdgeTypeDefaults),
      lastUpdate: schema?.lastUpdate,
      prefixes:
        savedConnection.connection?.queryEngine === "sparql"
          ? schema?.prefixes
          : undefined,
      edgeConnections: schema?.edgeConnections,
    },
  };
}
