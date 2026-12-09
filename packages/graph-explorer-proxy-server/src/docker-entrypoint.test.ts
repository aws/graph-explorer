import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  createEntrypointWorkDir,
  readServerEnvironment,
  readServerParentPid,
  runEntrypoint,
} from "./testing.ts";

function writeEnv(configDir: string, content: string) {
  fs.writeFileSync(path.join(configDir, ".env"), content);
}

describe("docker-entrypoint.sh", () => {
  let workDir: string;
  let configDir: string;
  let scriptPath: string;

  beforeEach(() => {
    ({ workDir, configDir, scriptPath } = createEntrypointWorkDir());
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  // Docker sends SIGTERM to PID 1 only. Unless the shell replaces itself with
  // the server, the server never sees it and is killed at the stop timeout.
  it("replaces the shell with the server so it receives stop signals", () => {
    writeEnv(configDir, "PROXY_SERVER_HTTPS_CONNECTION=false\n");

    const { exitCode } = runEntrypoint(workDir, scriptPath);

    expect(exitCode).toBe(0);
    expect(readServerParentPid(workDir)).toBe(process.pid);
  });

  it("fails when .env file is missing", () => {
    // Don't write any .env file

    const { exitCode, stderr } = runEntrypoint(workDir, scriptPath);
    expect(exitCode).not.toBe(0);
    expect(stderr).toContain(".env");
  });

  it("set -e propagates process-environment.sh failure", () => {
    fs.writeFileSync(
      path.join(workDir, "process-environment.sh"),
      "#!/bin/sh\nexit 1\n",
      { mode: 0o755 },
    );

    const { exitCode } = runEntrypoint(workDir, scriptPath);
    expect(exitCode).not.toBe(0);
  });

  // process-environment.sh appends on every start, so a restarted container's
  // .env repeats each key. dotenv reads the last value, and so does the
  // entrypoint's NEPTUNE_NOTEBOOK read.
  describe("with keys repeated by a restart", () => {
    it("reads the last NEPTUNE_NOTEBOOK and passes it to the server", () => {
      writeEnv(
        configDir,
        [
          "NEPTUNE_NOTEBOOK=false",
          "PROXY_SERVER_HTTPS_CONNECTION=true",
          "NEPTUNE_NOTEBOOK=true",
          "PROXY_SERVER_HTTPS_CONNECTION=true",
          "",
        ].join("\n"),
      );

      const { exitCode } = runEntrypoint(workDir, scriptPath);

      expect(exitCode).toBe(0);
      expect(readServerEnvironment(workDir).NEPTUNE_NOTEBOOK).toBe("true");
    });
  });

  it("uses custom CONFIGURATION_FOLDER_PATH", () => {
    const customDir = path.join(workDir, "custom-config");
    fs.mkdirSync(customDir, { recursive: true });
    fs.writeFileSync(
      path.join(customDir, ".env"),
      "PROXY_SERVER_HTTPS_CONNECTION=false\n",
    );

    const { exitCode, stdout } = runEntrypoint(workDir, scriptPath, {
      CONFIGURATION_FOLDER_PATH: customDir,
    });

    expect(exitCode).toBe(0);
    expect(stdout).toContain("SERVER_STARTED");
  });

  // The server sets up its certificate from the HTTPS value it serves with, so
  // the entrypoint never reads it.
  it("starts the server without a certificate step when .env turns HTTPS on", () => {
    writeEnv(configDir, "PROXY_SERVER_HTTPS_CONNECTION=true\n");

    const { exitCode, stdout } = runEntrypoint(workDir, scriptPath);

    expect(exitCode).toBe(0);
    expect(stdout).toContain("SERVER_STARTED");
  });

  it("passes an empty NEPTUNE_NOTEBOOK when .env holds only a similarly-named variable", () => {
    writeEnv(configDir, "GRAPH_EXP_NEPTUNE_NOTEBOOK=true\n");

    runEntrypoint(workDir, scriptPath);

    expect(readServerEnvironment(workDir).NEPTUNE_NOTEBOOK).toBe("");
  });
});
