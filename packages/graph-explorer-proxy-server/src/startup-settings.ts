import type { z } from "zod";

import dotenv from "dotenv";
import fs from "fs";
import { isDeepStrictEqual } from "node:util";
import path from "path";

import {
  type ConfigJsonFile,
  ConfigJsonSchema,
  type ConfigJsonSettings,
  readConfigJson,
} from "./config-json.ts";
import { type LineRange, stripLegacyStartupBlocks } from "./env-file.ts";
import {
  isFileSystemError,
  isMissingFileError,
  unreadableFileMessage,
} from "./paths.ts";
import { StartupError } from "./startup-error.ts";
import { defaultConnectionUrlSettings, isRefusedUrl } from "./url-settings.ts";

/** Every settings source, highest precedence first. */
export const settingSources = [
  "environment",
  ".env.local",
  "config.json",
  ".env",
] as const;

/** Where a setting's value came from. */
export type SettingSource = (typeof settingSources)[number];

/** Where a setting the server starts with came from: a settings source, the preset or image defaults that fill it, or `"unset"` when none of them sets it, so it has its code default or no value. */
export type SettingOrigin =
  | SettingSource
  | "notebook preset"
  | "image defaults"
  | "unset";

/** Each setting's {@link SettingOrigin}. */
export type SettingOrigins<S> = { [K in keyof S]-?: SettingOrigin };

/** A group of settings, where each one came from, and each one the environment sets to a value other than config.json's. */
export type LoadedSettings<S> = {
  values: S;
  origins: SettingOrigins<S>;
  overrides: (keyof S)[];
};

/** What each settings source holds. */
export type StartupSources = {
  /** The process environment as it was before dotenv loaded any file into it. */
  environment: Record<string, string | undefined>;
  /** The variables in the configuration folder's `.env.local`, or none without one. */
  dotEnvLocal: Record<string, string>;
  /** The settings in `config.json`, or `undefined` without one. */
  configJson: ConfigJsonSettings | undefined;
  /** Each Default Connection URL setting that `config.json` sets to a value its rule refuses, and the environment to the same text. A refusal keeps no text, so this is how startup tells whether the two match. */
  refusedUrlsMatchingEnvironment: ReadonlySet<string>;
  /** The variables in the configuration folder's `.env`, or none without one. */
  dotEnv: Record<string, string>;
  /** The lines of `.env` that earlier versions appended, which no setting reads. */
  ignoredDotEnvLines: LineRange[];
};

/** How a group of settings is read. */
export type SettingsDefinition<S extends Record<string, unknown>> = {
  /** Each setting's rule for the text the environment, `.env.local`, and `.env` hold. A rule's error message is a full sentence that names the setting. */
  text: { [K in keyof S]-?: z.ZodType<S[K], string> };
  /** The settings `config.json` sets, which already have their types. A setting it leaves out is `undefined`. */
  fromConfigJson: (configJson: ConfigJsonSettings) => Partial<S>;
};

/** A setting's value, and the source it came from. */
export type ResolvedSetting<V> = { value: V; source: SettingSource };
export type ResolvedSettings<S> = { [K in keyof S]?: ResolvedSetting<S[K]> };

type TierReading<V> =
  | { status: "unset" }
  | { status: "set"; value: V }
  | { status: "refused"; problem: string };

type Tier<S> = {
  source: SettingSource;
  read<K extends keyof S & string>(key: K): TierReading<S[K]>;
};

const configJsonKeys: ReadonlySet<string> = new Set(
  ConfigJsonSchema.keyof().options,
);

/** A source of text values, each read by its setting's rule. */
function textTier<S extends Record<string, unknown>>(
  source: SettingSource,
  values: Record<string, string | undefined>,
  text: SettingsDefinition<S>["text"],
): Tier<S> {
  return {
    source,
    read<K extends keyof S & string>(key: K): TierReading<S[K]> {
      const value = values[key];
      if (value === undefined || (value === "" && configJsonKeys.has(key))) {
        return { status: "unset" };
      }
      const parsed = text[key].safeParse(value);
      return parsed.success
        ? { status: "set", value: parsed.data }
        : { status: "refused", problem: parsed.error.issues[0].message };
    },
  };
}

/** The `config.json` source, whose values already have their types. */
function configJsonTier<S extends Record<string, unknown>>(
  configJson: ConfigJsonSettings | undefined,
  definition: SettingsDefinition<S>,
): Tier<S> {
  const values: Partial<S> =
    configJson === undefined ? {} : definition.fromConfigJson(configJson);
  return {
    source: "config.json",
    read<K extends keyof S & string>(key: K): TierReading<S[K]> {
      const value: S[K] | undefined = values[key];
      return value === undefined
        ? { status: "unset" }
        : { status: "set", value };
    },
  };
}

export function placeOf(source: SettingSource) {
  return source === "environment" ? "the environment" : source;
}

/**
 * Reads every settings source except the environment, which the caller
 * passes. Never writes a file or changes `process.env`.
 */
export function readStartupSources({
  environment,
  configPath,
  configJsonPath,
}: {
  environment: Record<string, string | undefined>;
  configPath: string;
  configJsonPath: string;
}): StartupSources {
  const dotEnvLocal = dotenv.parse(
    readTextFile(path.join(configPath, ".env.local")) ?? "",
  );
  const configJson = readConfigJson(configJsonPath);
  // Only .env, since earlier versions appended to no other file.
  const dotEnv = stripLegacyStartupBlocks(
    readTextFile(path.join(configPath, ".env")) ?? "",
  );
  return {
    environment: { ...environment },
    dotEnvLocal,
    configJson: configJson?.settings,
    refusedUrlsMatchingEnvironment: refusedUrlsMatching(
      environment,
      configJson,
    ),
    dotEnv: dotenv.parse(dotEnv.text),
    ignoredDotEnvLines: dotEnv.ignoredLines,
  };
}

/** Each Default Connection URL setting `configJson` sets to a value its rule refuses, and `environment` to the same text. */
function refusedUrlsMatching(
  environment: Record<string, string | undefined>,
  configJson: ConfigJsonFile | undefined,
): ReadonlySet<string> {
  if (configJson === undefined) {
    return new Set();
  }
  return new Set(
    defaultConnectionUrlSettings.filter(
      setting =>
        isRefusedUrl(configJson.settings[setting]) &&
        configJson.json[setting] === environment[setting],
    ),
  );
}

/** A setting whose value takes effect but that its text rule refuses, with where it is set and the rule's message. */
export type RefusedSetting = {
  key: string;
  source: SettingSource;
  problem: string;
};

/**
 * Takes each setting from the first source that sets it, one setting at a
 * time: the environment, `.env.local`, `config.json`, then `.env`. An empty
 * text value for a setting `config.json` can hold counts as unset. Throws a
 * {@link StartupError} listing each value that takes effect but that its text
 * rule refuses, with where it is set. A refused value under one that takes
 * effect doesn't count.
 */
export function resolveSettings<S extends Record<string, unknown>>(
  sources: StartupSources,
  definition: SettingsDefinition<S>,
): ResolvedSettings<S> {
  const { resolved, refused } = readSettings(sources, definition);
  if (refused.length > 0) {
    throw unusableSettingsError(refused.map(refusedSettingProblem));
  }
  return resolved;
}

/** {@link resolveSettings}, returning each refused value instead of throwing. */
export function readSettings<S extends Record<string, unknown>>(
  sources: StartupSources,
  definition: SettingsDefinition<S>,
): { resolved: ResolvedSettings<S>; refused: RefusedSetting[] } {
  const tiers: Tier<S>[] = [
    textTier("environment", sources.environment, definition.text),
    textTier(".env.local", sources.dotEnvLocal, definition.text),
    configJsonTier(sources.configJson, definition),
    textTier(".env", sources.dotEnv, definition.text),
  ];
  const resolved: ResolvedSettings<S> = {};
  const refused: RefusedSetting[] = [];
  for (const key in definition.text) {
    for (const tier of tiers) {
      const reading = tier.read(key);
      if (reading.status === "unset") {
        continue;
      }
      if (reading.status === "set") {
        resolved[key] = { value: reading.value, source: tier.source };
      } else {
        refused.push({ key, source: tier.source, problem: reading.problem });
      }
      break;
    }
  }
  return { resolved, refused };
}

/** The `- <problem> It's set in <place>.` line {@link unusableSettingsError} lists for a refused value. */
export function refusedSettingProblem({ source, problem }: RefusedSetting) {
  return `- ${problem} It's set in ${placeOf(source)}.`;
}

/** The {@link StartupError} for settings startup can't use, one `- <problem> It's set in <place>.` line each. */
export function unusableSettingsError(problems: string[]) {
  return new StartupError(
    "Graph Explorer can't start, because it can't use these settings:\n" +
      problems.join("\n"),
  );
}

/** Each setting the environment sets to a value other than the one config.json gives. */
export function configJsonOverrides<S extends Record<string, unknown>>(
  sources: StartupSources,
  definition: SettingsDefinition<S>,
): Array<keyof S & string> {
  const environment = textTier(
    "environment",
    sources.environment,
    definition.text,
  );
  const configJson = configJsonTier(sources.configJson, definition);
  const overrides: Array<keyof S & string> = [];
  for (const key in definition.text) {
    const fromEnvironment = environment.read(key);
    const fromConfigJson = configJson.read(key);
    if (
      fromEnvironment.status === "set" &&
      fromConfigJson.status === "set" &&
      !sameValue(key, fromEnvironment.value, fromConfigJson.value, sources)
    ) {
      overrides.push(key);
    }
  }
  return overrides;
}

/** Whether the environment's and config.json's values for `key` are the same. Two refused URLs hold only their rule's message, so their texts decide. */
function sameValue(
  key: string,
  fromEnvironment: unknown,
  fromConfigJson: unknown,
  sources: StartupSources,
) {
  return isRefusedUrl(fromEnvironment) && isRefusedUrl(fromConfigJson)
    ? sources.refusedUrlsMatchingEnvironment.has(key)
    : isDeepStrictEqual(fromEnvironment, fromConfigJson);
}

/** The startup warning for a setting the environment sets to a value other than config.json's, naming the setting and never either value. */
export function configJsonOverrideWarning(key: string): string {
  return `${key} from the environment overrides a different value in config.json.`;
}

/** Each setting's source, or `"unset"` for one that no source sets. */
export function settingOrigins<S extends Record<string, unknown>>(
  resolved: ResolvedSettings<S>,
  definition: SettingsDefinition<S>,
): SettingOrigins<S> {
  const origins: Partial<SettingOrigins<S>> = {};
  for (const key in definition.text) {
    origins[key] = resolved[key]?.source ?? "unset";
  }
  // The loop sets every key definition.text has, which is every key of S.
  return origins as SettingOrigins<S>;
}

/** Each resolved setting's value, without its source. */
export function settingValues<S extends Record<string, unknown>>(
  resolved: ResolvedSettings<S>,
): Partial<S> {
  const values: Partial<S> = {};
  for (const key in resolved) {
    const setting = resolved[key];
    if (setting !== undefined) {
      values[key] = setting.value;
    }
  }
  return values;
}

/**
 * The file's text, or `undefined` when it doesn't exist. A file it can't
 * read, such as a directory, throws a {@link StartupError} naming it.
 */
function readTextFile(filePath: string): string | undefined {
  try {
    return fs.readFileSync(filePath, "utf-8");
  } catch (error) {
    if (isMissingFileError(error)) {
      return undefined;
    }
    if (isFileSystemError(error)) {
      throw new StartupError(unreadableFileMessage(filePath, error.code));
    }
    throw error;
  }
}
