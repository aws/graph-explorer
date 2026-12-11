import dotenv from "dotenv";
import path from "path";

import { locateConfigJson } from "./config-json.ts";
import {
  type DefaultConnection,
  defaultConnectionFileName,
  loadDefaultConnection,
} from "./default-connection.ts";
import { legacyLinesWarnings } from "./env-file.ts";
import {
  type EnvironmentValues,
  ignoredNotebookWarnings,
  loadServerSettings,
} from "./env.ts";
import { isFile } from "./paths.ts";
import { resolveServerConfig, type ServerConfig } from "./server-config.ts";
import {
  configJsonOverrideWarning,
  readStartupSources,
  type StartupSources,
} from "./startup-settings.ts";
import { startupSettingsSummary } from "./startup-summary.ts";

/** Everything the server reads before it sets up the certificate and listens. */
export type Startup = {
  sources: StartupSources;
  env: EnvironmentValues;
  defaultConnection: DefaultConnection;
  serverConfig: ServerConfig;
  /** Every startup warning, in the order the server logs them. */
  warnings: string[];
  /** The startup log's summary of each setting's value and where it came from, and the `config.json` it read. */
  settingsSummary: string;
};

/**
 * Reads every settings source and makes the server's settings from them, the
 * one path every run takes, from source or in the Docker image. Reads the
 * configuration folder's `config.json` when CONFIGURATION_FOLDER_PATH names a
 * folder that has one, otherwise `configJsonPath`. Never writes a file.
 * Throws a `StartupError` for a setting or file it can't use.
 */
export function loadStartup({
  environment,
  configPath,
  configJsonPath,
  useImageDefaults,
}: {
  environment: Record<string, string | undefined>;
  configPath: string;
  configJsonPath: string;
  useImageDefaults: boolean;
}): Startup {
  const location = locateConfigJson({
    configurationFolder: environment.CONFIGURATION_FOLDER_PATH,
    repoRootPath: configJsonPath,
  });
  const sources = readStartupSources({
    environment,
    configPath,
    configJsonPath: location.path,
  });
  const connection = loadDefaultConnection(sources);
  const server = loadServerSettings(sources, { useImageDefaults });
  const serverConfig = resolveServerConfig(server.values);
  return {
    sources,
    env: server.values,
    defaultConnection: connection.defaultConnection,
    serverConfig,
    warnings: [
      ...legacyLinesWarnings(sources.ignoredDotEnvLines),
      ...ignoredNotebookWarnings(sources),
      ...[...server.overrides, ...connection.overrides].map(
        configJsonOverrideWarning,
      ),
      ...serverConfig.startupWarnings,
      ...connection.warnings,
    ],
    settingsSummary: startupSettingsSummary({
      configFolder: {
        path: configPath,
        origin:
          environment.CONFIGURATION_FOLDER_PATH === undefined
            ? "default"
            : "environment",
      },
      // The read decides `found`, since the file can appear or go after the lookup.
      configJson: { ...location, found: sources.configJson !== undefined },
      server,
      serverConfig,
      connection,
      defaultConnectionFileExists:
        connection.defaultConnection.kind === "not-configured" &&
        isFile(path.join(configPath, defaultConnectionFileName)),
    }),
  };
}

/**
 * Copies the settings from `.env.local` and `.env` into `target` without
 * overriding a value it already has, `.env.local` first, so the AWS SDK and
 * other libraries that read `process.env` see them.
 */
export function exportFileSettings(
  startup: Startup,
  target: NodeJS.ProcessEnv,
) {
  dotenv.populate(target, startup.sources.dotEnvLocal);
  dotenv.populate(target, startup.sources.dotEnv);
}
