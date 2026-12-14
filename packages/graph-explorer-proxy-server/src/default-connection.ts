import { MAX_FETCH_TIMEOUT_MS } from "@graph-explorer/shared/constants";
import {
  isAwsRegionName,
  neptuneServiceTypeOptions,
  queryEngineOptions,
} from "@graph-explorer/shared/types";
import { z } from "zod";

import { alternatives } from "./config-json.ts";
import {
  configJsonOverrides,
  type LoadedSettings,
  placeOf,
  readSettings,
  type RefusedSetting,
  refusedSettingProblem,
  type ResolvedSettings,
  settingOrigins,
  type SettingsDefinition,
  settingValues,
  type StartupSources,
  unusableSettingsError,
} from "./startup-settings.ts";
import {
  canSignRequestsTo,
  type DefaultConnectionUrl,
  type DefaultConnectionUrlReading,
  defaultConnectionUrlReading,
  type DefaultConnectionUrlSetting,
  defaultConnectionUrlSettings,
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

type GraphTypeSetting = "GRAPH_TYPE" | "SERVICE_TYPE";

/** The Default Connection settings as the sources set them, before startup knows which URL the connection uses. */
type DefaultConnectionReadings = Omit<
  DefaultConnectionSettings,
  DefaultConnectionUrlSetting
> &
  Record<DefaultConnectionUrlSetting, DefaultConnectionUrlReading>;

function wholeNumberText(max: number, error: string) {
  return z
    .string()
    .regex(/^[0-9]+$/, { error })
    .transform(Number)
    .pipe(z.number().int().min(1, { error }).max(max, { error }));
}

const defaultConnectionDefinition: SettingsDefinition<DefaultConnectionReadings> =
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

/** The file in the configuration folder that `/defaultConnection` serves when no setting names a URL. */
export const defaultConnectionFileName = "defaultConnection.json";

/**
 * What `/defaultConnection` serves: the {@link ResolvedDefaultConnection}
 * when a source names a URL, or `not-configured` when none does, so a
 * `defaultConnection.json` in the configuration folder applies.
 */
export type DefaultConnection =
  | ResolvedDefaultConnection
  | { kind: "not-configured" };

/**
 * What settings that name a URL make: the `connection`, its `fields` as JSON,
 * with the settings its URL and query language came from; or `no-connection`
 * when the settings together make no connection.
 */
export type ResolvedDefaultConnection =
  | {
      kind: "connection";
      fields: DefaultConnectionFields;
      urlSetting: DefaultConnectionUrlSetting;
      /** GRAPH_TYPE, or SERVICE_TYPE when it picks the query language with GRAPH_TYPE unset, or `undefined` when neither does. */
      graphTypeSetting: GraphTypeSetting | undefined;
      checks: ConnectionChecks;
    }
  | { kind: "no-connection" };

/** What browsers and the proxy make of a connection's settings, which its startup warnings and the startup summary both read. */
export type ConnectionChecks = {
  /** Whether browsers know the query language, or there is none. They ignore a connection with one they don't know. */
  knownQueryLanguage: boolean;
  /** Whether browsers know the service, or there is none. They use neptune-db for one they don't know. */
  knownService: boolean;
  /** What IAM signing comes to for a proxied connection, or `undefined` for a direct one, which drops IAM. */
  iamSigning: IamSigning | undefined;
  region: RegionReading;
  /** Each setting a source sets that a direct connection drops, except a SERVICE_TYPE that picks the query language. None for a proxied connection. */
  ignoredForDirect: DirectlyIgnoredSetting[];
};

/**
 * IAM signing for a proxied connection: `off`; `on`; `not-a-flag` for IAM
 * text other than true or false, which makes browsers ignore the connection;
 * `no-region` for IAM on without AWS_REGION, so nothing signs; or `refused`
 * for IAM on with a region and a URL that isn't https://, so the proxy
 * refuses every query.
 */
export type IamSigning = "off" | "on" | "not-a-flag" | "no-region" | "refused";

/** AWS_REGION as the proxy gets it, without the spaces around it: `unset` when that leaves nothing, a region `name` such as us-east-1, or `other` text. */
export type RegionReading =
  | { kind: "unset" }
  | { kind: "name"; name: string }
  | { kind: "other" };

const directlyIgnoredSettings = ["SERVICE_TYPE", "IAM", "AWS_REGION"] as const;
type DirectlyIgnoredSetting = (typeof directlyIgnoredSettings)[number];

/** What `/defaultConnection` serves for a connection, before it becomes JSON. A field that is `undefined` is left out. */
export type DefaultConnectionFields = {
  GRAPH_EXP_CONNECTION_URL: DefaultConnectionUrl;
  GRAPH_EXP_GRAPH_TYPE: string | undefined;
  GRAPH_EXP_SERVICE_TYPE: string | undefined;
  GRAPH_EXP_IAM: boolean | string | undefined;
  GRAPH_EXP_AWS_REGION: string | undefined;
  GRAPH_EXP_USING_PROXY_SERVER: boolean;
  GRAPH_EXP_FETCH_REQUEST_TIMEOUT: number | undefined;
  GRAPH_EXP_NODE_EXPANSION_LIMIT: number | undefined;
};

/**
 * A {@link DefaultConnection}, the startup warnings it gives, which name
 * settings and never their values, and the reading each source sets, with
 * where each came from.
 */
export type LoadedDefaultConnection = LoadedSettings<
  Partial<DefaultConnectionReadings>
> & { defaultConnection: DefaultConnection; warnings: string[] };

/**
 * The {@link DefaultConnection} that every settings source makes together.
 * Throws a {@link StartupError} for a value it can't use, including a URL the
 * connection uses that its rule refuses. A refused URL the connection doesn't
 * use is dropped with a warning. Without a URL, the configuration folder's
 * `defaultConnection.json` applies, so a value it can't use only warns.
 */
export function loadDefaultConnection(
  sources: StartupSources,
): LoadedDefaultConnection {
  const { resolved, refused } = readSettings(
    sources,
    defaultConnectionDefinition,
  );
  const readings = settingValues(resolved);
  const loaded: LoadedSettings<Partial<DefaultConnectionReadings>> = {
    values: readings,
    origins: settingOrigins(resolved, defaultConnectionDefinition),
    overrides: configJsonOverrides(sources, defaultConnectionDefinition),
  };
  if (
    readings.GRAPH_CONNECTION_URL === undefined &&
    readings.PUBLIC_OR_PROXY_ENDPOINT === undefined
  ) {
    return {
      ...loaded,
      defaultConnection: { kind: "not-configured" },
      warnings: refused.map(ignoredWithoutUrlWarning),
    };
  }

  const used = usedUrlSetting(readings);
  const urls: Partial<
    Record<DefaultConnectionUrlSetting, DefaultConnectionUrl>
  > = {};
  const problems = refused.map(refusedSettingProblem);
  const warnings: string[] = [];
  for (const setting of defaultConnectionUrlSettings) {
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

  const defaultConnection = resolveDefaultConnection({
    ...readings,
    GRAPH_CONNECTION_URL: urls.GRAPH_CONNECTION_URL,
    PUBLIC_OR_PROXY_ENDPOINT: urls.PUBLIC_OR_PROXY_ENDPOINT,
  });
  return {
    ...loaded,
    defaultConnection,
    warnings: [...warnings, ...connectionWarnings(defaultConnection, resolved)],
  };
}

function ignoredWithoutUrlWarning({ key, source, problem }: RefusedSetting) {
  return `Graph Explorer ignores ${key}, set in ${placeOf(source)}, because no source sets GRAPH_CONNECTION_URL or PUBLIC_OR_PROXY_ENDPOINT. Fix or remove it, since it stops startup once one is set: ${problem}`;
}

/**
 * The startup warnings a {@link ResolvedDefaultConnection} gives, each naming
 * where its setting is set and never a value. Settings make `no-connection`
 * only when USING_PROXY_SERVER is true and GRAPH_CONNECTION_URL is unset.
 */
function connectionWarnings(
  defaultConnection: ResolvedDefaultConnection,
  resolved: ResolvedSettings<DefaultConnectionReadings>,
): string[] {
  function place(setting: keyof DefaultConnectionReadings) {
    const reading = resolved[setting];
    if (reading === undefined) {
      throw new Error(`A warning names ${setting}, which no source sets.`);
    }
    return placeOf(reading.source);
  }

  switch (defaultConnection.kind) {
    case "no-connection":
      return [
        `There's no Default Connection, because USING_PROXY_SERVER, set in ${place("USING_PROXY_SERVER")}, is true but GRAPH_CONNECTION_URL isn't set. Set GRAPH_CONNECTION_URL, or set USING_PROXY_SERVER to false to connect directly to PUBLIC_OR_PROXY_ENDPOINT.`,
      ];
    case "connection": {
      const { checks, urlSetting } = defaultConnection;
      const warnings: string[] = [];
      if (!checks.knownQueryLanguage) {
        warnings.push(
          `GRAPH_TYPE, set in ${place("GRAPH_TYPE")}, must be ${alternatives.format(queryEngineOptions)}, so browsers ignore the Default Connection.`,
        );
      }
      if (checks.iamSigning === "not-a-flag") {
        warnings.push(
          `IAM, set in ${place("IAM")}, must be true or false, so browsers ignore the Default Connection. Set IAM to true or false.`,
        );
      }
      if (
        defaultConnection.fields.GRAPH_EXP_IAM === true &&
        checks.region.kind !== "name"
      ) {
        const region =
          resolved.AWS_REGION === undefined
            ? "AWS_REGION isn't set"
            : `AWS_REGION, set in ${place("AWS_REGION")}, isn't a region name`;
        warnings.push(
          `IAM, set in ${place("IAM")}, is true but ${region}, so the proxy can't sign queries for the database. Set AWS_REGION to the database's region, such as us-east-1.`,
        );
      }
      if (checks.iamSigning === "refused") {
        warnings.push(
          `IAM signing needs an https:// ${urlSetting}, set in ${place(urlSetting)}, so the proxy refuses every query. Change it to https://, or set IAM to false.`,
        );
      }
      return warnings;
    }
  }
}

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
}): DefaultConnectionUrlSetting {
  return isProxied(settings) || settings.PUBLIC_OR_PROXY_ENDPOINT === undefined
    ? "GRAPH_CONNECTION_URL"
    : "PUBLIC_OR_PROXY_ENDPOINT";
}

/**
 * The {@link ResolvedDefaultConnection} the settings make, after the
 * fill-ins, or `no-connection` when they name no URL it connects to.
 *
 * Like transformLegacyConnection() in configuration.ts, a direct connection
 * drops IAM, region, and service type because the browser sends its requests
 * and nothing would sign them.
 */
export function resolveDefaultConnection(
  settings: Partial<DefaultConnectionSettings>,
): ResolvedDefaultConnection {
  const {
    GRAPH_TYPE,
    SERVICE_TYPE,
    IAM,
    AWS_REGION,
    GRAPH_EXP_FETCH_REQUEST_TIMEOUT,
    GRAPH_EXP_NODE_EXPANSION_LIMIT,
  } = settings;
  const proxied = isProxied(settings);
  const urlSetting = usedUrlSetting(settings);
  const url = settings[urlSetting];
  if (url === undefined) {
    return { kind: "no-connection" };
  }

  const [graphTypeSetting, graphType]: [
    GraphTypeSetting | undefined,
    string | undefined,
  ] =
    GRAPH_TYPE !== undefined
      ? ["GRAPH_TYPE", GRAPH_TYPE]
      : SERVICE_TYPE === "neptune-graph"
        ? ["SERVICE_TYPE", "openCypher"]
        : [undefined, undefined];

  const fields: DefaultConnectionFields = {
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
  const region = regionReading(fields.GRAPH_EXP_AWS_REGION);
  const checks: ConnectionChecks = {
    knownQueryLanguage: isUnsetOrOneOf(queryEngineOptions, graphType),
    knownService: isUnsetOrOneOf(
      neptuneServiceTypeOptions,
      fields.GRAPH_EXP_SERVICE_TYPE,
    ),
    iamSigning: iamSigning(fields.GRAPH_EXP_IAM, region, url),
    region,
    ignoredForDirect: proxied
      ? []
      : directlyIgnoredSettings.filter(
          key =>
            settings[key] !== undefined &&
            !(key === "SERVICE_TYPE" && graphTypeSetting === "SERVICE_TYPE"),
        ),
  };
  return { kind: "connection", fields, urlSetting, graphTypeSetting, checks };
}

function isUnsetOrOneOf(options: readonly string[], value: string | undefined) {
  return value === undefined || options.some(option => option === value);
}

/** The {@link RegionReading} of a region as the proxy gets it, in a request header that drops the spaces around it. */
function regionReading(region: string | undefined): RegionReading {
  const text = region?.trim();
  if (!text) {
    return { kind: "unset" };
  }
  return isAwsRegionName(text)
    ? { kind: "name", name: text }
    : { kind: "other" };
}

/** The {@link IamSigning} of a proxied connection's IAM, or `undefined` for a direct one. */
function iamSigning(
  iam: boolean | string | undefined,
  region: RegionReading,
  url: DefaultConnectionUrl,
): IamSigning | undefined {
  if (iam === undefined) {
    return undefined;
  }
  if (typeof iam === "string") {
    return "not-a-flag";
  }
  if (!iam) {
    return "off";
  }
  if (region.kind === "unset") {
    return "no-region";
  }
  return canSignRequestsTo(url) ? "on" : "refused";
}
