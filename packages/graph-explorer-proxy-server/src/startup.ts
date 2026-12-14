import dotenv from "dotenv";
import path from "path";

import { locateConfigJson } from "./config-json.ts";
import {
  type DefaultConnection,
  defaultConnectionFileName,
  loadDefaultConnection,
  type LoadedDefaultConnection,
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
  placeOf,
  readStartupSources,
  type SettingOrigin,
  settingSources,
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
  const defaultConnectionFileExists = isFile(
    path.join(configPath, defaultConnectionFileName),
  );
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
      ...defaultConnectionFileWarnings(connection, defaultConnectionFileExists),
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
      defaultConnectionFileExists,
    }),
  };
}

/**
 * The startup warnings for a `defaultConnection.json` in the config folder:
 * one when the settings keep `/defaultConnection` from serving it, or, when
 * it serves the file, one for each Default Connection setting a source sets,
 * which it ignores. Each names where its setting is set and never a value. A
 * refused value already warns through {@link loadDefaultConnection}.
 */
function defaultConnectionFileWarnings(
  { defaultConnection, origins }: LoadedDefaultConnection,
  fileExists: boolean,
): string[] {
  if (!fileExists) {
    return [];
  }
  switch (defaultConnection.kind) {
    case "connection":
      return [];
    case "no-connection": {
      const place = placeOfOrigin(origins.PUBLIC_OR_PROXY_ENDPOINT);
      if (place === undefined) {
        throw new Error(
          "A warning names PUBLIC_OR_PROXY_ENDPOINT, which no source sets.",
        );
      }
      return [
        `Graph Explorer doesn't serve ${defaultConnectionFileName} from the config folder while PUBLIC_OR_PROXY_ENDPOINT, set in ${place}, is set. To serve it, remove PUBLIC_OR_PROXY_ENDPOINT and USING_PROXY_SERVER.`,
      ];
    }
    case "not-configured":
      return Object.entries(origins).flatMap(([key, origin]) => {
        const place = placeOfOrigin(origin);
        return place === undefined
          ? []
          : [
              `Graph Explorer ignores ${key}, set in ${place}, because no source sets GRAPH_CONNECTION_URL or PUBLIC_OR_PROXY_ENDPOINT, so it serves ${defaultConnectionFileName} from the config folder as written.`,
            ];
      });
  }
}

/** Where a setting from `origin` is set, or `undefined` when no source sets it. */
function placeOfOrigin(origin: SettingOrigin): string | undefined {
  const source = settingSources.find(candidate => candidate === origin);
  return source && placeOf(source);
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
