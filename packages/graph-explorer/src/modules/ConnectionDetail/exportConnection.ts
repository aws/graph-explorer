import { toast } from "sonner";

import type { SchemaStorageModel } from "@/core";

import {
  normalizeUrl,
  prepareConnectionForExport,
  type SavedConnection,
  saveConnectionToFile,
} from "@/connections";
import { logger } from "@/utils";
import { createDisplayError } from "@/utils/createDisplayError";

/**
 * Exports a connection to a file, surfacing a toast when the connection has no
 * usable URL or the file cannot be written, such as when a misconfigured
 * reverse proxy hides the proxy server URL the file records. A URL-less connection
 * produces a file that fails its own import validation, so the export is
 * refused with feedback rather than silently writing a broken file. Returns
 * whether the file was written, so callers that chain a destructive action
 * (e.g. save-a-copy-then-delete) can skip it when the copy was refused.
 */
export function exportConnectionWithFeedback(
  savedConnection: SavedConnection,
  schema: SchemaStorageModel | undefined,
): boolean {
  if (!normalizeUrl(savedConnection.connection?.graphDbUrl)) {
    toast.error("Cannot Export Connection", {
      description: "This connection has no URL to export",
    });
    return false;
  }

  try {
    saveConnectionToFile(prepareConnectionForExport(savedConnection, schema));
  } catch (error) {
    logger.error("Export connection failed", error);
    toast.error("Cannot Export Connection", {
      description: createDisplayError(error).message,
    });
    return false;
  }
  return true;
}
