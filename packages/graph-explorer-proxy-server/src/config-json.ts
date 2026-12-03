import { MAX_FETCH_TIMEOUT_MS } from "@graph-explorer/shared/constants";
import fs from "fs";
import { z } from "zod";

import { isMissingFileError } from "./paths.ts";

/** The `config.json` can't be read, which stops startup. The message names the file. */
export class ConfigJsonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigJsonError";
  }
}

/** The settings in `config.json` that the startup reads, in the order the docs list them. */
export const configJsonKeys = [
  "PUBLIC_OR_PROXY_ENDPOINT",
  "GRAPH_TYPE",
  "SERVICE_TYPE",
  "USING_PROXY_SERVER",
  "IAM",
  "GRAPH_CONNECTION_URL",
  "AWS_REGION",
  "PROXY_SERVER_HTTPS_CONNECTION",
  "GRAPH_EXP_HTTPS_CONNECTION",
  "NEPTUNE_NOTEBOOK",
] as const;

export type ConfigJsonKey = (typeof configJsonKeys)[number];

const flag = z.union([
  z.boolean(),
  z
    .string()
    .regex(/^(true|false)$/i)
    .transform(value => value.toLowerCase() === "true"),
]);
const url = z
  .string()
  .min(1)
  .refine(value => URL.canParse(value));

/**
 * Every setting `config.json` can hold, each with the one type it takes. A
 * key that isn't one of them stops startup.
 */
export const ConfigJsonSchema = z.strictObject({
  PUBLIC_OR_PROXY_ENDPOINT: url.optional(),
  GRAPH_TYPE: z.enum(["gremlin", "openCypher", "sparql"]).optional(),
  SERVICE_TYPE: z.enum(["neptune-db", "neptune-graph"]).optional(),
  USING_PROXY_SERVER: flag.optional(),
  IAM: flag.optional(),
  GRAPH_CONNECTION_URL: url.optional(),
  AWS_REGION: z.string().min(1).optional(),
  PROXY_SERVER_HTTPS_CONNECTION: flag.optional(),
  // Accepted for earlier deployments. The server doesn't read it.
  GRAPH_EXP_HTTPS_CONNECTION: flag.optional(),
  NEPTUNE_NOTEBOOK: flag.optional(),
  GRAPH_EXP_FETCH_REQUEST_TIMEOUT: z
    .number()
    .int()
    .positive()
    .max(MAX_FETCH_TIMEOUT_MS)
    .optional(),
  GRAPH_EXP_NODE_EXPANSION_LIMIT: z.number().int().positive().optional(),
});

export type ConfigJsonSettings = z.infer<typeof ConfigJsonSchema>;

type ConfigJsonSetting = keyof ConfigJsonSettings;

/** The flags `config.json` can hold, which the startup reads as true or false. */
export type ConfigJsonFlagKey = {
  [K in ConfigJsonKey]: ConfigJsonSettings[K] extends boolean | undefined
    ? K
    : never;
}[ConfigJsonKey];

/** The text settings `config.json` can hold that the startup reads. */
export type ConfigJsonTextKey = Exclude<ConfigJsonKey, ConfigJsonFlagKey>;

/** What to tell an operator whose `config.json` gives a setting a value it can't take. */
const settingMessages: Record<ConfigJsonSetting, string> = {
  PUBLIC_OR_PROXY_ENDPOINT:
    "PUBLIC_OR_PROXY_ENDPOINT must be a URL, such as https://example.com:8182.",
  GRAPH_TYPE: 'GRAPH_TYPE must be "gremlin", "openCypher", or "sparql".',
  SERVICE_TYPE: 'SERVICE_TYPE must be "neptune-db" or "neptune-graph".',
  USING_PROXY_SERVER: "USING_PROXY_SERVER must be true or false.",
  IAM: "IAM must be true or false.",
  GRAPH_CONNECTION_URL:
    "GRAPH_CONNECTION_URL must be a URL, such as https://example.com:8182.",
  AWS_REGION: "AWS_REGION must be text that isn't empty.",
  PROXY_SERVER_HTTPS_CONNECTION:
    "PROXY_SERVER_HTTPS_CONNECTION must be true or false.",
  GRAPH_EXP_HTTPS_CONNECTION:
    "GRAPH_EXP_HTTPS_CONNECTION must be true or false.",
  NEPTUNE_NOTEBOOK: "NEPTUNE_NOTEBOOK must be true or false.",
  GRAPH_EXP_FETCH_REQUEST_TIMEOUT: `GRAPH_EXP_FETCH_REQUEST_TIMEOUT must be a whole number of milliseconds from 1 to ${MAX_FETCH_TIMEOUT_MS} (24 hours), without quotes.`,
  GRAPH_EXP_NODE_EXPANSION_LIMIT:
    "GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0, without quotes.",
};

function isSetting(key: PropertyKey | undefined): key is ConfigJsonSetting {
  return typeof key === "string" && Object.hasOwn(settingMessages, key);
}

/** One line per problem, in the order Zod found them, each said once. */
function problemsOf(error: z.ZodError): string[] {
  const problems = new Set<string>();
  for (const issue of error.issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        problems.add(
          `${key} isn't a config.json setting. Set other settings with -e flags or in .env.`,
        );
      }
      continue;
    }
    const key = issue.path[0];
    if (!isSetting(key)) {
      throw new Error(
        `config.json schema issue outside a setting: ${issue.message}`,
      );
    }
    problems.add(settingMessages[key]);
  }
  return [...problems];
}

/**
 * Reads the settings from the text of a `config.json`, which must be plain
 * JSON: a leading byte-order mark is skipped, and anything `JSON.parse`
 * rejects, such as comments, trailing commas, or an empty file, throws a
 * {@link ConfigJsonError} naming `filePath`, as does a top level that isn't
 * an object. A key set more than once takes its last value. A key that isn't
 * a setting, or a setting with a value it can't take, throws one
 * {@link ConfigJsonError} that lists every problem.
 */
export function parseConfigJson(
  text: string,
  filePath: string,
): ConfigJsonSettings {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new ConfigJsonError(
        `${filePath} isn't valid JSON, so Graph Explorer can't read its settings: ${error.message}. config.json must be plain JSON, without comments or trailing commas.`,
      );
    }
    throw error;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ConfigJsonError(
      `${filePath} must hold a JSON object of settings.`,
    );
  }

  const settings = ConfigJsonSchema.safeParse(parsed);
  if (!settings.success) {
    throw new ConfigJsonError(
      `${filePath} has settings Graph Explorer can't use:${problemsOf(
        settings.error,
      )
        .map(problem => `\n- ${problem}`)
        .join("")}`,
    );
  }
  return settings.data;
}

/**
 * Reads the settings from the `config.json` at `filePath`. Returns
 * `undefined` when there is no such file. A directory is no file either,
 * which is what Docker leaves at a bind mount's missing source.
 */
export function readConfigJson(
  filePath: string,
): ConfigJsonSettings | undefined {
  try {
    if (!fs.statSync(filePath).isFile()) {
      return undefined;
    }
  } catch (error) {
    if (isMissingFileError(error)) {
      return undefined;
    }
    throw error;
  }
  return parseConfigJson(fs.readFileSync(filePath, "utf-8"), filePath);
}
