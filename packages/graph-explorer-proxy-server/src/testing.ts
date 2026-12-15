import type { Request } from "express";

import type { EnvironmentValues } from "./env.ts";
import type { StartupSources } from "./startup-settings.ts";

import { createLogger } from "./logging.ts";
import {
  allowedDbOriginsSetting,
  corsOriginSetting,
  type DefaultConnectionUrl,
  defaultConnectionUrlSetting,
  type Origin,
} from "./url-settings.ts";

/**
 * Builds a complete {@link EnvironmentValues} for tests, so a new schema field
 * only has to be defaulted here rather than at every call site.
 */
export function createTestEnvironment(
  overrides: Partial<EnvironmentValues> = {},
): EnvironmentValues {
  return {
    PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1",
    NEPTUNE_NOTEBOOK: false,
    PROXY_SERVER_HTTPS_CONNECTION: false,
    LOG_LEVEL: "silent",
    LOG_STYLE: "default",
    ...overrides,
  };
}

/** Builds {@link StartupSources} for tests, with every source empty unless overridden. */
export function createStartupSources(
  overrides: Partial<StartupSources> = {},
): StartupSources {
  return {
    environment: {},
    dotEnvLocal: {},
    configJson: undefined,
    refusedUrlsMatchingEnvironment: new Set(),
    dotEnv: {},
    ignoredDotEnvLines: [],
    ...overrides,
  };
}

/** The origins `PROXY_SERVER_CORS_ORIGIN=text` makes, for tests that need branded origins. */
export function corsOriginsOf(text: string): Origin[] {
  const origins = corsOriginSetting.parse(text);
  if (origins === undefined) {
    throw new Error("Expected at least one origin");
  }
  return origins;
}

/** The origins `PROXY_SERVER_ALLOWED_DB_ORIGINS=text` makes, for tests that need branded origins. */
export function allowedDbOriginsOf(text: string): ReadonlySet<Origin> {
  const origins = allowedDbOriginsSetting.parse(text);
  if (origins === undefined) {
    throw new Error("Expected at least one origin");
  }
  return origins;
}

/** The Default Connection URL `GRAPH_CONNECTION_URL=text` makes, for tests that need a branded URL. */
export function defaultConnectionUrlOf(text: string): DefaultConnectionUrl {
  return defaultConnectionUrlSetting("GRAPH_CONNECTION_URL").parse(text);
}

/** The error `run` throws. */
export function catchError(run: () => unknown) {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error("Expected an error to be thrown");
}

/**
 * Builds an Express {@link Request} carrying the fields the logging and error
 * handling middleware read. Each request gets its own silent logger, so a test
 * can spy on `request.app.locals.logger` without leaking onto other tests.
 */
export function createMockRequest(overrides: Partial<Request> = {}) {
  return {
    method: "GET",
    path: "/test",
    headers: {},
    app: {
      locals: {
        logger: createLogger(createTestEnvironment()),
      },
    },
    ...overrides,
  } as unknown as Request;
}

/**
 * The exact bytes earlier versions appended to `.env` at each start, for tests that need an `.env` an upgrading operator has.
 */
export function legacyStartupBlock({
  neptuneNotebook,
  port,
  logStyle,
  https,
  graphExpHttps,
}: {
  neptuneNotebook: string;
  port?: "PROXY_SERVER_PORT" | "PROXY_SERVER_HTTP_PORT";
  logStyle?: true;
  https: string;
  graphExpHttps: string;
}) {
  return [
    `\nNEPTUNE_NOTEBOOK=${neptuneNotebook}\n`,
    port ? `\n${port}=9250\n` : "",
    logStyle ? "\nLOG_STYLE=cloudwatch\n" : "",
    `\nPROXY_SERVER_HTTPS_CONNECTION=${https}\n`,
    `\nGRAPH_EXP_HTTPS_CONNECTION=${graphExpHttps}\n`,
  ].join("");
}

/** `text` without its blank lines, as an operator who tidied `.env` leaves it. */
export function withoutBlankLines(text: string) {
  return text
    .split("\n")
    .filter(line => line.trim() !== "")
    .map(line => `${line}\n`)
    .join("");
}
