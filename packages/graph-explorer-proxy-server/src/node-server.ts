import dotenv from "dotenv";

import packageJson from "../package.json" with { type: "json" };
import { createApp } from "./app.ts";
import {
  CertificateError,
  generateCertificates,
  prepareCertificates,
  readCertificateSummary,
} from "./certificates.ts";
import { ConfigJsonError } from "./config-json.ts";
import { handleError } from "./error-handler.ts";
import { createLogger } from "./logging.ts";
import { certificateDir, clientRoot, configJsonPath } from "./paths.ts";
import {
  logStartupWarnings,
  resolveServerConfig,
  ServerConfigError,
} from "./server-config.ts";
import { attachGracefulShutdown, startListening } from "./server-lifecycle.ts";
import { createServer } from "./server.ts";
import { loadStartup, StartupError } from "./startup-config.ts";

// The Docker image starts the server with --image-defaults, which adds the
// image's defaults below .env, such as HTTPS on.
const imageDefaults = process.argv.includes("--image-defaults");

const configPath = process.env.CONFIGURATION_FOLDER_PATH ?? clientRoot;
let startup;
try {
  startup = loadStartup({
    processEnv: process.env,
    configPath,
    configJsonPath,
    imageDefaults,
  });
} catch (error) {
  if (error instanceof StartupError || error instanceof ConfigJsonError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
const { env } = startup;

// Libraries such as the AWS SDK read process.env, which a .env file has always been able to set.
dotenv.populate(process.env, startup.envFileValues);

const logger = createLogger(env);
if (startup.ignoredLinesNotice) {
  logger.info(startup.ignoredLinesNotice);
}
for (const line of startup.settingLines) {
  logger.info(line);
}
for (const line of startup.overrideWarnings) {
  logger.warn(line);
}

if (startup.httpsNotice) {
  logger.info(startup.httpsNotice);
}
if (startup.setUpCertificates) {
  try {
    prepareCertificates({
      certDir: certificateDir,
      host: startup.certificateHost,
      generate: generateCertificates,
      readCertificate: readCertificateSummary,
      logger,
    });
  } catch (error) {
    if (error instanceof CertificateError) {
      logger.fatal(error.message);
      process.exit(1);
    }
    throw error;
  }
}

let serverConfig;
try {
  serverConfig = resolveServerConfig(env);
} catch (error) {
  if (error instanceof ServerConfigError) {
    logger.fatal(error.message);
    process.exit(1);
  }
  throw error;
}

logStartupWarnings(serverConfig.startupWarnings, logger);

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
  defaultConnectionJson: startup.defaultConnectionJson,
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
logger.info("Hosting client side static files at: %s", staticFilesVirtualPath);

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
