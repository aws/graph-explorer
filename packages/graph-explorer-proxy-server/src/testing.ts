import type { Request } from "express";

import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { z } from "zod";

import type { EnvironmentValues } from "./env.ts";

import { createLogger } from "./logging.ts";

/**
 * Builds a complete {@link EnvironmentValues} for tests, so a new schema field
 * only has to be defaulted here rather than at every call site.
 */
export function createTestEnvironment(
  overrides: Partial<EnvironmentValues> = {},
): EnvironmentValues {
  return {
    HOST: "localhost",
    PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1",
    NEPTUNE_NOTEBOOK: false,
    PROXY_SERVER_HTTPS_CONNECTION: false,
    LOG_LEVEL: "silent",
    LOG_STYLE: "default",
    ...overrides,
  };
}

/** The error `run` throws. */
export function catchError(run: () => unknown) {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error("Expected an error to be thrown");
}

/**
 * Builds an Express {@link Request} carrying the fields the logging and error
 * handling middleware read. Each request gets its own silent logger, so a test
 * can spy on `request.app.locals.logger` without leaking onto other tests.
 */
export function createMockRequest(overrides: Partial<Request> = {}) {
  return {
    method: "GET",
    path: "/test",
    headers: {},
    app: {
      locals: {
        logger: createLogger(createTestEnvironment()),
      },
    },
    ...overrides,
  } as unknown as Request;
}

const entrypointPath = path.resolve(
  import.meta.dirname,
  "../../../docker-entrypoint.sh",
);

/**
 * The entrypoint's server start. The assignments before `node` stay in the
 * stub, so tests see the environment the entrypoint gives the server.
 */
const serverStartLine =
  /^cd \/graph-explorer\/packages\/graph-explorer-proxy-server && (.*)node src\/node-server\.ts$/m;

/** Where the entrypoint keeps the certificates it generates. */
const certDirAssignment =
  "CERT_DIR=/graph-explorer/packages/graph-explorer-proxy-server/cert-info";

/** How the entrypoint runs the certificate step. */
const certificateStepCommand =
  "node /graph-explorer/packages/graph-explorer-proxy-server/src/setup-certificates.ts";

const serverEnvironmentFile = "server-environment.json";
const serverParentPidFile = "server-parent-pid";

/**
 * Lays out a temp directory that runs docker-entrypoint.sh as the image does,
 * with the server start replaced by an `echo SERVER_STARTED` and a node
 * process that records its environment for {@link readServerEnvironment}, and
 * the certificate folder moved to `./cert-info`. The steps it calls are stubs:
 * process-environment.sh does nothing, and the certificate step,
 * `./setup-certificates`, records the call in `ssl-called` and exits nonzero
 * without HOST, as the real step does when no certificates exist yet.
 */
export function createEntrypointWorkDir() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-entrypoint-test-"));
  const configDir = path.join(workDir, "packages", "graph-explorer");
  fs.mkdirSync(configDir, { recursive: true });

  const script = fs.readFileSync(entrypointPath, "utf-8");
  if (!serverStartLine.test(script)) {
    throw new Error(
      "docker-entrypoint.sh no longer contains the expected server start line. Update the test stub.",
    );
  }
  if (!script.includes(certDirAssignment)) {
    throw new Error(
      "docker-entrypoint.sh no longer assigns CERT_DIR as expected. Update the test stub.",
    );
  }
  if (!script.includes(certificateStepCommand)) {
    throw new Error(
      "docker-entrypoint.sh no longer runs the certificate step as expected. Update the test stub.",
    );
  }
  const recordEnvironment = `const fs = require("fs"); fs.writeFileSync("${serverEnvironmentFile}", JSON.stringify(process.env)); fs.writeFileSync("${serverParentPidFile}", String(process.ppid))`;
  const scriptPath = path.join(workDir, "docker-entrypoint.sh");
  fs.writeFileSync(
    scriptPath,
    script
      .replace(certDirAssignment, "CERT_DIR=./cert-info")
      .replace(certificateStepCommand, "./setup-certificates")
      .replace(
        serverStartLine,
        (_line, assignments: string) =>
          `echo "SERVER_STARTED" && ${assignments}"${process.execPath}" -e '${recordEnvironment}'`,
      ),
    { mode: 0o755 },
  );

  fs.writeFileSync(
    path.join(workDir, "process-environment.sh"),
    "#!/bin/sh\nexit 0\n",
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(workDir, "setup-certificates"),
    [
      "#!/bin/sh",
      "touch ./ssl-called",
      'echo "$HOST" > ./host-value',
      '[ -n "$HOST" ] || { echo "specify --env HOST" >&2; exit 1; }',
      "",
    ].join("\n"),
    { mode: 0o755 },
  );

  return { workDir, configDir, scriptPath };
}

/** Runs the entrypoint from {@link createEntrypointWorkDir} with only `env` and PATH set. */
export function runEntrypoint(
  workDir: string,
  scriptPath: string,
  env: Record<string, string> = {},
): { exitCode: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync("sh", [scriptPath], {
      cwd: workDir,
      env: { PATH: process.env.PATH, ...env },
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
    });
    return { exitCode: 0, stdout, stderr: "" };
  } catch (error: unknown) {
    const e = error as { status: number; stdout: string; stderr: string };
    return {
      exitCode: e.status,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? "",
    };
  }
}

/** The process id of the server's parent, which is the entrypoint's caller when the shell execs the server. */
export function readServerParentPid(workDir: string): number {
  return Number(
    fs.readFileSync(path.join(workDir, serverParentPidFile), "utf-8"),
  );
}

/** The environment the entrypoint started the server with. */
export function readServerEnvironment(workDir: string): Record<string, string> {
  return z
    .record(z.string(), z.string())
    .parse(
      JSON.parse(
        fs.readFileSync(path.join(workDir, serverEnvironmentFile), "utf-8"),
      ),
    );
}

/**
 * The exact bytes earlier versions appended to `.env` at each start, for tests that need an `.env` an upgrading operator has.
 */
export function legacyStartupBlock({
  neptuneNotebook,
  port,
  logStyle,
  https,
  graphExpHttps,
}: {
  neptuneNotebook: string;
  port?: "PROXY_SERVER_PORT" | "PROXY_SERVER_HTTP_PORT";
  logStyle?: true;
  https: string;
  graphExpHttps: string;
}) {
  return [
    `\nNEPTUNE_NOTEBOOK=${neptuneNotebook}\n`,
    port ? `\n${port}=9250\n` : "",
    logStyle ? "\nLOG_STYLE=cloudwatch\n" : "",
    `\nPROXY_SERVER_HTTPS_CONNECTION=${https}\n`,
    `\nGRAPH_EXP_HTTPS_CONNECTION=${graphExpHttps}\n`,
  ].join("");
}

/** `text` without its blank lines, as an operator who tidied `.env` leaves it. */
export function withoutBlankLines(text: string) {
  return text
    .split("\n")
    .filter(line => line.trim() !== "")
    .map(line => `${line}\n`)
    .join("");
}
