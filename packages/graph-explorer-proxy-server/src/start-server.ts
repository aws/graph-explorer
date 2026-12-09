import dotenv from "dotenv";
import path from "path";

import packageJson from "../package.json" with { type: "json" };
import { createApp } from "./app.ts";
import { CertificateError } from "./certificates.ts";
import {
  type DefaultConnection,
  defaultConnectionWarnings,
  loadDefaultConnection,
} from "./default-connection.ts";
import { parseEnvironmentValues } from "./env.ts";
import { handleError } from "./error-handler.ts";
import { createLogger } from "./logging.ts";
import { certificateDir, clientRoot, isDirectory } from "./paths.ts";
import { logStartupWarnings, resolveServerConfig } from "./server-config.ts";
import { attachGracefulShutdown, startListening } from "./server-lifecycle.ts";
import { createServer } from "./server.ts";
import { setUpCertificates } from "./startup-certificates.ts";
import { StartupError } from "./startup-error.ts";
import { readStartupSources } from "./startup-settings.ts";

/** Starts Graph Explorer's server, reading `config.json` from `configJsonPath`. */
export function startServer({ configJsonPath }: { configJsonPath: string }) {
  // Copied before dotenv loads .env.local and .env into process.env, so each file stays its own settings source.
  const processEnvironment = { ...process.env };

  // Load .env files into process.env before parsing
  const configPath = process.env.CONFIGURATION_FOLDER_PATH ?? clientRoot;
  if (!isDirectory(configPath)) {
    const source = process.env.CONFIGURATION_FOLDER_PATH
      ? `CONFIGURATION_FOLDER_PATH="${configPath}"`
      : `default config path "${configPath}"`;
    console.error(`Configuration folder does not exist: ${source}`);
    process.exit(1);
  }

  let defaultConnection: DefaultConnection;
  try {
    defaultConnection = loadDefaultConnection(
      readStartupSources({
        environment: processEnvironment,
        configPath,
        configJsonPath: configJsonPath,
      }),
    );
  } catch (error) {
    if (error instanceof StartupError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }

  dotenv.config({
    path: [path.join(configPath, ".env.local"), path.join(configPath, ".env")],
  });

  const env = parseEnvironmentValues(process.env);

  const logger = createLogger(env);
  logger.info("Parsed environment values: %o", env);

  try {
    setUpCertificates({
      env,
      // The copy taken before dotenv ran, so only the environment names the certificate, never .env or .env.local.
      host: processEnvironment.HOST,
      certDir: certificateDir,
      logger,
    });
  } catch (error) {
    if (error instanceof CertificateError) {
      logger.fatal(error.message);
      process.exit(1);
    }
    throw error;
  }
  const serverConfig = resolveServerConfig(env);

  logStartupWarnings(
    [
      ...serverConfig.startupWarnings,
      ...defaultConnectionWarnings(defaultConnection),
    ],
    logger,
  );

  const {
    allowedHost,
    listenAddress,
    port,
    baseUrl,
    certificateKeyFilePath,
    certificateFilePath,
    staticFilesVirtualPath,
    staticFilesPath,
    useHttps,
  } = serverConfig;

  const app = createApp({
    configPath,
    defaultConnection,
    staticFilesVirtualPath,
    staticFilesPath,
    version: packageJson.version,
    corsOrigin: env.PROXY_SERVER_CORS_ORIGIN,
    allowedDbOrigins: env.PROXY_SERVER_ALLOWED_DB_ORIGINS,
    allowedHost,
  });

  // Store logger on app.locals for access in middleware and routes
  app.locals.logger = logger;

  // Log static file hosting info
  logger.info("Hosting client side static files from: %s", staticFilesPath);
  logger.info(
    "Hosting client side static files at: %s",
    staticFilesVirtualPath,
  );

  const server = createServer(app, {
    useHttps,
    certKeyPath: certificateKeyFilePath,
    certPath: certificateFilePath,
  });

  attachGracefulShutdown(server, {
    logger,
    exit: code => process.exit(code),
    onSignal: (signal, handler) => process.on(signal, handler),
  });

  process.on("uncaughtException", (error: Error) => {
    handleError(error, logger);
    process.exit(1);
  });

  process.on("unhandledRejection", reason => {
    handleError(reason, logger);
    process.exit(1);
  });

  // Start the server
  startListening(server, {
    address: listenAddress,
    port,
    logger,
    exit: code => process.exit(code),
    onListening: () =>
      logger.info(
        `Graph Explorer UI located at: ${baseUrl}${staticFilesVirtualPath}`,
      ),
  });
}
