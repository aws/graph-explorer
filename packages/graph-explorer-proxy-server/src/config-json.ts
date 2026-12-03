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

/** The settings `config.json` can hold, in the order the docs list them. */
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

/**
 * How a setting is read. A scalar takes any JSON scalar as its text, and a
 * text setting only takes a string.
 */
type SettingKind = "scalar" | "text";

const settingKinds: Record<ConfigJsonKey, SettingKind> = {
  PUBLIC_OR_PROXY_ENDPOINT: "text",
  GRAPH_TYPE: "text",
  SERVICE_TYPE: "text",
  USING_PROXY_SERVER: "scalar",
  IAM: "scalar",
  GRAPH_CONNECTION_URL: "text",
  AWS_REGION: "text",
  PROXY_SERVER_HTTPS_CONNECTION: "scalar",
  GRAPH_EXP_HTTPS_CONNECTION: "scalar",
  NEPTUNE_NOTEBOOK: "scalar",
};

/**
 * The settings in text form, as the environment holds them, so config.json
 * and the environment can be read alike. A setting that is unset or empty is
 * absent.
 */
export type ConfigJson = {
  values: Partial<Record<ConfigJsonKey, string>>;
  warnings: string[];
};

// Any value, since JSON.parse reads a number too large for a double as Infinity, which isn't JSON.
const SettingsSchema = z.record(z.string(), z.unknown());

/**
 * Reads the settings from the text of a `config.json`, which must be plain
 * JSON: a leading byte-order mark is skipped, and anything `JSON.parse`
 * rejects, such as comments, trailing commas, or an empty file, throws a
 * {@link ConfigJsonError} naming `filePath`, as does a top level that isn't
 * an object. A key set more than once takes its last value. A setting that is
 * an object or an array is ignored with a warning.
 */
export function parseConfigJson(text: string, filePath: string): ConfigJson {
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

  const settings = SettingsSchema.safeParse(parsed);
  if (!settings.success) {
    throw new ConfigJsonError(
      `${filePath} must hold a JSON object of settings.`,
    );
  }

  const warnings: string[] = [];
  const values: ConfigJson["values"] = {};
  for (const key of configJsonKeys) {
    const value = settings.data[key];
    if (value === undefined) {
      continue;
    }
    const setting = readSetting(settingKinds[key], value);
    if (setting === undefined) {
      warnings.push(
        `${filePath}: ${key} can't be ${JSON.stringify(value)}, so it is ignored.`,
      );
    } else if (setting !== "") {
      values[key] = setting;
    }
  }
  return { values, warnings };
}

/**
 * The setting as text, `""` for a value that counts as unset, or `undefined`
 * for a value the setting can't hold.
 */
function readSetting(kind: SettingKind, value: unknown) {
  if (typeof value === "object" && value !== null) {
    return undefined;
  }
  switch (kind) {
    case "scalar":
      return typeof value === "string"
        ? value.replace(/\s/g, "")
        : String(value);
    case "text":
      // A null, number, or boolean was never a string to read.
      return typeof value === "string" ? value : "";
  }
}

/**
 * Reads the settings from the `config.json` at `filePath`. Returns
 * `undefined` when there is no such file. A directory is no file either,
 * which is what Docker leaves at a bind mount's missing source.
 */
export function readConfigJson(filePath: string): ConfigJson | undefined {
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
