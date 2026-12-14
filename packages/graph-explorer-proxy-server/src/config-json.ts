import { MAX_FETCH_TIMEOUT_MS } from "@graph-explorer/shared/constants";
import {
  neptuneServiceTypeOptions,
  queryEngineOptions,
} from "@graph-explorer/shared/types";
import fs from "fs";
import path from "path";
import { z } from "zod";

import {
  isFileSystemError,
  isMissingFileError,
  unreadableFileMessage,
} from "./paths.ts";
import { StartupError } from "./startup-error.ts";
import { defaultConnectionUrlJsonReading } from "./url-settings.ts";

/** The `config.json` can't be read, which stops startup. The message names the file. */
export class ConfigJsonError extends StartupError {
  constructor(message: string) {
    super(message);
    this.name = "ConfigJsonError";
  }
}

/** A flag, which takes `true` or `false`, or that text in any letter case. */
function flag(error: string) {
  return z.union(
    [z.boolean(), z.stringbool({ truthy: ["true"], falsy: ["false"] })],
    { error },
  );
}

/** Formats a list of options as alternatives, such as `a, b, or c`. */
export const alternatives = new Intl.ListFormat("en", {
  type: "disjunction",
});

/** One of `options`, named in the error a value outside them gets. */
export function oneOf<const T extends readonly [string, ...string[]]>(
  setting: string,
  options: T,
) {
  return z.enum(options, {
    error: `${setting} must be ${alternatives.format(options.map(option => `"${option}"`))}.`,
  });
}

/**
 * Every setting `config.json` can hold, each with the one type it takes and
 * what to tell an operator whose value it can't take. A key that isn't one of
 * them stops startup.
 */
export const ConfigJsonSchema = z.strictObject({
  HOST: z
    .string({
      error:
        "HOST must be a hostname that isn't empty, such as graph.example.com, in quotes.",
    })
    .min(1)
    .optional(),
  PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlJsonReading(
    "PUBLIC_OR_PROXY_ENDPOINT",
  ).optional(),
  GRAPH_TYPE: oneOf("GRAPH_TYPE", queryEngineOptions).optional(),
  SERVICE_TYPE: oneOf("SERVICE_TYPE", neptuneServiceTypeOptions).optional(),
  USING_PROXY_SERVER: flag(
    "USING_PROXY_SERVER must be true or false.",
  ).optional(),
  IAM: flag("IAM must be true or false.").optional(),
  GRAPH_CONNECTION_URL: defaultConnectionUrlJsonReading(
    "GRAPH_CONNECTION_URL",
  ).optional(),
  AWS_REGION: z
    .string({ error: "AWS_REGION must be text that isn't empty." })
    .min(1)
    .optional(),
  PROXY_SERVER_HTTPS_CONNECTION: flag(
    "PROXY_SERVER_HTTPS_CONNECTION must be true or false.",
  ).optional(),
  // Accepted for earlier deployments. Nothing reads it.
  GRAPH_EXP_HTTPS_CONNECTION: flag(
    "GRAPH_EXP_HTTPS_CONNECTION must be true or false.",
  ).optional(),
  GRAPH_EXP_FETCH_REQUEST_TIMEOUT: z
    .number({
      error: `GRAPH_EXP_FETCH_REQUEST_TIMEOUT must be a whole number of milliseconds from 1 to ${MAX_FETCH_TIMEOUT_MS} (24 hours), without quotes.`,
    })
    .int()
    .positive()
    .max(MAX_FETCH_TIMEOUT_MS)
    .optional(),
  GRAPH_EXP_NODE_EXPANSION_LIMIT: z
    .number({
      error:
        "GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0, without quotes.",
    })
    .int()
    .positive()
    .optional(),
});

export type ConfigJsonSettings = z.infer<typeof ConfigJsonSchema>;

/** One line per problem in `json`, in the order Zod found them, each said once. */
function problemsOf(
  error: z.ZodError,
  json: Record<string, unknown>,
): string[] {
  const problems = new Set<string>();
  for (const issue of error.issues) {
    if (issue.code !== "unrecognized_keys") {
      problems.add(issue.message);
      continue;
    }
    for (const key of issue.keys) {
      problems.add(unknownKeyProblem(key, json[key]));
    }
  }
  return [...problems];
}

/** What to tell an operator whose `config.json` sets `key`, which isn't a setting, to `value`. */
function unknownKeyProblem(key: string, value: unknown): string {
  if (key === "NEPTUNE_NOTEBOOK") {
    // Only the environment turns the preset on, so a false value asks for what removing the key gives.
    return value === false ||
      (typeof value === "string" && value.toLowerCase() === "false")
      ? "NEPTUNE_NOTEBOOK isn't a config.json setting. Remove it, since only -e NEPTUNE_NOTEBOOK=true turns the Neptune Notebook preset on."
      : "NEPTUNE_NOTEBOOK isn't a config.json setting. Pass -e NEPTUNE_NOTEBOOK=true instead.";
  }
  return `${key} isn't a config.json setting. Set other settings with -e flags or in .env.`;
}

/** The settings a `config.json` holds, and the JSON object they came from, before any setting's rule reads it. */
export type ConfigJsonFile = {
  settings: ConfigJsonSettings;
  json: Record<string, unknown>;
};

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
  return parseConfigJsonFile(text, filePath).settings;
}

/** {@link parseConfigJson}, with the JSON object the settings came from. */
function parseConfigJsonFile(text: string, filePath: string): ConfigJsonFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new ConfigJsonError(
        `Graph Explorer can't start, because ${filePath} isn't valid JSON: ${error.message}. config.json must be plain JSON, without comments or trailing commas.`,
      );
    }
    throw error;
  }

  if (!isJsonObject(parsed)) {
    throw new ConfigJsonError(
      `Graph Explorer can't start, because ${filePath} doesn't hold a JSON object of settings.`,
    );
  }

  const settings = ConfigJsonSchema.safeParse(parsed);
  if (!settings.success) {
    throw new ConfigJsonError(
      `Graph Explorer can't start, because ${filePath} has settings it can't use:${problemsOf(
        settings.error,
        parsed,
      )
        .map(problem => `\n- ${problem}`)
        .join("")}`,
    );
  }
  return { settings: settings.data, json: parsed };
}

/**
 * Reads the `config.json` at `filePath` as {@link parseConfigJson} does.
 * Returns `undefined` when there is no such file. A directory is no file
 * either, which is what Docker leaves at a bind mount's missing source. A
 * file it can't read throws a {@link ConfigJsonError} naming the file.
 */
export function readConfigJson(filePath: string): ConfigJsonFile | undefined {
  if (configJsonStats(filePath) === undefined) {
    return undefined;
  }
  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf-8");
  } catch (error) {
    // The file can go between the check and the read.
    if (isMissingFileError(error)) {
      return undefined;
    }
    throw unreadableError(filePath, error);
  }
  return parseConfigJsonFile(text, filePath);
}

/**
 * Where startup's `config.json` is: the `path` startup reads, whether a file
 * was `found` there, and every path `searched`, in the order looked at.
 */
export type ConfigJsonLocation = {
  found: boolean;
  path: string;
  searched: string[];
};

/**
 * The `config.json` startup reads: the one in `configurationFolder`, the
 * folder CONFIGURATION_FOLDER_PATH names, when it has one, otherwise
 * `repoRootPath`. Throws a {@link ConfigJsonError} naming both when both
 * are files and they are different files, so neither is ignored. One file
 * reached by two paths, through a link or a relative folder, is one file.
 */
export function locateConfigJson({
  configurationFolder,
  repoRootPath,
}: {
  configurationFolder: string | undefined;
  repoRootPath: string;
}): ConfigJsonLocation {
  const rootFile = configJsonStats(repoRootPath);
  if (configurationFolder === undefined) {
    return {
      found: rootFile !== undefined,
      path: repoRootPath,
      searched: [repoRootPath],
    };
  }
  const folderPath = path.join(configurationFolder, "config.json");
  const searched = [folderPath, repoRootPath];
  const folderFile = configJsonStats(folderPath);
  if (folderFile === undefined) {
    return { found: rootFile !== undefined, path: repoRootPath, searched };
  }
  if (
    rootFile !== undefined &&
    (rootFile.dev !== folderFile.dev || rootFile.ino !== folderFile.ino)
  ) {
    throw new ConfigJsonError(
      `Graph Explorer can't start, because both ${folderPath} and ${repoRootPath} exist, and it reads only one config.json. Remove ${repoRootPath} to use the configuration folder's file, or remove ${folderPath} to keep using ${repoRootPath}.`,
    );
  }
  return { found: true, path: folderPath, searched };
}

/**
 * The stats of the file at `filePath`, or `undefined` when there is none. A
 * directory is none, which is what Docker leaves at a bind mount's missing
 * source. A path it can't check throws a {@link ConfigJsonError} naming it.
 */
function configJsonStats(filePath: string): fs.BigIntStats | undefined {
  let stats: fs.BigIntStats;
  try {
    stats = fs.statSync(filePath, { bigint: true });
  } catch (error) {
    if (isMissingFileError(error)) {
      return undefined;
    }
    throw unreadableError(filePath, error);
  }
  return stats.isFile() ? stats : undefined;
}

/** A file system error as a {@link ConfigJsonError} naming `filePath`; any other error as it is. */
function unreadableError(filePath: string, error: unknown) {
  return isFileSystemError(error)
    ? new ConfigJsonError(unreadableFileMessage(filePath, error.code))
    : error;
}
