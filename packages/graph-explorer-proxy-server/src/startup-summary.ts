import {
  neptuneServiceTypeOptions,
  queryEngineOptions,
} from "@graph-explorer/shared/types";

import type { ConfigJsonLocation } from "./config-json.ts";
import type { LoadedServerSettings } from "./env.ts";
import type { ServerConfig } from "./server-config.ts";
import type {
  DefaultConnectionUrl,
  DefaultConnectionUrlReading,
  Origin,
} from "./url-settings.ts";

import { alternatives } from "./config-json.ts";
import {
  type ConnectionChecks,
  defaultConnectionFileName,
  type LoadedDefaultConnection,
  type RegionReading,
} from "./default-connection.ts";
import { escapeEveryControlCharacter } from "./logging.ts";
import {
  type LoadedSettings,
  type SettingOrigin,
  settingSources,
} from "./startup-settings.ts";

/** Where a summary line's value came from: a setting's origin, its code default, the port's default for HTTPS on or off, or the query language's default for the service type. */
export type SummaryOrigin =
  | Exclude<SettingOrigin, "unset">
  | "default"
  | "HTTP default"
  | "HTTPS default"
  | "SERVICE_TYPE default";
/** One setting behind a summary line. */
export type SummarySource = {
  key: string;
  origin: SummaryOrigin;
  overridesConfigJson: boolean;
};
export type SummaryLine = {
  label: string;
  value: string;
  /** The settings behind the value, or none for a line no setting sets, which prints without a source. */
  sources: SummarySource[];
};
/** A line that lists settings by key, such as the ones that aren't set. */
export type KeyList = { label: string; keys: string[] };
/** A group's title, then its lines and key lists, or one line of text when it has no settings to list. */
export type SummaryGroup = { title: string } & (
  | { lines: SummaryLine[]; keyLists: KeyList[] }
  | { text: string }
);

type SummaryInput = {
  configFolder: { path: string; origin: "environment" | "default" };
  /** The `config.json` startup read, or where it looked when it read none. */
  configJson: ConfigJsonLocation;
  server: LoadedServerSettings;
  serverConfig: ServerConfig;
  connection: LoadedDefaultConnection;
  /** Whether the config folder has a `defaultConnection.json`, which `/defaultConnection` serves when no setting names a URL. */
  defaultConnectionFileExists: boolean;
};

/** What a setting adds to its group: a line, a key for the `Not set` line, or nothing. */
type Entry = SummaryLine | { notSet: string } | undefined;

const keyedOrigins = new Set<SummaryOrigin>(settingSources);

/** `url`'s origin and path, which leaves out any query string or fragment. */
export function loggableUrl(url: DefaultConnectionUrl): string {
  const { origin, pathname } = new URL(url);
  return pathname === "/" ? origin : origin + pathname;
}

/** An unused URL by {@link loggableUrl}, or fixed text for one its rule refused, which startup ignores with a warning. */
function unusedUrlText(reading: DefaultConnectionUrlReading): string {
  return typeof reading === "string"
    ? loggableUrl(reading)
    : "refused, so it's ignored (see the warning)";
}

/** `origins` as one comma-separated list. */
function originList(origins: Iterable<Origin> | undefined): string | undefined {
  return origins && [...origins].join(", ");
}

/** The startup log's settings summary, as one multi-line message. */
export function formatSummary(groups: SummaryGroup[]): string {
  return ["Startup settings", ...groups.map(groupText)].join("\n\n");
}

/** The startup log's summary of each setting's value and where it came from, grouped into the server and the Default Connection. Logs each URL by {@link loggableUrl}. */
export function startupSettingsSummary(input: SummaryInput): string {
  return formatSummary([serverGroup(input), connectionGroup(input)]);
}

function groupText(group: SummaryGroup): string {
  const body =
    "text" in group
      ? [group.text]
      : [
          ...group.lines.map(({ label, value, sources }) => {
            const text = `${label}: ${escapeEveryControlCharacter(value)}`;
            return sources.length === 0
              ? text
              : `${text}  (${sourceText(sources)})`;
          }),
          ...group.keyLists
            .filter(({ keys }) => keys.length > 0)
            .map(({ label, keys }) => `${label}: ${keys.join(", ")}`),
        ];
  return [group.title, ...body.map(text => `  ${text}`)].join("\n");
}

/** Each run of keys with the same origin and override, after its source word and any `overrides config.json`. A default's source word has no keys. */
function sourceText(sources: SummarySource[]): string {
  const parts: string[] = [];
  let previous: SummarySource | undefined;
  for (const current of sources) {
    const { key, origin, overridesConfigJson } = current;
    if (
      origin !== previous?.origin ||
      overridesConfigJson !== previous.overridesConfigJson
    ) {
      parts.push(
        origin === "notebook preset" ? "Neptune Notebook preset" : origin,
      );
      if (overridesConfigJson) {
        parts.push("overrides config.json");
      }
    }
    previous = current;
    if (keyedOrigins.has(origin)) {
      parts.push(key);
    }
  }
  return parts.join(", ");
}

/** Where `key` in `loaded` came from. */
function sourceOf<S>(
  { origins, overrides }: LoadedSettings<S>,
  key: keyof S & string,
): SummarySource {
  const origin = origins[key];
  return {
    key,
    origin: origin === "unset" ? "default" : origin,
    overridesConfigJson: origin === "environment" && overrides.includes(key),
  };
}

/** A line for a value, or nothing when it has none. */
function line(
  label: string,
  value: string | undefined,
  ...sources: SummarySource[]
): Entry {
  return value === undefined ? undefined : { label, value, sources };
}

/** A line for a value, or its setting's key on the `Not set` line when it has none. */
function lineOrNotSet(
  label: string,
  value: string | undefined,
  from: SummarySource,
): Entry {
  return value === undefined ? { notSet: from.key } : line(label, value, from);
}

/** The group's lines, then its `keyLists`, then a `Not set` line for its unset keys. */
function group(
  title: string,
  entries: Entry[],
  keyLists: KeyList[],
): SummaryGroup {
  const lines: SummaryLine[] = [];
  const notSet: string[] = [];
  for (const entry of entries) {
    if (entry === undefined) {
      continue;
    }
    if ("notSet" in entry) {
      notSet.push(entry.notSet);
    } else {
      lines.push(entry);
    }
  }
  return {
    title,
    lines,
    keyLists: [...keyLists, { label: "Not set", keys: notSet }],
  };
}

function onOff(value: boolean) {
  return value ? "on" : "off";
}

function yesNo(value: boolean) {
  return value ? "yes" : "no";
}

/** The query language, or why browsers ignore the connection for one they don't know, which leaves the text out. */
function queryLanguage(
  graphType: string | undefined,
  { knownQueryLanguage }: ConnectionChecks,
): string | undefined {
  return knownQueryLanguage
    ? graphType
    : `not ${alternatives.format(queryEngineOptions)}, so browsers ignore this connection`;
}

/** The service, or the one browsers use in place of one they don't know, which leaves the text out. */
function service(
  serviceType: string | undefined,
  { knownService }: ConnectionChecks,
): string | undefined {
  return knownService
    ? serviceType
    : `neptune-db, since the setting isn't ${alternatives.format(neptuneServiceTypeOptions)}`;
}

/** The region's name, fixed text for other text, which leaves it out, or `undefined` when it's unset. */
function regionText(region: RegionReading): string | undefined {
  switch (region.kind) {
    case "unset":
      return undefined;
    case "name":
      return region.name;
    case "other":
      return "not a region name";
  }
}

/** Whether IAM signing is on, with the region, or why it signs nothing, the proxy refuses its queries, or browsers ignore the connection. */
function iamSigningText({
  iamSigning,
  region,
}: ConnectionChecks): string | undefined {
  function withRegion(onOrOff: "on" | "off") {
    return [onOrOff, regionText(region)]
      .filter(part => part !== undefined)
      .join(", ");
  }

  switch (iamSigning) {
    case undefined:
      return undefined;
    case "not-a-flag":
      return "not true or false, so browsers ignore this connection";
    case "no-region":
      return "off, AWS_REGION isn't set";
    case "refused":
      return `${withRegion("on")}, but the proxy refuses its queries, since the URL isn't https://`;
    case "off":
    case "on":
      return withRegion(iamSigning);
  }
}

/** The `config.json` startup read, or every path it looked at. */
function configJsonText(configJson: ConfigJsonLocation): string {
  return configJson.found
    ? configJson.path
    : `none found at ${configJson.searched.join(" or ")}`;
}

function serverGroup({
  configFolder,
  configJson,
  server,
  serverConfig: { port, portSetting, useHttps },
}: SummaryInput): SummaryGroup {
  const { values } = server;
  return group(
    "Server",
    [
      line(
        "Listen address",
        values.PROXY_SERVER_LISTEN_ADDRESS,
        sourceOf(server, "PROXY_SERVER_LISTEN_ADDRESS"),
      ),
      lineOrNotSet("Host", values.HOST, sourceOf(server, "HOST")),
      line(
        "HTTPS",
        onOff(values.PROXY_SERVER_HTTPS_CONNECTION),
        sourceOf(server, "PROXY_SERVER_HTTPS_CONNECTION"),
      ),
      line(
        "Port",
        // The system picks a free port for 0 when the server starts listening.
        port === 0 ? "assigned when listening" : String(port),
        portSetting === undefined
          ? {
              key: "PROXY_SERVER_PORT",
              origin: useHttps ? "HTTPS default" : "HTTP default",
              overridesConfigJson: false,
            }
          : sourceOf(server, portSetting),
      ),
      line(
        "HTTPS port (deprecated)",
        values.PROXY_SERVER_HTTPS_PORT?.toString(),
        sourceOf(server, "PROXY_SERVER_HTTPS_PORT"),
      ),
      line(
        "HTTP port (deprecated)",
        values.PROXY_SERVER_HTTP_PORT?.toString(),
        sourceOf(server, "PROXY_SERVER_HTTP_PORT"),
      ),
      line("Log level", values.LOG_LEVEL, sourceOf(server, "LOG_LEVEL")),
      line("Log style", values.LOG_STYLE, sourceOf(server, "LOG_STYLE")),
      line("Config folder", configFolder.path, {
        key: "CONFIGURATION_FOLDER_PATH",
        origin: configFolder.origin,
        overridesConfigJson: false,
      }),
      line("Config file", configJsonText(configJson)),
      lineOrNotSet(
        "CORS origins",
        originList(values.PROXY_SERVER_CORS_ORIGIN),
        sourceOf(server, "PROXY_SERVER_CORS_ORIGIN"),
      ),
      lineOrNotSet(
        "Allowed database origins",
        originList(values.PROXY_SERVER_ALLOWED_DB_ORIGINS),
        sourceOf(server, "PROXY_SERVER_ALLOWED_DB_ORIGINS"),
      ),
      line(
        "Neptune Notebook preset",
        values.NEPTUNE_NOTEBOOK ? "on" : undefined,
        sourceOf(server, "NEPTUNE_NOTEBOOK"),
      ),
    ],
    [],
  );
}

function connectionGroup({
  connection: loaded,
  defaultConnectionFileExists,
}: SummaryInput): SummaryGroup {
  const { defaultConnection: connection, values, origins } = loaded;
  const title = "Default Connection";
  if (connection.kind !== "connection") {
    return {
      title,
      text:
        connection.kind === "not-configured" && defaultConnectionFileExists
          ? `From ${defaultConnectionFileName} in the config folder`
          : "None",
    };
  }
  const serviceTypeDefault: SummarySource = {
    key: "GRAPH_TYPE",
    origin: "SERVICE_TYPE default",
    overridesConfigJson: false,
  };
  const { fields, urlSetting, graphTypeSetting, checks } = connection;
  const unusedUrlSetting =
    urlSetting === "GRAPH_CONNECTION_URL"
      ? "PUBLIC_OR_PROXY_ENDPOINT"
      : "GRAPH_CONNECTION_URL";
  const unusedUrl = values[unusedUrlSetting];
  return group(
    title,
    [
      line(
        "URL",
        loggableUrl(fields.GRAPH_EXP_CONNECTION_URL),
        sourceOf(loaded, urlSetting),
      ),
      line(
        "Unused URL",
        unusedUrl === undefined ? undefined : unusedUrlText(unusedUrl),
        sourceOf(loaded, unusedUrlSetting),
      ),
      line(
        "Ignored file",
        defaultConnectionFileExists
          ? `${defaultConnectionFileName} in the config folder`
          : undefined,
        sourceOf(loaded, urlSetting),
      ),
      graphTypeSetting === undefined
        ? { notSet: "GRAPH_TYPE" }
        : line(
            "Query language",
            queryLanguage(fields.GRAPH_EXP_GRAPH_TYPE, checks),
            ...(graphTypeSetting === "GRAPH_TYPE"
              ? [sourceOf(loaded, "GRAPH_TYPE")]
              : [serviceTypeDefault, sourceOf(loaded, "SERVICE_TYPE")]),
          ),
      line(
        "Service",
        service(fields.GRAPH_EXP_SERVICE_TYPE, checks),
        sourceOf(loaded, "SERVICE_TYPE"),
      ),
      line(
        "Through proxy",
        yesNo(fields.GRAPH_EXP_USING_PROXY_SERVER),
        sourceOf(loaded, "USING_PROXY_SERVER"),
      ),
      line(
        "IAM signing",
        iamSigningText(checks),
        sourceOf(loaded, "IAM"),
        ...(origins.AWS_REGION === "unset"
          ? []
          : [sourceOf(loaded, "AWS_REGION")]),
      ),
      lineOrNotSet(
        "Request timeout",
        fields.GRAPH_EXP_FETCH_REQUEST_TIMEOUT === undefined
          ? undefined
          : `${fields.GRAPH_EXP_FETCH_REQUEST_TIMEOUT} ms`,
        sourceOf(loaded, "GRAPH_EXP_FETCH_REQUEST_TIMEOUT"),
      ),
      lineOrNotSet(
        "Expansion limit",
        fields.GRAPH_EXP_NODE_EXPANSION_LIMIT?.toString(),
        sourceOf(loaded, "GRAPH_EXP_NODE_EXPANSION_LIMIT"),
      ),
    ],
    fields.GRAPH_EXP_USING_PROXY_SERVER
      ? []
      : [
          {
            label: "Ignored for a direct connection",
            keys: checks.ignoredForDirect,
          },
        ],
  );
}
