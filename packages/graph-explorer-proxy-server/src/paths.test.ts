import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, test, vi } from "vite-plus/test";

import {
  clientRoot,
  configJsonPath,
  isDirectory,
  isFile,
  isFileSystemError,
  isMissingFileError,
  isPermissionError,
  isUnwritableError,
  proxyServerRoot,
  repoRoot,
  unreadableFileMessage,
} from "./paths.ts";

function isGitIgnored(filePath: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "--no-index", "--quiet", filePath], {
      cwd: proxyServerRoot,
      stdio: "ignore",
    });
    return true;
  } catch (error) {
    if (error instanceof Error && "status" in error && error.status === 1) {
      return false;
    }
    throw error;
  }
}

test("clientRoot is points to graph-explorer", () => {
  expect(clientRoot).toMatch("/packages/graph-explorer");
});

test("proxyServerRoot points to graph-explorer-proxy-server", () => {
  expect(proxyServerRoot).toMatch("/packages/graph-explorer-proxy-server");
});

test("configJsonPath is config.json at the repository root, where the image keeps it", () => {
  expect(configJsonPath).toBe(path.join(repoRoot, "config.json"));
});

describe("isDirectory", () => {
  test("returns true for a directory", () => {
    expect(isDirectory(proxyServerRoot)).toBe(true);
  });

  test("returns false for a file", () => {
    expect(isDirectory(path.join(proxyServerRoot, "package.json"))).toBe(false);
  });

  test("returns false for a non-existent path", () => {
    expect(isDirectory("/does/not/exist")).toBe(false);
  });

  test("rethrows unexpected errors", () => {
    vi.spyOn(fs, "statSync").mockImplementation(() => {
      throw new Error("unexpected");
    });
    expect(() => isDirectory("/any/path")).toThrow("unexpected");
    vi.restoreAllMocks();
  });
});

describe("isFile", () => {
  test("returns true for a file", () => {
    expect(isFile(path.join(proxyServerRoot, "package.json"))).toBe(true);
  });

  test("returns false for a directory", () => {
    expect(isFile(proxyServerRoot)).toBe(false);
  });

  test("returns false for a non-existent path", () => {
    expect(isFile("/does/not/exist")).toBe(false);
  });

  test("returns false for a path it can't stat", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-is-file-"));
    const loop = path.join(dir, "loop");
    fs.symlinkSync(loop, loop);
    try {
      expect(isFile(loop)).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("rethrows unexpected errors", () => {
    vi.spyOn(fs, "statSync").mockImplementation(() => {
      throw new Error("unexpected");
    });
    expect(() => isFile("/any/path")).toThrow("unexpected");
    vi.restoreAllMocks();
  });
});

describe("isMissingFileError", () => {
  test("is true for the error reading a path that doesn't exist", () => {
    let error: unknown;
    try {
      fs.readFileSync("/does/not/exist");
    } catch (caught) {
      error = caught;
    }

    expect(isMissingFileError(error)).toBe(true);
  });

  test("is false for any other error", () => {
    let error: unknown;
    try {
      fs.readFileSync(proxyServerRoot);
    } catch (caught) {
      error = caught;
    }

    expect(isMissingFileError(error)).toBe(false);
    expect(isMissingFileError(new Error("ENOENT"))).toBe(false);
    expect(isMissingFileError("ENOENT")).toBe(false);
  });
});

describe("isUnwritableError", () => {
  test.for(["EROFS", "EACCES", "EPERM"])(
    "is true for a write refused with %s",
    code => {
      expect(isUnwritableError(Object.assign(new Error(code), { code }))).toBe(
        true,
      );
    },
  );

  test("is false for any other error", () => {
    expect(
      isUnwritableError(Object.assign(new Error("ENOENT"), { code: "ENOENT" })),
    ).toBe(false);
    expect(isUnwritableError(new Error("EACCES"))).toBe(false);
    expect(isUnwritableError("EACCES")).toBe(false);
  });
});

describe("isPermissionError", () => {
  test.for(["EACCES", "EPERM"])(
    "is true for an access refused with %s",
    code => {
      expect(isPermissionError(Object.assign(new Error(code), { code }))).toBe(
        true,
      );
    },
  );

  test("is false for any other error", () => {
    expect(
      isPermissionError(Object.assign(new Error("EROFS"), { code: "EROFS" })),
    ).toBe(false);
    expect(isPermissionError(new Error("EACCES"))).toBe(false);
    expect(isPermissionError("EACCES")).toBe(false);
  });
});

describe("isFileSystemError", () => {
  test("is true for an error with a string code", () => {
    expect(
      isFileSystemError(Object.assign(new Error("EACCES"), { code: "EACCES" })),
    ).toBe(true);
  });

  test("is false for an error without a code, and for a string", () => {
    expect(isFileSystemError(new Error("EACCES"))).toBe(false);
    expect(isFileSystemError("EACCES")).toBe(false);
  });
});

test("unreadableFileMessage names the file and the code", () => {
  expect(unreadableFileMessage("/x/config.json", "EACCES")).toBe(
    "Graph Explorer can't start, because it can't read /x/config.json (EACCES). Fix the file or remove it.",
  );
});

describe("cert-info in git", () => {
  test.each([
    "rootCA.key",
    "rootCA.crt",
    "rootCA.srl",
    "server.key",
    "server.csr",
    "server.crt",
    ".generating-abc123/server.key",
    "server.pem",
    "server.key.bak",
  ])("git ignores the certificate file %s", file => {
    expect(isGitIgnored(path.join(proxyServerRoot, "cert-info", file))).toBe(
      true,
    );
  });

  test.each(["cert.conf", "csr.conf"])("git tracks the template %s", file => {
    expect(isGitIgnored(path.join(proxyServerRoot, "cert-info", file))).toBe(
      false,
    );
  });
});
