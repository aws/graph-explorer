import { MAX_FETCH_TIMEOUT_MS } from "@graph-explorer/shared/constants";
import { z } from "zod";

import {
  resolveSettings,
  type SettingsDefinition,
  settingValues,
  type StartupSources,
} from "./startup-settings.ts";
import {
  type DefaultConnectionUrl,
  defaultConnectionUrlSetting,
} from "./url-settings.ts";

/** The Default Connection settings, with the types the server uses. IAM is a flag, or text passed through as given. */
export type DefaultConnectionSettings = {
  PUBLIC_OR_PROXY_ENDPOINT: DefaultConnectionUrl;
  GRAPH_TYPE: string;
  SERVICE_TYPE: string;
  USING_PROXY_SERVER: boolean;
  IAM: boolean | string;
  GRAPH_CONNECTION_URL: DefaultConnectionUrl;
  AWS_REGION: string;
  GRAPH_EXP_FETCH_REQUEST_TIMEOUT: number;
  GRAPH_EXP_NODE_EXPANSION_LIMIT: number;
};

function wholeNumberText(max: number, error: string) {
  return z
    .string()
    .regex(/^[0-9]+$/, { error })
    .transform(Number)
    .pipe(z.number().int().min(1, { error }).max(max, { error }));
}

const defaultConnectionDefinition: SettingsDefinition<DefaultConnectionSettings> =
  {
    text: {
      PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlSetting(
        "PUBLIC_OR_PROXY_ENDPOINT",
      ),
      GRAPH_TYPE: z.string(),
      SERVICE_TYPE: z.string(),
      // Any letter case, as configuration.mdx documents. Any other text makes a direct connection.
      USING_PROXY_SERVER: z
        .string()
        .transform(value => value.toLowerCase() === "true"),
      // true or false, in any letter case and around spaces, becomes a flag. Other text passes through as given, and the client rejects it.
      IAM: z.string().transform(value => {
        const text = value.trim().toLowerCase();
        return text === "true" ? true : text === "false" ? false : value;
      }),
      GRAPH_CONNECTION_URL: defaultConnectionUrlSetting("GRAPH_CONNECTION_URL"),
      AWS_REGION: z.string(),
      GRAPH_EXP_FETCH_REQUEST_TIMEOUT: wholeNumberText(
        MAX_FETCH_TIMEOUT_MS,
        `GRAPH_EXP_FETCH_REQUEST_TIMEOUT must be a whole number of milliseconds from 1 to ${MAX_FETCH_TIMEOUT_MS} (24 hours).`,
      ),
      GRAPH_EXP_NODE_EXPANSION_LIMIT: wholeNumberText(
        Number.MAX_SAFE_INTEGER,
        "GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0.",
      ),
    },
    fromConfigJson: configJson => configJson,
  };

/**
 * What `/defaultConnection` serves: the `connection` the settings sources
 * make, as JSON; `no-connection` when a source names a URL but the settings
 * together make no connection; or `not-configured` when no source names a
 * URL, so a `defaultConnection.json` in the configuration folder applies.
 */
export type DefaultConnection =
  | { kind: "connection"; json: string }
  | { kind: "no-connection" }
  | { kind: "not-configured" };

/**
 * The {@link DefaultConnection} that every settings source makes together.
 * Throws a {@link StartupError} for a value it can't use.
 */
export function loadDefaultConnection(
  sources: StartupSources,
): DefaultConnection {
  const settings = settingValues(
    resolveSettings(sources, defaultConnectionDefinition),
  );
  if (
    settings.GRAPH_CONNECTION_URL === undefined &&
    settings.PUBLIC_OR_PROXY_ENDPOINT === undefined
  ) {
    return { kind: "not-configured" };
  }
  const json = renderDefaultConnection(settings);
  return json === undefined
    ? { kind: "no-connection" }
    : { kind: "connection", json };
}

/**
 * The startup warnings a {@link DefaultConnection} gives, naming settings and
 * never their values. Settings make `no-connection` only when
 * USING_PROXY_SERVER is true and GRAPH_CONNECTION_URL is unset.
 */
export function defaultConnectionWarnings(
  defaultConnection: DefaultConnection,
): string[] {
  return defaultConnection.kind === "no-connection"
    ? [
        "There's no Default Connection, because USING_PROXY_SERVER is true but GRAPH_CONNECTION_URL isn't set. Set GRAPH_CONNECTION_URL, or set USING_PROXY_SERVER to false to connect directly to PUBLIC_OR_PROXY_ENDPOINT.",
      ]
    : [];
}

/**
 * Renders the Default Connection as JSON, or returns `undefined` when the
 * settings name no URL.
 *
 * A connection is proxied when USING_PROXY_SERVER is true, or when it is unset
 * and only GRAPH_CONNECTION_URL is set. Earlier versions treated an unset
 * USING_PROXY_SERVER as false, so an unset value with PUBLIC_OR_PROXY_ENDPOINT
 * stays direct. Like transformLegacyConnection() in configuration.ts, a direct
 * connection drops IAM, region, and service type because the browser sends its
 * requests and nothing would sign them.
 */
export function renderDefaultConnection({
  PUBLIC_OR_PROXY_ENDPOINT,
  GRAPH_TYPE,
  SERVICE_TYPE,
  USING_PROXY_SERVER,
  IAM,
  GRAPH_CONNECTION_URL,
  AWS_REGION,
  GRAPH_EXP_FETCH_REQUEST_TIMEOUT,
  GRAPH_EXP_NODE_EXPANSION_LIMIT,
}: Partial<DefaultConnectionSettings>): string | undefined {
  const isProxied =
    USING_PROXY_SERVER ??
    (GRAPH_CONNECTION_URL !== undefined &&
      PUBLIC_OR_PROXY_ENDPOINT === undefined);
  const url = isProxied
    ? GRAPH_CONNECTION_URL
    : (PUBLIC_OR_PROXY_ENDPOINT ?? GRAPH_CONNECTION_URL);
  if (url === undefined) {
    return undefined;
  }

  const graphType =
    GRAPH_TYPE ?? (SERVICE_TYPE === "neptune-graph" ? "openCypher" : undefined);

  // JSON.stringify leaves out the fields that are undefined.
  const connection = {
    GRAPH_EXP_CONNECTION_URL: url,
    GRAPH_EXP_GRAPH_TYPE: graphType,
    GRAPH_EXP_SERVICE_TYPE: isProxied
      ? (SERVICE_TYPE ?? "neptune-db")
      : undefined,
    GRAPH_EXP_IAM: isProxied ? (IAM ?? false) : undefined,
    GRAPH_EXP_AWS_REGION: isProxied ? (AWS_REGION ?? "") : undefined,
    GRAPH_EXP_USING_PROXY_SERVER: isProxied,
    GRAPH_EXP_FETCH_REQUEST_TIMEOUT,
    GRAPH_EXP_NODE_EXPANSION_LIMIT,
  };
  return JSON.stringify(connection);
}
