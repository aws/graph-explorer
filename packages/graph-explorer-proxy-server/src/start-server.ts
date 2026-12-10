import packageJson from "../package.json" with { type: "json" };
import { createApp } from "./app.ts";
import { CertificateError } from "./certificates.ts";
import { type ConfigJsonLocation, locateConfigJson } from "./config-json.ts";
import { handleError } from "./error-handler.ts";
import { createLogger } from "./logging.ts";
import { certificateDir, clientRoot, isDirectory } from "./paths.ts";
import { parseServerArgs } from "./server-args.ts";
import { logStartupWarnings } from "./server-config.ts";
import { attachGracefulShutdown, startListening } from "./server-lifecycle.ts";
import { createServer } from "./server.ts";
import { setUpCertificates } from "./startup-certificates.ts";
import { StartupError } from "./startup-error.ts";
import { exportFileSettings, loadStartup, type Startup } from "./startup.ts";

/**
 * Starts Graph Explorer's server with the command-line arguments in `argv`,
 * which `parseServerArgs` reads, and the settings in the configuration
 * folder's `config.json` when CONFIGURATION_FOLDER_PATH names a folder that
 * has one, otherwise in `configJsonPath`.
 */
export function startServer({
  argv,
  configJsonPath,
}: {
  argv: string[];
  configJsonPath: string;
}) {
  const configPath = process.env.CONFIGURATION_FOLDER_PATH ?? clientRoot;
  if (!isDirectory(configPath)) {
    const source = process.env.CONFIGURATION_FOLDER_PATH
      ? `CONFIGURATION_FOLDER_PATH="${configPath}"`
      : `default config path "${configPath}"`;
    console.error(`Configuration folder does not exist: ${source}`);
    process.exit(1);
  }

  let startup: Startup;
  let configJson: ConfigJsonLocation;
  try {
    const args = parseServerArgs(argv);
    configJson = locateConfigJson({
      configurationFolder: process.env.CONFIGURATION_FOLDER_PATH,
      repoRootPath: configJsonPath,
    });
    startup = loadStartup({
      environment: { ...process.env },
      configPath,
      configJsonPath: configJson.path,
      useImageDefaults: args["use-image-defaults"],
    });
  } catch (error) {
    if (error instanceof StartupError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }

  exportFileSettings(startup, process.env);

  const { env } = startup;
  const logger = createLogger(env);
  if (configJson.found) {
    logger.info("Reading config.json from: %s", configJson.path);
  } else {
    logger.info(
      "No config.json found at: %s",
      configJson.searched.join(" or "),
    );
  }
  logger.info("Parsed environment values: %o", env);
  logStartupWarnings(startup.warnings, logger);

  try {
    setUpCertificates({
      env,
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

  const {
    hostCheck,
    listenAddress,
    port,
    baseUrl,
    certificateKeyFilePath,
    certificateFilePath,
    staticFilesVirtualPath,
    staticFilesPath,
    useHttps,
  } = startup.serverConfig;

  const app = createApp({
    configPath,
    defaultConnection: startup.defaultConnection,
    staticFilesVirtualPath,
    staticFilesPath,
    version: packageJson.version,
    corsOrigin: env.PROXY_SERVER_CORS_ORIGIN,
    allowedDbOrigins: env.PROXY_SERVER_ALLOWED_DB_ORIGINS,
    hostCheck,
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
