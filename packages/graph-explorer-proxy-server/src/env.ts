import { isIP } from "net";
import { z } from "zod";

import { ConfigJsonSchema } from "./config-json.ts";

/** Coerces a string to a boolean value in a case insensitive way. */
const BooleanStringSchema = z
  .string()
  .refine(s => s.toLowerCase() === "true" || s.toLowerCase() === "false", {
    message: 'Must be "true" or "false" (case-insensitive)',
  })
  .transform(s => s.toLowerCase() === "true");

const portMessage = "Must be a port number from 1 to 65535";

const PortSchema = z.coerce
  .number({ message: portMessage })
  .int({ message: portMessage })
  .min(1, { message: portMessage })
  .max(65535, { message: portMessage });

// Each server setting, decoded from the text an environment variable, .env,
// or .env.local holds.
const serverSettingsShape = {
  HOST: z.string(),
  PROXY_SERVER_LISTEN_ADDRESS: z.string().refine(value => isIP(value) !== 0, {
    message:
      "Must be an IP address such as 127.0.0.1 or ::. An empty value and a hostname are not accepted. Remove the variable to use the default.",
  }),
  // Only an exact `true` applies the preset, as the shell scripts read it.
  // Reading it any looser would refuse a server that has always run with HTTPS.
  NEPTUNE_NOTEBOOK: z.string().transform(value => value === "true"),
  PROXY_SERVER_HTTPS_CONNECTION: BooleanStringSchema,
  PROXY_SERVER_PORT: PortSchema,
  // Deprecated in favor of PROXY_SERVER_PORT. Their defaults depend on
  // HTTPS, so resolveServerConfig applies them, which lets it tell a set
  // value from a default one.
  PROXY_SERVER_HTTPS_PORT: z.coerce.number(),
  PROXY_SERVER_HTTP_PORT: z.coerce.number(),
  LOG_LEVEL: z.enum([
    "fatal",
    "error",
    "warn",
    "info",
    "debug",
    "trace",
    "silent",
  ]),
  LOG_STYLE: z.enum(["cloudwatch", "default"]),
  PROXY_SERVER_CORS_ORIGIN: z
    .string()
    .transform(value => value || undefined)
    .transform(value => value?.split(",").map(v => v.trim()))
    .pipe(
      z
        .array(
          z
            .httpUrl({
              message:
                "Must be an HTTP or HTTPS URL (e.g. https://example.com)",
            })
            .transform(value => new URL(value).origin),
        )
        .optional(),
    ),
  PROXY_SERVER_ALLOWED_DB_ORIGINS: z
    .string()
    .transform(value => value || undefined)
    .transform(value => value?.split(",").map(v => v.trim()))
    .pipe(
      z
        .array(
          z
            .url({
              protocol: /^https?$/,
              message:
                "Must be an HTTP or HTTPS URL (e.g. https://neptune:8182)",
            })
            .refine(
              value => {
                try {
                  const pathname = new URL(value).pathname;
                  return pathname === "/" || pathname === "";
                } catch {
                  return true;
                }
              },
              {
                message:
                  "Must be an origin only (scheme://host:port), paths are not supported",
              },
            )
            .transform(value => new URL(value).origin),
        )
        .transform(origins => new Set(origins))
        .optional(),
    ),
};

// Each Default Connection setting, decoded from the environment's text the
// way the shell scripts wrote it.
const connectionSettingsShape = {
  PUBLIC_OR_PROXY_ENDPOINT: z.string(),
  GRAPH_TYPE: z.string(),
  SERVICE_TYPE: z.string(),
  // Read without regard to case, as the shell scripts read it.
  USING_PROXY_SERVER: z
    .string()
    .transform(value => value.toLowerCase() === "true"),
  // Written into the Default Connection as it is, as the shell scripts wrote it.
  IAM: z.string(),
  GRAPH_CONNECTION_URL: z.string(),
  AWS_REGION: z.string(),
};

const ServerSettingsSchema = z.object(serverSettingsShape);
const ConnectionSettingsSchema = z.object(connectionSettingsShape);
const TextSettingsSchema = z
  .object({ ...serverSettingsShape, ...connectionSettingsShape })
  .partial();

export const serverSettingKeys = ServerSettingsSchema.keyof().options;
const connectionSettingKeys = ConnectionSettingsSchema.keyof().options;
export const settingKeys = [...serverSettingKeys, ...connectionSettingKeys];
type ServerSettingKey = (typeof serverSettingKeys)[number];
type ConnectionSettingKey = (typeof connectionSettingKeys)[number];
export type SettingKey = ServerSettingKey | ConnectionSettingKey;

/**
 * Every setting, with the one type the server uses. IAM is a flag from
 * config.json, and the environment's text as it is.
 */
export type Settings = z.output<typeof ServerSettingsSchema> &
  Omit<z.output<typeof ConnectionSettingsSchema>, "IAM"> & {
    IAM: boolean | string;
  };

/** The settings the Default Connection is built from. */
export type ConnectionSettings = Partial<Pick<Settings, ConnectionSettingKey>>;

/** The value each setting has when nothing sets it. */
export const settingDefaults = {
  HOST: "localhost",
  PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1",
  NEPTUNE_NOTEBOOK: false,
  PROXY_SERVER_HTTPS_CONNECTION: false,
  LOG_LEVEL: "info",
  LOG_STYLE: "default",
} as const satisfies Partial<Settings>;

/** The defaults `--image-defaults` adds between `.env` and {@link settingDefaults}. */
export const imageDefaultValues = {
  PROXY_SERVER_HTTPS_CONNECTION: true,
} as const satisfies Partial<Settings>;

/** The settings the server runs with. */
export type EnvironmentValues = Pick<Settings, keyof typeof settingDefaults> &
  Partial<
    Pick<Settings, Exclude<ServerSettingKey, keyof typeof settingDefaults>>
  >;

const configJsonKeys: ReadonlySet<string> = new Set(
  ConfigJsonSchema.keyof().options,
);

/** The settings one text source gives. */
export type DecodedSettings = {
  /** The keys the source sets, whether or not their values decode. */
  held: SettingKey[];
  values: Partial<Settings>;
  /** The problems of values their settings can't take, each with its key first in `path`. */
  issues: z.core.$ZodIssue[];
};

/**
 * Decodes the `keys` that `text` sets, each by its setting's text rules. An
 * empty value of a setting `config.json` can hold counts as unset, so it
 * hides nothing below it. A value its setting can't take goes into
 * `issues`, and the other keys still decode.
 */
export function decodeTextSettings(
  text: Record<string, string | undefined>,
  keys: readonly SettingKey[],
): DecodedSettings {
  const held: Record<string, string> = {};
  for (const key of keys) {
    const value = text[key];
    if (value === undefined || (value === "" && configJsonKeys.has(key))) {
      continue;
    }
    held[key] = value;
  }
  const heldKeys = keys.filter(key => key in held);

  const result = TextSettingsSchema.safeParse(held);
  if (result.success) {
    return { held: heldKeys, values: result.data, issues: [] };
  }

  const failedKeys = new Set(result.error.issues.map(issue => issue.path[0]));
  // The fields don't depend on each other, so the rest decode on their own.
  const values = TextSettingsSchema.parse(
    Object.fromEntries(
      Object.entries(held).filter(([key]) => !failedKeys.has(key)),
    ),
  );
  return { held: heldKeys, values, issues: result.error.issues };
}

const notebookHttpsConflictMessage =
  "NEPTUNE_NOTEBOOK and PROXY_SERVER_HTTPS_CONNECTION are both true. " +
  "The Neptune Notebook preset serves Graph Explorer over HTTP and does " +
  "not generate TLS certificates, so this combination cannot start. " +
  "To run under the notebook preset, set PROXY_SERVER_HTTPS_CONNECTION to " +
  "false, or remove it, where it is set to true: an -e flag, .env.local, " +
  "or config.json. An -e flag overrides the other two. To run with TLS, " +
  "set NEPTUNE_NOTEBOOK to false, or remove it, where it is set to true: " +
  "an -e flag or config.json. An -e flag overrides config.json. See " +
  "https://aws.github.io/graph-explorer/references/configuration/#precedence";

/**
 * The problem of the settings the server would run with, when the preset
 * meets HTTPS.
 */
export function notebookConflictIssues(
  env: EnvironmentValues,
): z.core.$ZodIssue[] {
  // The notebook preset serves over HTTP and never generates certificates,
  // so this pair can never start. Failing the parse names the real cause
  // before the server can blame the missing certificates. Refusing rather
  // than forcing HTTP off keeps an explicit TLS request from being dropped.
  if (!(env.NEPTUNE_NOTEBOOK && env.PROXY_SERVER_HTTPS_CONNECTION)) {
    return [];
  }
  return [
    {
      code: "custom",
      path: ["PROXY_SERVER_HTTPS_CONNECTION"],
      message: notebookHttpsConflictMessage,
      input: true,
    },
  ];
}

/** The text logged when the environment fails to parse. */
export function formatEnvironmentError(error: z.ZodError) {
  return `Failed to parse environment values\n${z.prettifyError(error)}`;
}
