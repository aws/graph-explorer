import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import { z } from "zod";

import { type ConfigJsonSettings, readConfigJson } from "./config-json.ts";
import { renderDefaultConnection } from "./default-connection.ts";
import { stripLegacyStartupBlocks } from "./env-file.ts";
import {
  type DecodedSettings,
  decodeTextSettings,
  type EnvironmentValues,
  formatEnvironmentError,
  imageDefaultValues,
  notebookConflictIssues,
  serverSettingKeys,
  type SettingKey,
  settingDefaults,
  settingKeys,
  type Settings,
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

export type StartupConfig = {
  /** The settings the server runs with. */
  env: EnvironmentValues;
  /** The settings `.env` files hold, for libraries that read `process.env`. */
  envFileValues: Record<string, string>;
  /** The text served at `/defaultConnection`, when a connection is configured. */
  defaultConnectionJson: string | undefined;
  /** Whether the start sets up its certificate before the server starts. */
  setUpCertificates: boolean;
  /** The host to generate a certificate for, when one is set. */
  certificateHost: string | undefined;
  /** The line the start logs when it skips the certificate. */
  httpsNotice: string | undefined;
  /** Lines the start logs before the settings, such as how many `.env` lines it ignored. */
  info: string[];
};

type StartupInputs = {
  processEnv: Record<string, string | undefined>;
  dotEnv: string | undefined;
  dotEnvLocal: string | undefined;
  configJson: ConfigJsonSettings | undefined;
  imageDefaults: boolean;
};

/** Where a setting's value came from. */
type SettingSource =
  | "environment"
  | ".env.local"
  | "config.json"
  | "Neptune Notebook preset"
  | ".env"
  | "image default"
  | "default";

type Tier = DecodedSettings & { source: SettingSource };

const presetNotice =
  "Neptune Notebook preset enabled. Skipping self-signed certificate generation.";
const httpsOffNotice =
  "SSL disabled. Skipping self-signed certificate generation.";

/** A tier of values that already have their types. */
function typedTier(source: SettingSource, values: Partial<Settings>): Tier {
  return {
    source,
    held: settingKeys.filter(key => values[key] !== undefined),
    values,
    issues: [],
  };
}

function settingsFromConfigJson(
  configJson: ConfigJsonSettings | undefined,
): Partial<Settings> {
  // GRAPH_EXP_HTTPS_CONNECTION has no effect, and the fetch timeout and node
  // expansion limit don't reach the Default Connection yet.
  return {
    PROXY_SERVER_HTTPS_CONNECTION: configJson?.PROXY_SERVER_HTTPS_CONNECTION,
    NEPTUNE_NOTEBOOK: configJson?.NEPTUNE_NOTEBOOK,
    PUBLIC_OR_PROXY_ENDPOINT: configJson?.PUBLIC_OR_PROXY_ENDPOINT,
    GRAPH_TYPE: configJson?.GRAPH_TYPE,
    SERVICE_TYPE: configJson?.SERVICE_TYPE,
    USING_PROXY_SERVER: configJson?.USING_PROXY_SERVER,
    IAM: configJson?.IAM,
    GRAPH_CONNECTION_URL: configJson?.GRAPH_CONNECTION_URL,
    AWS_REGION: configJson?.AWS_REGION,
  };
}

function presetValues(environment: DecodedSettings): Partial<Settings> {
  // The preset leaves an explicit port alone, and the order already lets the
  // environment and .env.local override its other values.
  const setsPort =
    environment.held.includes("PROXY_SERVER_PORT") ||
    environment.held.includes("PROXY_SERVER_HTTP_PORT");
  return {
    PROXY_SERVER_HTTPS_CONNECTION: false,
    LOG_STYLE: "cloudwatch",
    ...(setsPort ? {} : { PROXY_SERVER_PORT: 9250 }),
  };
}

function copySetting<K extends SettingKey>(
  key: K,
  from: Partial<Settings>,
  to: Partial<Settings>,
) {
  to[key] = from[key];
}

/**
 * Takes each setting from the first tier that holds it, with the problems of
 * that tier's value only.
 */
function mergeTiers(tiers: Tier[]): {
  values: Partial<Settings>;
  issues: z.core.$ZodIssue[];
} {
  const values: Partial<Settings> = {};
  const issues: z.core.$ZodIssue[] = [];
  for (const key of settingKeys) {
    const winner = tiers.find(tier => tier.held.includes(key));
    if (winner === undefined) {
      continue;
    }
    const keyIssues = winner.issues.filter(issue => issue.path[0] === key);
    if (keyIssues.length > 0) {
      issues.push(...keyIssues);
      continue;
    }
    copySetting(key, winner.values, values);
  }
  return { values, issues };
}

/**
 * Resolves everything the server starts with from its inputs, without
 * touching a file. Each setting comes from the first of these that sets it,
 * one setting at a time: the environment, `.env.local`, `config.json`, the
 * Neptune Notebook preset, `.env`, the image defaults (only with
 * `imageDefaults`), then the setting's default. `NEPTUNE_NOTEBOOK` and the
 * Default Connection settings come only from the environment and
 * `config.json`.
 *
 * Throws a {@link StartupError} listing every value that takes effect but
 * can't be read, or the preset's conflict with HTTPS.
 */
export function resolveStartupConfig({
  processEnv,
  dotEnv,
  dotEnvLocal,
  configJson,
  imageDefaults,
}: StartupInputs): StartupConfig {
  const environment = decodeTextSettings(processEnv, settingKeys);
  const fileKeys = serverSettingKeys.filter(key => key !== "NEPTUNE_NOTEBOOK");
  const ownDotEnv = stripLegacyStartupBlocks(dotEnv ?? "");
  const dotEnvValues = dotenv.parse(ownDotEnv.text);
  const dotEnvLocalValues = dotenv.parse(dotEnvLocal ?? "");
  const configValues = settingsFromConfigJson(configJson);
  const notebook =
    (environment.held.includes("NEPTUNE_NOTEBOOK")
      ? environment.values.NEPTUNE_NOTEBOOK
      : configValues.NEPTUNE_NOTEBOOK) === true;

  const tiers: Tier[] = [
    { source: "environment", ...environment },
    {
      source: ".env.local",
      ...decodeTextSettings(dotEnvLocalValues, fileKeys),
    },
    typedTier("config.json", configValues),
    ...(notebook
      ? [typedTier("Neptune Notebook preset", presetValues(environment))]
      : []),
    { source: ".env", ...decodeTextSettings(dotEnvValues, fileKeys) },
    ...(imageDefaults ? [typedTier("image default", imageDefaultValues)] : []),
    typedTier("default", settingDefaults),
  ];
  const merged = mergeTiers(tiers);

  // Only the server settings, so the connection settings stay out of env.
  const serverValues: Partial<Settings> = {};
  for (const key of serverSettingKeys) {
    if (merged.values[key] !== undefined) {
      copySetting(key, merged.values, serverValues);
    }
  }
  const env: EnvironmentValues = { ...settingDefaults, ...serverValues };

  const issues =
    merged.issues.length > 0 ? merged.issues : notebookConflictIssues(env);
  if (issues.length > 0) {
    throw new StartupError(formatEnvironmentError(new z.ZodError(issues)));
  }

  return {
    env,
    envFileValues: { ...dotEnvValues, ...dotEnvLocalValues },
    defaultConnectionJson: renderDefaultConnection(merged.values),
    setUpCertificates:
      !env.NEPTUNE_NOTEBOOK && env.PROXY_SERVER_HTTPS_CONNECTION,
    // The environment only, so a HOST in .env never replaces certificates
    // kept in a volume.
    certificateHost: environment.values.HOST || undefined,
    httpsNotice: env.NEPTUNE_NOTEBOOK
      ? presetNotice
      : env.PROXY_SERVER_HTTPS_CONNECTION
        ? undefined
        : httpsOffNotice,
    info:
      ownDotEnv.ignoredLineCount === 0
        ? []
        : [
            `Ignored ${ownDotEnv.ignoredLineCount} lines of .env, which earlier versions of Graph Explorer appended at each start. Startup now reads those settings directly, so you can delete the lines.`,
          ],
  };
}

/**
 * Reads the files the startup configuration comes from, including
 * `config.json` in every run, and resolves it. Never writes a file or
 * changes `processEnv`.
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
}): StartupConfig {
  if (!isDirectory(configPath)) {
    const source = processEnv.CONFIGURATION_FOLDER_PATH
      ? `CONFIGURATION_FOLDER_PATH="${configPath}"`
      : `default config path "${configPath}"`;
    throw new StartupError(`Configuration folder does not exist: ${source}`);
  }

  return resolveStartupConfig({
    processEnv,
    dotEnv: readTextFile(path.join(configPath, ".env")),
    dotEnvLocal: readTextFile(path.join(configPath, ".env.local")),
    configJson: readConfigJson(configJsonPath),
    imageDefaults,
  });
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
