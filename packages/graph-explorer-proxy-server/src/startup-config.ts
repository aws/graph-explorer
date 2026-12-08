import dotenv from "dotenv";
import fs from "fs";
import path from "path";

import {
  ConfigJsonSchema,
  type ConfigJsonSettings,
  readConfigJson,
} from "./config-json.ts";
import { renderDefaultConnection } from "./default-connection.ts";
import {
  type EnvironmentValues,
  EnvironmentValuesSchema,
  formatEnvironmentError,
  imageDefaultValues,
} from "./env.ts";
import {
  isDirectory,
  isFileSystemError,
  isMissingFileError,
  unreadableFileMessage,
} from "./paths.ts";

/** Startup can't continue. The message says why. */
export class StartupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StartupError";
  }
}

/**
 * The settings the startup scripts read: from `config.json` with its types,
 * or else from the environment as text.
 */
export type ScriptSettings = {
  [K in keyof ConfigJsonSettings]?: ConfigJsonSettings[K] | string;
};

export type StartupConfig = {
  /** What the server parses as its environment. */
  serverEnv: Record<string, string | undefined>;
  /** The settings `.env` files hold, for libraries that read `process.env`. */
  envFileValues: Record<string, string>;
  /** The text served at `/defaultConnection`, when a connection is configured. */
  defaultConnectionJson: string | undefined;
  /** Whether the container sets up its certificate before the server starts. */
  setUpCertificates: boolean;
  /** The host to generate a certificate for, when one is set. */
  certificateHost: string | undefined;
  /** The line the entrypoint printed when it skipped the certificate. */
  httpsNotice: string | undefined;
};

type StartupInputs = {
  processEnv: Record<string, string | undefined>;
  dotEnv: string | undefined;
  dotEnvLocal: string | undefined;
  configJson: ConfigJsonSettings | undefined;
};

/**
 * Resolves everything the server starts with from its inputs, without
 * touching a file. A run from source reads the environment, then
 * `.env.local`, then `.env`. With `imageDefaults`, it starts as the Docker
 * image does, which {@link resolveImageStart} describes.
 */
export function resolveStartupConfig({
  imageDefaults,
  ...inputs
}: StartupInputs & { imageDefaults: boolean }): StartupConfig {
  return imageDefaults ? resolveImageStart(inputs) : resolveSourceRun(inputs);
}

function resolveSourceRun({
  processEnv,
  dotEnv,
  dotEnvLocal,
}: StartupInputs): StartupConfig {
  const envFileValues = {
    ...dotenv.parse(dotEnv ?? ""),
    ...dotenv.parse(dotEnvLocal ?? ""),
  };
  return {
    serverEnv: { ...envFileValues, ...definedValues(processEnv) },
    envFileValues,
    defaultConnectionJson: undefined,
    setUpCertificates: false,
    certificateHost: undefined,
    httpsNotice: undefined,
  };
}

/**
 * Reproduces the image's startup scripts in memory. They appended a block of
 * settings to `.env` at every start, then read that file twice: the
 * entrypoint for the notebook preset and the certificate, and dotenv for the
 * server. This builds the text `.env` would have held at a container's first
 * start and reads it the same two ways, so that start comes out as it did,
 * without writing the file. A restart reads the same text again.
 */
function resolveImageStart({
  processEnv,
  dotEnv,
  dotEnvLocal,
  configJson,
}: StartupInputs): StartupConfig {
  const environment = definedValues(processEnv);
  // config.json replaced every key it can hold, even the ones it leaves out.
  const settings: ScriptSettings =
    configJson ?? settingsFromEnvironment(environment);

  const envText = (dotEnv ?? "") + appendedSettingsBlock(settings, environment);
  const envLines = envText.split("\n");
  const notebook = valuesOf(envLines, "NEPTUNE_NOTEBOOK", "rest").at(-1) ?? "";
  const httpsLines = valuesOf(
    envLines,
    "PROXY_SERVER_HTTPS_CONNECTION",
    "field",
  );
  // A .env that holds the lines an earlier version appended gives several
  // lines, which the entrypoint read as "not true".
  const setUpCertificates =
    notebook !== "true" && httpsLines.join("\n").replace(/\n+$/, "") === "true";

  const envFileValues = {
    ...dotenv.parse(envText),
    ...dotenv.parse(dotEnvLocal ?? ""),
  };
  return {
    // The entrypoint passed the .env value of NEPTUNE_NOTEBOOK to the server.
    serverEnv: {
      ...envFileValues,
      ...environment,
      NEPTUNE_NOTEBOOK: notebook,
    },
    envFileValues,
    defaultConnectionJson: renderDefaultConnection(settings),
    setUpCertificates,
    certificateHost: environment.HOST || undefined,
    httpsNotice:
      notebook === "true"
        ? "Neptune Notebook preset enabled. Skipping self-signed certificate generation."
        : setUpCertificates
          ? undefined
          : "SSL disabled. Skipping self-signed certificate generation.",
  };
}

/** The settings `config.json` can hold, from the environment's non-empty values. */
function settingsFromEnvironment(
  environment: Record<string, string>,
): ScriptSettings {
  const settings: ScriptSettings = {};
  for (const key of ConfigJsonSchema.keyof().options) {
    const value = environment[key];
    if (value) {
      settings[key] = value;
    }
  }
  return settings;
}

/**
 * The lines process-environment.sh appended to `.env` at each start, from
 * the settings it read and the container's environment.
 */
function appendedSettingsBlock(
  settings: ScriptSettings,
  environment: Record<string, string>,
): string {
  const neptuneNotebook = String(settings.NEPTUNE_NOTEBOOK ?? false);
  let https = settings.PROXY_SERVER_HTTPS_CONNECTION;
  let graphExpHttps = settings.GRAPH_EXP_HTTPS_CONNECTION;
  const lines = [`NEPTUNE_NOTEBOOK=${neptuneNotebook}`];
  if (neptuneNotebook === "true") {
    // The preset serves HTTP, but keeps an HTTPS request the server would read
    // as true, so the server can reject the conflict.
    https = /^true$/i.test(String(https ?? "")) ? https : false;
    graphExpHttps = false;
    if (!environment.PROXY_SERVER_PORT && !environment.PROXY_SERVER_HTTP_PORT) {
      lines.push("PROXY_SERVER_PORT=9250");
    }
    if (!environment.LOG_STYLE) {
      lines.push("LOG_STYLE=cloudwatch");
    }
  }
  lines.push(
    `PROXY_SERVER_HTTPS_CONNECTION=${String(https ?? imageDefaultValues.PROXY_SERVER_HTTPS_CONNECTION)}`,
    `GRAPH_EXP_HTTPS_CONNECTION=${String(graphExpHttps ?? true)}`,
  );
  return lines.map(line => `\n${line}\n`).join("");
}

/**
 * The values of the lines that start with `key=`, as `cut -d "=" -f 2-` reads
 * them (`rest`) or as `cut -d "=" -f 2` does (`field`).
 */
function valuesOf(lines: string[], key: string, part: "rest" | "field") {
  return lines
    .filter(line => line.startsWith(`${key}=`))
    .map(line => {
      const value = line.slice(key.length + 1);
      return part === "rest" ? value : value.split("=")[0];
    });
}

/**
 * Reads the files the startup configuration comes from and resolves it,
 * validating what the server will parse. Only `imageDefaults` reads
 * `config.json`.
 * Never writes a file or changes `processEnv`.
 */
export function loadStartup({
  processEnv,
  configPath,
  configJsonPath,
  imageDefaults,
}: {
  processEnv: Record<string, string | undefined>;
  configPath: string;
  configJsonPath: string;
  imageDefaults: boolean;
}): { env: EnvironmentValues; startup: StartupConfig } {
  if (!isDirectory(configPath)) {
    const source = processEnv.CONFIGURATION_FOLDER_PATH
      ? `CONFIGURATION_FOLDER_PATH="${configPath}"`
      : `default config path "${configPath}"`;
    throw new StartupError(`Configuration folder does not exist: ${source}`);
  }

  const startup = resolveStartupConfig({
    processEnv,
    dotEnv: readTextFile(path.join(configPath, ".env")),
    dotEnvLocal: readTextFile(path.join(configPath, ".env.local")),
    configJson: imageDefaults ? readConfigJson(configJsonPath) : undefined,
    imageDefaults,
  });

  const result = EnvironmentValuesSchema.safeParse(startup.serverEnv);
  if (!result.success) {
    throw new StartupError(formatEnvironmentError(result.error));
  }
  return { env: result.data, startup };
}

/** `values` without the keys whose value is undefined. */
function definedValues(values: Record<string, string | undefined>) {
  return Object.fromEntries(
    Object.entries(values).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
}

/**
 * The file's text, or `undefined` when it doesn't exist. A file it can't
 * read, such as a directory, throws a {@link StartupError} naming it.
 */
function readTextFile(filePath: string): string | undefined {
  try {
    return fs.readFileSync(filePath, "utf-8");
  } catch (error) {
    if (isMissingFileError(error)) {
      return undefined;
    }
    if (isFileSystemError(error)) {
      throw new StartupError(unreadableFileMessage(filePath, error.code));
    }
    throw error;
  }
}
