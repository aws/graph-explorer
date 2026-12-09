import fs from "fs";
import path from "path";

// Construct relative paths
export const repoRoot = path.join(import.meta.dirname, "../../../");
export const clientRoot = path.join(repoRoot, "packages", "graph-explorer");
export const proxyServerRoot = path.join(
  repoRoot,
  "packages",
  "graph-explorer-proxy-server",
);

/** Returns true if the error says the file or directory it read doesn't exist. */
export function isMissingFileError(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

const unwritableCodes = new Set(["EROFS", "EACCES", "EPERM"]);

/** Returns true if the error says the file system refused a write. */
export function isUnwritableError(error: unknown) {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    unwritableCodes.has(error.code)
  );
}

const permissionCodes = new Set(["EACCES", "EPERM"]);

/** Returns true if the error says the file system refused access for lack of permission. */
export function isPermissionError(error: unknown) {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    permissionCodes.has(error.code)
  );
}

/** Returns true if the given path exists and is a directory, false if it does not exist, or rethrows on unexpected errors. */
export function isDirectory(path: string) {
  try {
    return fs.statSync(path).isDirectory();
  } catch (error) {
    if (isMissingFileError(error)) {
      return false;
    }
    throw error;
  }
}
