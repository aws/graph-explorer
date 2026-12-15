import * as fileSaver from "file-saver";
import { vi } from "vite-plus/test";

import { type ConnectionWithSchema, saveConnectionToFile } from "@/connections";

/**
 * Exports the connection and returns the text of the file it saved. The calling
 * test must mock `file-saver`.
 */
export async function exportConnectionFileText(
  connectionWithSchema: ConnectionWithSchema,
): Promise<string> {
  saveConnectionToFile(connectionWithSchema);
  const [file] = vi.mocked(fileSaver.saveAs).mock.calls[0];
  if (!(file instanceof Blob)) {
    throw new Error("saveAs was not called with a Blob");
  }
  return file.text();
}
