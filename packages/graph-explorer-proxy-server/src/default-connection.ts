import { MAX_FETCH_TIMEOUT_MS } from "@graph-explorer/shared/constants";
import { z } from "zod";

import {
  placeOf,
  resolveSettings,
  type SettingsDefinition,
  settingValues,
  type StartupSources,
  unusableSettingsError,
} from "./startup-settings.ts";
import {
  type DefaultConnectionUrl,
  type DefaultConnectionUrlReading,
  defaultConnectionUrlReading,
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

type UrlSetting = "GRAPH_CONNECTION_URL" | "PUBLIC_OR_PROXY_ENDPOINT";

/** The Default Connection settings as the sources set them, before startup knows which URL the connection uses. */
type DefaultConnectionReadings = Omit<DefaultConnectionSettings, UrlSetting> &
  Record<UrlSetting, DefaultConnectionUrlReading>;

function wholeNumberText(max: number, error: string) {
  return z
    .string()
    .regex(/^[0-9]+$/, { error })
    .transform(Number)
    .pipe(z.number().int().min(1, { error }).max(max, { error }));
}

export const defaultConnectionDefinition: SettingsDefinition<DefaultConnectionReadings> =
  {
    text: {
      PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlReading(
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
      GRAPH_CONNECTION_URL: defaultConnectionUrlReading("GRAPH_CONNECTION_URL"),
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

/** A {@link DefaultConnection}, and the startup warnings it gives, which name settings and never their values. */
export type LoadedDefaultConnection = {
  defaultConnection: DefaultConnection;
  warnings: string[];
};

/**
 * The {@link DefaultConnection} that every settings source makes together.
 * Throws a {@link StartupError} for a value it can't use, including a URL the
 * connection uses that its rule refuses. A refused URL the connection doesn't
 * use is dropped with a warning.
 */
export function loadDefaultConnection(
  sources: StartupSources,
): LoadedDefaultConnection {
  const resolved = resolveSettings(sources, defaultConnectionDefinition);
  const readings = settingValues(resolved);
  if (
    readings.GRAPH_CONNECTION_URL === undefined &&
    readings.PUBLIC_OR_PROXY_ENDPOINT === undefined
  ) {
    return { defaultConnection: { kind: "not-configured" }, warnings: [] };
  }

  const used = usedUrlSetting(readings);
  const urls: Partial<Record<UrlSetting, DefaultConnectionUrl>> = {};
  const problems: string[] = [];
  const warnings: string[] = [];
  for (const setting of urlSettings) {
    const reading = resolved[setting];
    if (reading === undefined) {
      continue;
    }
    const place = placeOf(reading.source);
    if (typeof reading.value === "string") {
      urls[setting] = reading.value;
    } else if (setting === used) {
      problems.push(`- ${reading.value.refused} It's set in ${place}.`);
    } else {
      warnings.push(
        `Graph Explorer ignores ${setting}, set in ${place}, because the Default Connection doesn't use it. Fix or remove it, since it stops startup once it's used: ${reading.value.refused}`,
      );
    }
  }
  if (problems.length > 0) {
    throw unusableSettingsError(problems);
  }

  const json = renderDefaultConnection({
    ...readings,
    GRAPH_CONNECTION_URL: urls.GRAPH_CONNECTION_URL,
    PUBLIC_OR_PROXY_ENDPOINT: urls.PUBLIC_OR_PROXY_ENDPOINT,
  });
  return json === undefined
    ? {
        defaultConnection: { kind: "no-connection" },
        warnings: [
          ...warnings,
          "There's no Default Connection, because USING_PROXY_SERVER is true but GRAPH_CONNECTION_URL isn't set. Set GRAPH_CONNECTION_URL, or set USING_PROXY_SERVER to false to connect directly to PUBLIC_OR_PROXY_ENDPOINT.",
        ],
      }
    : { defaultConnection: { kind: "connection", json }, warnings };
}

const urlSettings: readonly UrlSetting[] = [
  "GRAPH_CONNECTION_URL",
  "PUBLIC_OR_PROXY_ENDPOINT",
];

/**
 * Whether the Default Connection goes through the proxy server: when
 * USING_PROXY_SERVER is true, or when it is unset and only
 * GRAPH_CONNECTION_URL is set. Earlier versions treated an unset
 * USING_PROXY_SERVER as false, so an unset value with PUBLIC_OR_PROXY_ENDPOINT
 * stays direct.
 */
function isProxied(settings: {
  USING_PROXY_SERVER?: boolean;
  GRAPH_CONNECTION_URL?: unknown;
  PUBLIC_OR_PROXY_ENDPOINT?: unknown;
}) {
  return (
    settings.USING_PROXY_SERVER ??
    (settings.GRAPH_CONNECTION_URL !== undefined &&
      settings.PUBLIC_OR_PROXY_ENDPOINT === undefined)
  );
}

/** The URL setting the Default Connection connects to, by which settings are set. */
function usedUrlSetting(settings: {
  USING_PROXY_SERVER?: boolean;
  GRAPH_CONNECTION_URL?: unknown;
  PUBLIC_OR_PROXY_ENDPOINT?: unknown;
}): UrlSetting {
  return isProxied(settings) || settings.PUBLIC_OR_PROXY_ENDPOINT === undefined
    ? "GRAPH_CONNECTION_URL"
    : "PUBLIC_OR_PROXY_ENDPOINT";
}

/**
 * Renders the Default Connection as JSON, or returns `undefined` when the
 * settings name no URL it connects to.
 *
 * Like transformLegacyConnection() in configuration.ts, a direct connection
 * drops IAM, region, and service type because the browser sends its requests
 * and nothing would sign them.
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
  const urls = { GRAPH_CONNECTION_URL, PUBLIC_OR_PROXY_ENDPOINT };
  const proxied = isProxied({ USING_PROXY_SERVER, ...urls });
  const url = urls[usedUrlSetting({ USING_PROXY_SERVER, ...urls })];
  if (url === undefined) {
    return undefined;
  }

  const graphType =
    GRAPH_TYPE ?? (SERVICE_TYPE === "neptune-graph" ? "openCypher" : undefined);

  // JSON.stringify leaves out the fields that are undefined.
  const connection = {
    GRAPH_EXP_CONNECTION_URL: url,
    GRAPH_EXP_GRAPH_TYPE: graphType,
    GRAPH_EXP_SERVICE_TYPE: proxied
      ? (SERVICE_TYPE ?? "neptune-db")
      : undefined,
    GRAPH_EXP_IAM: proxied ? (IAM ?? false) : undefined,
    GRAPH_EXP_AWS_REGION: proxied ? (AWS_REGION ?? "") : undefined,
    GRAPH_EXP_USING_PROXY_SERVER: proxied,
    GRAPH_EXP_FETCH_REQUEST_TIMEOUT,
    GRAPH_EXP_NODE_EXPANSION_LIMIT,
  };
  return JSON.stringify(connection);
}
