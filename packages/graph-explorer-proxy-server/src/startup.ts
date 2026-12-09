import dotenv from "dotenv";

import {
  type DefaultConnection,
  defaultConnectionDefinition,
  loadDefaultConnection,
} from "./default-connection.ts";
import { legacyLinesWarnings } from "./env-file.ts";
import {
  type EnvironmentValues,
  ignoredNotebookWarnings,
  loadServerSettings,
  serverSettingsDefinition,
} from "./env.ts";
import { resolveServerConfig, type ServerConfig } from "./server-config.ts";
import {
  configJsonOverrideWarnings,
  readStartupSources,
  type StartupSources,
} from "./startup-settings.ts";

/** Everything the server reads before it sets up the certificate and listens. */
export type Startup = {
  sources: StartupSources;
  env: EnvironmentValues;
  defaultConnection: DefaultConnection;
  serverConfig: ServerConfig;
  /** Every startup warning, in the order the server logs them. */
  warnings: string[];
};

/**
 * Reads every settings source and makes the server's settings from them, the
 * one path every run takes, from source or in the Docker image. Never writes
 * a file. Throws a `StartupError` for a setting or file it can't use.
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
  const sources = readStartupSources({
    environment,
    configPath,
    configJsonPath,
  });
  const { defaultConnection, warnings: defaultConnectionWarnings } =
    loadDefaultConnection(sources);
  const env = loadServerSettings(sources, { useImageDefaults });
  const serverConfig = resolveServerConfig(env);
  return {
    sources,
    env,
    defaultConnection,
    serverConfig,
    warnings: [
      ...legacyLinesWarnings(sources.ignoredDotEnvLines),
      ...ignoredNotebookWarnings(sources),
      ...configJsonOverrideWarnings(sources, serverSettingsDefinition),
      ...configJsonOverrideWarnings(sources, defaultConnectionDefinition),
      ...serverConfig.startupWarnings,
      ...defaultConnectionWarnings,
    ],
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
