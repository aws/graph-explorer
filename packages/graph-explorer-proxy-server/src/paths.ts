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
/** Where the server reads its certificate files, and where it generates them. */
export const certificateDir = path.join(proxyServerRoot, "cert-info");

/** The `config.json` at the repository root, `/graph-explorer/config.json` in the image, which startup reads unless CONFIGURATION_FOLDER_PATH names a folder that has a `config.json`. */
export const configJsonPath = path.join(repoRoot, "config.json");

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

/** Says that the startup file at `filePath` is there but reading it failed with `code`, and what to do. */
export function unreadableFileMessage(filePath: string, code: string) {
  return `Graph Explorer can't start, because it can't read ${filePath} (${code}). Fix the file or remove it.`;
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

/**
 * Returns true if the given path is a regular file. A directory is not, which
 * is what Docker leaves at a bind mount's missing source. Returns false for a
 * path the file system can't stat, and rethrows any other error.
 */
export function isFile(path: string) {
  try {
    return fs.statSync(path).isFile();
  } catch (error) {
    if (isFileSystemError(error)) {
      return false;
    }
    throw error;
  }
}
