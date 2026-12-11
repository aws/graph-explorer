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

import type { DefaultConnection } from "./default-connection.ts";

import { createApp } from "./app.ts";
import { CertificateError, generateCertificates } from "./certificates.ts";
import { createLogger } from "./logging.ts";
import { proxyServerRoot } from "./paths.ts";
import { setUpCertificates } from "./startup-certificates.ts";
import { StartupError } from "./startup-error.ts";
import { loadStartup, type Startup } from "./startup.ts";
import { createTestEnvironment } from "./testing.ts";
import {
  certificateFiles,
  seedTemplates,
} from "./testing/certificate-files.ts";
import {
  type DefaultConnectionResponse,
  type Deployment,
  definedFields,
  deployments,
  type StartupOutcome,
} from "./testing/deployment-scenarios.ts";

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

describe("deployment scenarios: image startup", () => {
  let workDir: string;
  let configDir: string;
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
    // Stands in for names.crt, the certificate generation reads the server certificate's names from.
    fs.copyFileSync(
      path.join(generatedCertDir, "server.crt"),
      path.join(generatedCertDir, "names.crt"),
    );
  });

  afterAll(() => {
    fs.rmSync(generatedCertDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-deployment-"));
    configDir = path.join(workDir, "packages", "graph-explorer");
    fs.mkdirSync(configDir, { recursive: true });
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

  /** Starts the container once, as the image does, and reports what it did. */
  async function startImage({
    dockerEnv,
    host,
  }: Deployment): Promise<StartupOutcome> {
    const opensslCalls = path.join(workDir, "openssl-calls");
    fs.rmSync(opensslCalls, { force: true });

    let startup: Startup;
    try {
      startup = loadStartup({
        environment: {
          ...(host === false ? {} : { HOST: "localhost" }),
          ...dockerEnv,
        },
        configPath: configDir,
        configJsonPath: path.join(workDir, "config.json"),
        useImageDefaults: true,
      });
    } catch (error) {
      if (error instanceof StartupError) {
        return { serverFailed: error.message, certificatesGenerated: false };
      }
      throw error;
    }

    const certificateLog: string[] = [];
    // generateCertificates runs the fake openssl.
    vi.stubEnv("PATH", `${binDir}:${process.env.PATH}`);
    try {
      setUpCertificates({
        env: startup.env,
        certDir,
        logger: {
          info: (message: string) => certificateLog.push(message),
          warn: (message: string) => certificateLog.push(message),
        },
      });
    } catch (error) {
      if (error instanceof CertificateError) {
        return {
          serverFailed: error.message.replaceAll(certDir, "./cert-info"),
          certificatesGenerated: fs.existsSync(opensslCalls),
        };
      }
      throw error;
    } finally {
      vi.unstubAllEnvs();
    }

    const { useHttps, port } = startup.serverConfig;
    return {
      started: {
        environment: definedFields(startup.env),
        listener: { protocol: useHttps ? "https" : "http", port },
        defaultConnection: await requestDefaultConnection(
          configDir,
          startup.defaultConnection,
        ),
        warnings: startup.warnings,
        httpsNotice: certificateLog.find(line =>
          line.endsWith("Skipping self-signed certificate generation."),
        ),
        certificatesGenerated: fs.existsSync(opensslCalls),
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
      const first = await startImage(deployment);
      // Startup only reads the configuration folder.
      expect(readFolder(configDir)).toStrictEqual(configFolderBefore);

      if (deployment.secondStart === undefined) {
        expect(first).toStrictEqual(deployment.expected);
        return;
      }
      if (deployment.secondStart === "new-container") {
        resetCertificateFolder();
      }
      const second = await startImage(deployment);
      expect(readFolder(configDir)).toStrictEqual(configFolderBefore);
      expect([first, second]).toStrictEqual(deployment.expected);
    },
  );
});
