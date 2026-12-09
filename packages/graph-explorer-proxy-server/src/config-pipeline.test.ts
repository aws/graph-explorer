import dotenv from "dotenv";
import fs from "fs";
import os from "os";
import path from "path";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  it,
  vi,
} from "vite-plus/test";

import { createApp } from "./app.ts";
import { CertificateError, generateCertificates } from "./certificates.ts";
import {
  type DefaultConnection,
  defaultConnectionWarnings,
  loadDefaultConnection,
} from "./default-connection.ts";
import { parseEnvironmentValues } from "./env.ts";
import { createLogger } from "./logging.ts";
import { proxyServerRoot } from "./paths.ts";
import { resolveServerConfig } from "./server-config.ts";
import { setUpCertificates } from "./startup-certificates.ts";
import { StartupError } from "./startup-error.ts";
import { readStartupSources } from "./startup-settings.ts";
import {
  createEntrypointWorkDir,
  createTestEnvironment,
  readServerEnvironment,
  runEntrypoint,
} from "./testing.ts";
import {
  certificateFiles,
  seedTemplates,
} from "./testing/certificate-files.ts";
import {
  type DefaultConnectionResponse,
  type Deployment,
  definedFields,
  deployments,
  type LeftBehind,
  type ServerStart,
  type StartupOutcome,
} from "./testing/deployment-scenarios.ts";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const certTemplates = ["csr.conf", "cert.conf"];

/**
 * An openssl that records its arguments in `openssl-calls` and copies each
 * output file from `sourceDir`, which holds a certificate real openssl
 * generated for localhost, so a run shows whether certificates were generated,
 * and a later start can reuse them, without paying for real keys.
 */
function fakeOpenssl(sourceDir: string) {
  return [
    "#!/bin/sh",
    'echo "$*" >> "$(dirname "$0")/../openssl-calls"',
    "while [ $# -gt 0 ]; do",
    '  case "$1" in',
    `    -out|-keyout|-CAserial) cp "${sourceDir}/$(basename "$2")" "$2"; shift ;;`,
    "  esac",
    "  shift",
    "done",
    "",
  ].join("\n");
}

/** Every file in `folder` by name, with its contents. */
function readFolder(folder: string) {
  return Object.fromEntries(
    fs
      .readdirSync(folder)
      .map(file => [file, fs.readFileSync(path.join(folder, file), "utf-8")]),
  );
}

/** The variables in the dotenv file at `filePath`, or none when it doesn't exist. */
function parseEnvFileAt(filePath: string) {
  return fs.existsSync(filePath)
    ? dotenv.parse(fs.readFileSync(filePath, "utf-8"))
    : {};
}

async function requestDefaultConnection(
  configDir: string,
  defaultConnection: DefaultConnection,
): Promise<DefaultConnectionResponse> {
  const app = createApp({
    configPath: configDir,
    defaultConnection,
    staticFilesVirtualPath: "/explorer",
    staticFilesPath: ".",
    version: "test",
  });
  app.locals.logger = createLogger(createTestEnvironment());
  const response = await request(app)
    .get("/defaultConnection")
    .buffer(true)
    // Read the text, so a body that isn't JSON can be recorded.
    .parse((res, callback) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (text += chunk));
      res.on("end", () => callback(null, text));
    });
  if (response.status === 404) {
    return { status: 404 };
  }
  const text = response.body as string;
  try {
    return { status: 200, body: JSON.parse(text) };
  } catch {
    return { status: 200, invalidJson: text };
  }
}

/**
 * Parses `serverEnv`, sets up the certificate for `certificateHost`, and
 * resolves the server config, as the server does at startup, with the
 * certificate files in `certDir`.
 */
function serverOutcome(
  serverEnv: Record<string, string | undefined>,
  certDir: string,
  certificateHost: string | undefined,
):
  | { failed: string }
  | Pick<ServerStart, "environment" | "listener" | "warnings" | "httpsNotice"> {
  const errorSpy = vi
    .spyOn(console, "error")
    .mockImplementation(() => undefined);
  const exitSignal = new Error("process.exit");
  const exitSpy = vi.spyOn(process, "exit").mockImplementation(() => {
    throw exitSignal;
  });

  try {
    const environment = parseEnvironmentValues(serverEnv);
    const certificateLog: string[] = [];
    setUpCertificates({
      env: environment,
      host: certificateHost,
      certDir,
      logger: {
        info: (message: string) => certificateLog.push(message),
        warn: (message: string) => certificateLog.push(message),
      },
    });
    const { useHttps, port, startupWarnings } =
      resolveServerConfig(environment);
    return {
      environment: definedFields(environment),
      listener: { protocol: useHttps ? "https" : "http", port },
      warnings: startupWarnings,
      httpsNotice: certificateLog.find(line =>
        line.endsWith("Skipping self-signed certificate generation."),
      ),
    };
  } catch (error) {
    if (error === exitSignal) {
      return { failed: errorSpy.mock.calls.join("\n") };
    }
    if (error instanceof CertificateError) {
      return { failed: error.message.replaceAll(certDir, "./cert-info") };
    }
    throw error;
  } finally {
    errorSpy.mockRestore();
    exitSpy.mockRestore();
  }
}

describe("deployment scenarios: shell startup", () => {
  let workDir: string;
  let configDir: string;
  let scriptPath: string;
  let certDir: string;
  let binDir: string;
  let generatedCertDir: string;

  // Real openssl once, so the certificate step can read the rows' existing certificates.
  beforeAll(() => {
    generatedCertDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "ge-pipeline-certs-"),
    );
    seedTemplates(generatedCertDir);
    generateCertificates(generatedCertDir, "localhost");
  });

  afterAll(() => {
    fs.rmSync(generatedCertDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    ({ workDir, configDir, scriptPath } = createEntrypointWorkDir());
    const processEnvironment = path.join(workDir, "process-environment.sh");
    fs.copyFileSync(
      path.join(repoRoot, "process-environment.sh"),
      processEnvironment,
    );
    fs.chmodSync(processEnvironment, 0o755);
    certDir = path.join(workDir, "cert-info");
    resetCertificateFolder();
    binDir = path.join(workDir, "bin");
    fs.mkdirSync(binDir);
    fs.writeFileSync(
      path.join(binDir, "openssl"),
      fakeOpenssl(generatedCertDir),
      { mode: 0o755 },
    );
  });

  afterEach(() => {
    fs.chmodSync(configDir, 0o755);
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  /** Leaves `cert-info` holding only the openssl templates, as a new container does. */
  function resetCertificateFolder() {
    fs.rmSync(certDir, { recursive: true, force: true });
    fs.mkdirSync(certDir);
    for (const template of certTemplates) {
      fs.copyFileSync(
        path.join(proxyServerRoot, "cert-info", template),
        path.join(certDir, template),
      );
    }
  }

  /** Lays out the files a deployment starts with, as mounts and the image do. */
  function arrange({
    configJson,
    existingEnvFile,
    existingEnvLocalFile,
    existingCertificates,
    mountedDefaultConnection,
    readOnly,
  }: Deployment) {
    if (configJson !== undefined) {
      fs.writeFileSync(
        path.join(workDir, "config.json"),
        typeof configJson === "string"
          ? configJson
          : JSON.stringify(configJson),
      );
    }
    if (existingEnvFile !== undefined) {
      fs.writeFileSync(
        path.join(configDir, ".env"),
        typeof existingEnvFile === "string"
          ? existingEnvFile
          : Object.entries(existingEnvFile)
              .map(([key, value]) => `${key}=${value}\n`)
              .join(""),
      );
    }
    if (existingEnvLocalFile !== undefined) {
      fs.writeFileSync(
        path.join(configDir, ".env.local"),
        existingEnvLocalFile,
      );
    }
    if (mountedDefaultConnection) {
      fs.writeFileSync(
        path.join(configDir, "defaultConnection.json"),
        JSON.stringify(mountedDefaultConnection),
      );
    }
    for (const file of existingCertificates === "all"
      ? certificateFiles
      : existingCertificates === "server-only"
        ? ["server.key", "server.crt"]
        : []) {
      fs.copyFileSync(
        path.join(generatedCertDir, file),
        path.join(certDir, file),
      );
    }
    if (readOnly === "configFolder") {
      fs.chmodSync(configDir, 0o555);
    } else if (readOnly) {
      const readOnlyFile = path.join(configDir, readOnly);
      fs.appendFileSync(readOnlyFile, "");
      fs.chmodSync(readOnlyFile, 0o444);
    }
  }

  /** Starts the container once through docker-entrypoint.sh and reports what it did. */
  async function startShell({
    dockerEnv,
    host,
  }: Deployment): Promise<StartupOutcome> {
    fs.rmSync(path.join(workDir, "openssl-calls"), { force: true });

    const { exitCode, stdout, stderr } = runEntrypoint(workDir, scriptPath, {
      PATH: `${binDir}:${process.env.PATH}`,
      ...(host === false ? {} : { HOST: "localhost" }),
      ...dockerEnv,
    });
    const envFile = parseEnvFileAt(path.join(configDir, ".env"));
    const serverStarted = stdout.includes("SERVER_STARTED");
    // A refusal exits with 1 before the server starts, and a server failure
    // follows a start that exited with 0. Any other way to stop is neither,
    // so the row fails instead of recording it.
    if (exitCode === 1 && !serverStarted) {
      return { refused: stderr, envFile, certificatesGenerated: false };
    }
    if (exitCode !== 0 || !serverStarted) {
      throw new Error(
        `The entrypoint exited with ${exitCode}, and the server ${serverStarted ? "started" : "didn't start"}: ${stderr}`,
      );
    }

    // The server builds the Default Connection before it loads .env into its
    // environment, so this step runs first.
    let defaultConnection: DefaultConnection;
    try {
      defaultConnection = loadDefaultConnection(
        readStartupSources({
          environment: readServerEnvironment(workDir),
          configPath: configDir,
          configJsonPath: path.join(workDir, "config.json"),
        }),
      );
    } catch (error) {
      if (error instanceof StartupError) {
        return {
          serverFailed: error.message,
          envFile,
          certificatesGenerated: false,
        };
      }
      throw error;
    }

    const serverEnvironment = readServerEnvironment(workDir);
    // generateCertificates runs the fake openssl.
    vi.stubEnv("PATH", `${binDir}:${process.env.PATH}`);
    let server;
    try {
      // dotenv.config with [.env.local, .env] keeps the first file's value, and
      // never overrides a variable already in the environment.
      server = serverOutcome(
        {
          ...envFile,
          ...parseEnvFileAt(path.join(configDir, ".env.local")),
          ...serverEnvironment,
        },
        certDir,
        serverEnvironment.HOST,
      );
    } finally {
      vi.unstubAllEnvs();
    }
    const left: LeftBehind = {
      envFile,
      certificatesGenerated: fs.existsSync(path.join(workDir, "openssl-calls")),
    };
    if ("failed" in server) {
      return { serverFailed: server.failed, ...left };
    }
    return {
      started: {
        ...server,
        ...left,
        warnings: [
          ...server.warnings,
          ...defaultConnectionWarnings(defaultConnection),
        ],
        defaultConnection: await requestDefaultConnection(
          configDir,
          defaultConnection,
        ),
      },
    };
  }

  // "%s" prints the whole name, where "$name" truncates it at 40 characters.
  it.for(deployments.map(deployment => [deployment.name, deployment] as const))(
    "%s",
    async ([_name, deployment], { expect, skip }) => {
      // Root ignores file permissions, so chmod can't make anything read-only.
      skip(deployment.readOnly !== undefined && process.getuid?.() === 0);

      arrange(deployment);
      const configFolderBefore = readFolder(configDir);
      const first = await startShell(deployment);

      // A refusal to write leaves the folder as the operator mounted it.
      if (deployment.readOnly && "refused" in first) {
        expect(readFolder(configDir)).toStrictEqual(configFolderBefore);
      }

      if (deployment.secondStart === undefined) {
        expect(first).toStrictEqual(deployment.expected);
        return;
      }
      if (deployment.secondStart === "new-container") {
        resetCertificateFolder();
      }
      const second = await startShell(deployment);
      expect([first, second]).toStrictEqual(deployment.expected);
    },
  );
});
