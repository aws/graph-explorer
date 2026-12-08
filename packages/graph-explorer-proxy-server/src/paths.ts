import fs from "fs";
import path from "path";

// Construct relative paths
export const repoRoot = path.join(import.meta.dirname, "../../../");
export const configJsonPath = path.join(repoRoot, "config.json");
export const clientRoot = path.join(repoRoot, "packages", "graph-explorer");
export const proxyServerRoot = path.join(
  repoRoot,
  "packages",
  "graph-explorer-proxy-server",
);

/** Returns true if the error says the file or directory it read doesn't exist. */
export function isMissingFileError(error: unknown) {
  return isFileSystemError(error) && error.code === "ENOENT";
}

const unwritableCodes = new Set(["EROFS", "EACCES", "EPERM"]);

/** Returns true if the error says the file system refused a write. */
export function isUnwritableError(error: unknown) {
  return isFileSystemError(error) && unwritableCodes.has(error.code);
}

/** Returns true if the error is one Node's file system calls throw, which carries a code such as `EACCES`. */
export function isFileSystemError(
  error: unknown,
): error is Error & { code: string } {
  return (
    error instanceof Error && "code" in error && typeof error.code === "string"
  );
}

/** Says that the startup file at `filePath` is there but reading it failed with `code`, and what to do. */
export function unreadableFileMessage(filePath: string, code: string) {
  return `Graph Explorer can't read ${filePath} (${code}). Fix the file or remove it.`;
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

export const certificateDir = path.join(proxyServerRoot, "cert-info");
