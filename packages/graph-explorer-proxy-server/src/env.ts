import { isIP } from "net";
import { z } from "zod";

import { oneOf } from "./config-json.ts";
import { StartupError } from "./startup-error.ts";
import {
  placeOf,
  resolveSettings,
  type SettingSource,
  type SettingsDefinition,
  settingValues,
  type StartupSources,
} from "./startup-settings.ts";

const logLevels = [
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
] as const;
const logStyles = ["cloudwatch", "default"] as const;

/** The server settings every source can set. */
type ServerSettings = {
  HOST: string;
  PROXY_SERVER_LISTEN_ADDRESS: string;
  PROXY_SERVER_HTTPS_CONNECTION: boolean;
  PROXY_SERVER_PORT: number;
  PROXY_SERVER_HTTPS_PORT: number;
  PROXY_SERVER_HTTP_PORT: number;
  LOG_LEVEL: (typeof logLevels)[number];
  LOG_STYLE: (typeof logStyles)[number];
  PROXY_SERVER_CORS_ORIGIN: string[] | undefined;
  PROXY_SERVER_ALLOWED_DB_ORIGINS: Set<string> | undefined;
};

// The deprecated PROXY_SERVER_HTTPS_PORT and PROXY_SERVER_HTTP_PORT have
// defaults that depend on HTTPS, so resolveServerConfig applies them, which
// lets it tell a set value from a default one.
type UnsetByDefault =
  | "HOST"
  | "PROXY_SERVER_PORT"
  | "PROXY_SERVER_HTTPS_PORT"
  | "PROXY_SERVER_HTTP_PORT"
  | "PROXY_SERVER_CORS_ORIGIN"
  | "PROXY_SERVER_ALLOWED_DB_ORIGINS";

/** The settings the server starts with, after every source and default. */
export type EnvironmentValues = Omit<ServerSettings, UnsetByDefault> &
  Partial<Pick<ServerSettings, UnsetByDefault>> & {
    NEPTUNE_NOTEBOOK: boolean;
  };

const portError = "PROXY_SERVER_PORT must be a port number from 1 to 65535.";

/** Any number, as loose as the deprecated port settings have always been. */
function deprecatedPort(setting: string) {
  return z.coerce.number<string>({ error: `${setting} must be a number.` });
}

/** A list of origins separated by commas, where an empty value is unset. */
function originList<T>(item: z.ZodType<T, string>) {
  return z
    .string()
    .transform(value => value || undefined)
    .transform(value => value?.split(",").map(origin => origin.trim()))
    .pipe(z.array(item).optional());
}

const serverSettingsDefinition: SettingsDefinition<ServerSettings> = {
  text: {
    HOST: z.string(),
    PROXY_SERVER_LISTEN_ADDRESS: z.string().refine(value => isIP(value) !== 0, {
      error:
        "PROXY_SERVER_LISTEN_ADDRESS must be an IP address such as 127.0.0.1 or ::. An empty value and a hostname are not accepted. Remove the setting to use the default.",
    }),
    PROXY_SERVER_HTTPS_CONNECTION: z
      .string()
      .refine(value => ["true", "false"].includes(value.toLowerCase()), {
        error:
          'PROXY_SERVER_HTTPS_CONNECTION must be "true" or "false", in any letter case.',
      })
      .transform(value => value.toLowerCase() === "true"),
    PROXY_SERVER_PORT: z.coerce
      .number<string>({ error: portError })
      .int({ error: portError })
      .min(1, { error: portError })
      .max(65535, { error: portError }),
    PROXY_SERVER_HTTPS_PORT: deprecatedPort("PROXY_SERVER_HTTPS_PORT"),
    PROXY_SERVER_HTTP_PORT: deprecatedPort("PROXY_SERVER_HTTP_PORT"),
    LOG_LEVEL: oneOf("LOG_LEVEL", logLevels),
    LOG_STYLE: oneOf("LOG_STYLE", logStyles),
    PROXY_SERVER_CORS_ORIGIN: originList(
      z
        .url({
          protocol: /^https?$/,
          error:
            "PROXY_SERVER_CORS_ORIGIN must be HTTP or HTTPS URLs separated by commas, such as https://example.com.",
        })
        .transform(value => new URL(value).origin),
    ),
    PROXY_SERVER_ALLOWED_DB_ORIGINS: originList(
      z
        .url({
          protocol: /^https?$/,
          error:
            "PROXY_SERVER_ALLOWED_DB_ORIGINS must be HTTP or HTTPS URLs separated by commas, such as https://neptune:8182.",
        })
        .refine(
          value => {
            // Zod runs this check after a failed URL check too, and that
            // value's own message already says what is wrong.
            if (!URL.canParse(value)) {
              return true;
            }
            const { pathname } = new URL(value);
            return pathname === "/" || pathname === "";
          },
          {
            error:
              "PROXY_SERVER_ALLOWED_DB_ORIGINS must be origins only, such as https://neptune:8182, without a path.",
          },
        )
        .transform(value => new URL(value).origin),
    ).transform(origins => origins && new Set(origins)),
  },
  fromConfigJson: configJson => ({
    HOST: configJson.HOST,
    PROXY_SERVER_HTTPS_CONNECTION: configJson.PROXY_SERVER_HTTPS_CONNECTION,
  }),
};

function notebookConflictMessage(source: SettingSource) {
  return `Graph Explorer can't start, because NEPTUNE_NOTEBOOK and PROXY_SERVER_HTTPS_CONNECTION are both true. The Neptune Notebook preset serves Graph Explorer over HTTP and doesn't generate TLS certificates. PROXY_SERVER_HTTPS_CONNECTION is set in ${placeOf(source)}. Set it to false or remove it to run under the notebook preset, or set NEPTUNE_NOTEBOOK to false to run with TLS.`;
}

/**
 * The settings every source makes together, then the Neptune Notebook preset
 * for what is still unset, then the image defaults, then the defaults. Throws
 * a {@link StartupError} for a value it can't use, or for the preset with
 * HTTPS on.
 */
export function loadServerSettings(
  sources: StartupSources,
  { useImageDefaults }: { useImageDefaults: boolean },
): EnvironmentValues {
  const resolved = resolveSettings(sources, serverSettingsDefinition);
  // Only the environment applies the preset, and only an exact "true", as 3.3 did.
  const notebook = sources.environment.NEPTUNE_NOTEBOOK === "true";
  // The preset serves over HTTP and never generates certificates, so this pair
  // can never start. Refusing rather than forcing HTTP off keeps an explicit
  // TLS request from being dropped.
  const https = resolved.PROXY_SERVER_HTTPS_CONNECTION;
  if (notebook && https?.value === true) {
    throw new StartupError(notebookConflictMessage(https.source));
  }

  const settings = settingValues(resolved);
  return {
    HOST: settings.HOST,
    NEPTUNE_NOTEBOOK: notebook,
    // A published port needs every interface inside the container.
    PROXY_SERVER_LISTEN_ADDRESS:
      settings.PROXY_SERVER_LISTEN_ADDRESS ??
      (useImageDefaults ? "::" : "127.0.0.1"),
    PROXY_SERVER_HTTPS_CONNECTION:
      settings.PROXY_SERVER_HTTPS_CONNECTION ??
      (notebook ? false : useImageDefaults),
    // The preset fills the port only when neither PROXY_SERVER_PORT nor
    // PROXY_SERVER_HTTP_PORT is set, and fills PROXY_SERVER_PORT so the
    // deprecated variable's warning doesn't fire.
    PROXY_SERVER_PORT:
      settings.PROXY_SERVER_PORT ??
      (notebook && settings.PROXY_SERVER_HTTP_PORT === undefined
        ? 9250
        : undefined),
    PROXY_SERVER_HTTPS_PORT: settings.PROXY_SERVER_HTTPS_PORT,
    PROXY_SERVER_HTTP_PORT: settings.PROXY_SERVER_HTTP_PORT,
    LOG_LEVEL: settings.LOG_LEVEL ?? "info",
    LOG_STYLE: settings.LOG_STYLE ?? (notebook ? "cloudwatch" : "default"),
    PROXY_SERVER_CORS_ORIGIN: settings.PROXY_SERVER_CORS_ORIGIN,
    PROXY_SERVER_ALLOWED_DB_ORIGINS: settings.PROXY_SERVER_ALLOWED_DB_ORIGINS,
  };
}

/** A startup warning for each `NEPTUNE_NOTEBOOK=true` in `.env.local` or `.env` the environment doesn't already set, since only the environment sets it. */
export function ignoredNotebookWarnings(sources: StartupSources): string[] {
  if (sources.environment.NEPTUNE_NOTEBOOK === "true") {
    return [];
  }
  const files = [
    [".env.local", sources.dotEnvLocal],
    [".env", sources.dotEnv],
  ] as const;
  return files
    .filter(([, values]) => values.NEPTUNE_NOTEBOOK === "true")
    .map(
      ([file]) =>
        `NEPTUNE_NOTEBOOK in ${file} is ignored. Set NEPTUNE_NOTEBOOK in the environment instead, such as --env NEPTUNE_NOTEBOOK=true with docker run.`,
    );
}
