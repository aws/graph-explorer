import { MAX_FETCH_TIMEOUT_MS } from "@graph-explorer/shared/constants";
import {
  neptuneServiceTypeOptions,
  queryEngineOptions,
} from "@graph-explorer/shared/types";
import fs from "fs";
import { z } from "zod";

import {
  isFileSystemError,
  isMissingFileError,
  unreadableFileMessage,
} from "./paths.ts";
import { StartupError } from "./startup-error.ts";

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

const alternatives = new Intl.ListFormat("en", { type: "disjunction" });

/** One of `options`, named in the error a value outside them gets. */
export function oneOf<const T extends readonly [string, ...string[]]>(
  setting: string,
  options: T,
) {
  return z.enum(options, {
    error: `${setting} must be ${alternatives.format(options.map(option => `"${option}"`))}.`,
  });
}

function url(error: string) {
  return z
    .string({ error })
    .min(1)
    .refine(value => URL.canParse(value));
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
  PUBLIC_OR_PROXY_ENDPOINT: url(
    "PUBLIC_OR_PROXY_ENDPOINT must be a URL, such as https://example.com:8182.",
  ).optional(),
  GRAPH_TYPE: oneOf("GRAPH_TYPE", queryEngineOptions).optional(),
  SERVICE_TYPE: oneOf("SERVICE_TYPE", neptuneServiceTypeOptions).optional(),
  USING_PROXY_SERVER: flag(
    "USING_PROXY_SERVER must be true or false.",
  ).optional(),
  IAM: flag("IAM must be true or false.").optional(),
  GRAPH_CONNECTION_URL: url(
    "GRAPH_CONNECTION_URL must be a URL, such as https://example.com:8182.",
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

/** One line per problem, in the order Zod found them, each said once. */
function problemsOf(error: z.ZodError): string[] {
  const problems = new Set<string>();
  for (const issue of error.issues) {
    if (issue.code !== "unrecognized_keys") {
      problems.add(issue.message);
      continue;
    }
    for (const key of issue.keys) {
      problems.add(unknownKeyProblem(key));
    }
  }
  return [...problems];
}

/** What to tell an operator whose `config.json` has `key`, which isn't a setting. */
function unknownKeyProblem(key: string): string {
  if (key === "NEPTUNE_NOTEBOOK") {
    return "NEPTUNE_NOTEBOOK isn't a config.json setting. Pass -e NEPTUNE_NOTEBOOK=true instead.";
  }
  return `${key} isn't a config.json setting. Set other settings with -e flags or in .env.`;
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
        `Graph Explorer can't start, because ${filePath} isn't valid JSON: ${error.message}. config.json must be plain JSON, without comments or trailing commas.`,
      );
    }
    throw error;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ConfigJsonError(
      `Graph Explorer can't start, because ${filePath} doesn't hold a JSON object of settings.`,
    );
  }

  const settings = ConfigJsonSchema.safeParse(parsed);
  if (!settings.success) {
    throw new ConfigJsonError(
      `Graph Explorer can't start, because ${filePath} has settings it can't use:${problemsOf(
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
 * which is what Docker leaves at a bind mount's missing source. A file it
 * can't read throws a {@link ConfigJsonError} naming the file.
 */
export function readConfigJson(
  filePath: string,
): ConfigJsonSettings | undefined {
  let text: string;
  try {
    if (!fs.statSync(filePath).isFile()) {
      return undefined;
    }
    text = fs.readFileSync(filePath, "utf-8");
  } catch (error) {
    if (isMissingFileError(error)) {
      return undefined;
    }
    if (isFileSystemError(error)) {
      throw new ConfigJsonError(unreadableFileMessage(filePath, error.code));
    }
    throw error;
  }
  return parseConfigJson(text, filePath);
}
