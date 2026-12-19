import type { EdgeType, VertexType } from "@/core/entities";
import type { SchemaStorageModel } from "@/core/StateProvider/schema";
import type { AttributeConfig } from "@/core/StateProvider/typeConfigTypes";

import type { SavedConnection } from "./types";

import { normalizeConnection } from "./normalizeConnection";

/** A saved connection with the schema its Exported Connection File records. */
export type ConnectionWithSchema = SavedConnection & {
  schema: SchemaStorageModel;
};

/** Shapes the saved connection and its schema the way the Exported Connection File records them: the connection with the app's defaults, each schema type with only its schema fields, vertex types sorted by type, and prefixes only for SPARQL. */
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
        .map(toExportedSchemaType)
        .toSorted((a, b) => a.type.localeCompare(b.type)),
      edges: (schema?.edges ?? []).map(toExportedSchemaType),
      lastUpdate: schema?.lastUpdate,
      prefixes:
        savedConnection.connection?.queryEngine === "sparql"
          ? schema?.prefixes
          : undefined,
      edgeConnections: schema?.edgeConnections,
    },
  };
}

/** The vertex or edge type with only its schema fields, dropping the style and display fields older versions stored on it. */
function toExportedSchemaType<T extends VertexType | EdgeType>({
  type,
  attributes,
  total,
}: {
  type: T;
  attributes: AttributeConfig[];
  total?: number;
}): { type: T; attributes: AttributeConfig[]; total?: number } {
  return {
    type,
    attributes: attributes.map(toExportedAttribute),
    ...(total != null && { total }),
  };
}

function toExportedAttribute({
  name,
  dataType,
}: AttributeConfig): AttributeConfig {
  return { name, ...(dataType != null && { dataType }) };
}
