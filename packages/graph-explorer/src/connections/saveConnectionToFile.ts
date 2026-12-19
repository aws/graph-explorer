import type { ConnectionConfig } from "@shared/types";

import { saveAs } from "file-saver";

import { apiUrl } from "@/connector/utils/apiUrl";
import { toJsonFileData } from "@/utils/fileData";

import type { ExportedConnectionFile } from "./parseConnectionFile";
import type { ConnectionWithSchema } from "./prepareConnectionForExport";

import { isDirectConnection, normalizeUrl } from "./normalizeConnection";

export default function saveConnectionToFile(
  connectionWithSchema: ConnectionWithSchema,
) {
  const { graphDbUrl, ...connection } = connectionWithSchema.connection ?? {};
  const normalizedGraphDbUrl = normalizeUrl(graphDbUrl);
  const exportableConnection: ExportedConnectionFile = {
    id: connectionWithSchema.id,
    displayLabel: connectionWithSchema.displayLabel || connectionWithSchema.id,
    connection: {
      ...connection,
      queryEngine: connectionWithSchema.connection?.queryEngine || "gremlin",
      // A connection with no URL must omit the key entirely; a present "" fails the z.url() check on import.
      ...(normalizedGraphDbUrl && { graphDbUrl: normalizedGraphDbUrl }),
      ...legacyConnectionFields(
        connectionWithSchema.connection,
        normalizedGraphDbUrl,
      ),
    },
    schema: {
      vertices: connectionWithSchema.schema.vertices,
      edges: connectionWithSchema.schema.edges,
      prefixes: connectionWithSchema.schema.prefixes,
      lastUpdate: connectionWithSchema.schema.lastUpdate,
      edgeConnections: connectionWithSchema.schema.edgeConnections,
    },
  };

  const fileToSave = toJsonFileData(exportableConnection);
  saveAs(fileToSave, `${exportableConnection.displayLabel}.connection.json`);
}

/**
 * The fields versions before the unified-proxy model need to import the file:
 * `url` and an explicit `proxyConnection`. See ADR
 * `unify-docker-image-remove-sagemaker-variant`.
 */
function legacyConnectionFields(
  connection: ConnectionConfig | undefined,
  normalizedGraphDbUrl: string,
) {
  const isDirect = isDirectConnection(connection);
  return {
    proxyConnection: !isDirect,
    // Omitted with `graphDbUrl`, so a URL-less file still fails import.
    ...(normalizedGraphDbUrl && {
      url: isDirect ? normalizedGraphDbUrl : normalizeUrl(apiUrl("").href),
    }),
  };
}
