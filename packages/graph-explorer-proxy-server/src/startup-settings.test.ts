import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { ConfigJsonError, parseConfigJson } from "./config-json.ts";
import { serverSettingsDefinition } from "./env.ts";
import { unreadableFileMessage } from "./paths.ts";
import { StartupError } from "./startup-error.ts";
import {
  configJsonOverrideWarnings,
  readStartupSources,
  resolveSettings,
  type SettingsDefinition,
  settingValues,
} from "./startup-settings.ts";
import {
  catchError,
  createStartupSources,
  legacyStartupBlock,
} from "./testing.ts";
import {
  type DefaultConnectionUrlReading,
  defaultConnectionUrlReading,
} from "./url-settings.ts";

type TestSettings = {
  AWS_REGION: string;
  GRAPH_EXP_NODE_EXPANSION_LIMIT: number;
  LOG_STYLE: string;
};

const limitError =
  "GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0.";

const definition: SettingsDefinition<TestSettings> = {
  text: {
    AWS_REGION: z.string(),
    GRAPH_EXP_NODE_EXPANSION_LIMIT: z
      .string()
      .regex(/^[0-9]+$/, { error: limitError })
      .transform(Number)
      .pipe(z.number().int().min(1, { error: limitError })),
    LOG_STYLE: z.string(),
  },
  fromConfigJson: configJson => ({
    AWS_REGION: configJson.AWS_REGION,
    GRAPH_EXP_NODE_EXPANSION_LIMIT: configJson.GRAPH_EXP_NODE_EXPANSION_LIMIT,
  }),
};

describe("resolveSettings", () => {
  it.for([
    [
      "environment",
      createStartupSources({ environment: { AWS_REGION: "eu-west-1" } }),
    ],
    [
      ".env.local",
      createStartupSources({ dotEnvLocal: { AWS_REGION: "eu-west-1" } }),
    ],
    [
      "config.json",
      createStartupSources({ configJson: { AWS_REGION: "eu-west-1" } }),
    ],
    [".env", createStartupSources({ dotEnv: { AWS_REGION: "eu-west-1" } })],
  ] as const)("resolves a setting from the %s alone", ([source, given]) => {
    expect(resolveSettings(given, definition)).toStrictEqual({
      AWS_REGION: { value: "eu-west-1", source },
    });
  });

  it("takes a setting set in every source from the environment", () => {
    const resolved = resolveSettings(
      createStartupSources({
        environment: { AWS_REGION: "from-environment" },
        dotEnvLocal: { AWS_REGION: "from-env-local" },
        configJson: { AWS_REGION: "from-config-json" },
        dotEnv: { AWS_REGION: "from-env" },
      }),
      definition,
    );

    expect(resolved).toStrictEqual({
      AWS_REGION: { value: "from-environment", source: "environment" },
    });
  });

  it("takes a setting the environment leaves unset from .env.local over config.json and .env", () => {
    const resolved = resolveSettings(
      createStartupSources({
        dotEnvLocal: { AWS_REGION: "from-env-local" },
        configJson: { AWS_REGION: "from-config-json" },
        dotEnv: { AWS_REGION: "from-env" },
      }),
      definition,
    );

    expect(resolved).toStrictEqual({
      AWS_REGION: { value: "from-env-local", source: ".env.local" },
    });
  });

  it("takes a setting from config.json over .env", () => {
    const resolved = resolveSettings(
      createStartupSources({
        configJson: { AWS_REGION: "from-config-json" },
        dotEnv: { AWS_REGION: "from-env" },
      }),
      definition,
    );

    expect(resolved).toStrictEqual({
      AWS_REGION: { value: "from-config-json", source: "config.json" },
    });
  });

  it("resolves each setting from its own source in the same call", () => {
    const resolved = resolveSettings(
      createStartupSources({
        environment: { LOG_STYLE: "cloudwatch" },
        configJson: { GRAPH_EXP_NODE_EXPANSION_LIMIT: 500 },
        dotEnv: { AWS_REGION: "eu-west-1" },
      }),
      definition,
    );

    expect(resolved).toStrictEqual({
      AWS_REGION: { value: "eu-west-1", source: ".env" },
      GRAPH_EXP_NODE_EXPANSION_LIMIT: { value: 500, source: "config.json" },
      LOG_STYLE: { value: "cloudwatch", source: "environment" },
    });
  });

  it("treats an empty value for a setting config.json can hold as unset", () => {
    const resolved = resolveSettings(
      createStartupSources({
        environment: { AWS_REGION: "" },
        dotEnvLocal: { AWS_REGION: "eu-west-1" },
      }),
      definition,
    );

    expect(resolved).toStrictEqual({
      AWS_REGION: { value: "eu-west-1", source: ".env.local" },
    });
  });

  it("reads an empty value for a setting config.json can't hold", () => {
    const resolved = resolveSettings(
      createStartupSources({
        environment: { LOG_STYLE: "" },
        dotEnv: { LOG_STYLE: "cloudwatch" },
      }),
      definition,
    );

    expect(resolved).toStrictEqual({
      LOG_STYLE: { value: "", source: "environment" },
    });
  });

  it("throws for a value it refuses, naming where it is set", () => {
    const error = catchError(() =>
      resolveSettings(
        createStartupSources({
          dotEnv: { GRAPH_EXP_NODE_EXPANSION_LIMIT: "-5" },
        }),
        definition,
      ),
    );

    expect(error).toBeInstanceOf(StartupError);
    expect(error.message).toBe(
      "Graph Explorer can't start, because it can't use these settings:\n- GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0. It's set in .env.",
    );
  });

  it("ignores a refused value under one that takes effect", () => {
    const resolved = resolveSettings(
      createStartupSources({
        environment: { GRAPH_EXP_NODE_EXPANSION_LIMIT: "500" },
        dotEnv: { GRAPH_EXP_NODE_EXPANSION_LIMIT: "-5" },
      }),
      definition,
    );

    expect(resolved).toStrictEqual({
      GRAPH_EXP_NODE_EXPANSION_LIMIT: { value: 500, source: "environment" },
    });
  });

  it("lists every refused value, in the definition's order", () => {
    const strictDefinition: SettingsDefinition<TestSettings> = {
      ...definition,
      text: {
        ...definition.text,
        AWS_REGION: z
          .string()
          .regex(/^[a-z0-9-]+$/, { error: "AWS_REGION must be a region." }),
      },
    };

    const error = catchError(() =>
      resolveSettings(
        createStartupSources({
          environment: { GRAPH_EXP_NODE_EXPANSION_LIMIT: "many" },
          dotEnvLocal: { AWS_REGION: "Not a region" },
        }),
        strictDefinition,
      ),
    );

    expect(error.message).toBe(
      "Graph Explorer can't start, because it can't use these settings:\n- AWS_REGION must be a region. It's set in .env.local.\n- GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0. It's set in the environment.",
    );
  });
});

describe("settingValues", () => {
  it("returns each setting's value without its source", () => {
    expect(
      settingValues<TestSettings>({
        AWS_REGION: { value: "eu-west-1", source: ".env" },
        GRAPH_EXP_NODE_EXPANSION_LIMIT: { value: 500, source: "config.json" },
      }),
    ).toStrictEqual({
      AWS_REGION: "eu-west-1",
      GRAPH_EXP_NODE_EXPANSION_LIMIT: 500,
    });
  });
});

describe("configJsonOverrideWarnings", () => {
  const regionOverride =
    "AWS_REGION from the environment overrides a different value in config.json.";

  it("warns, naming the setting, when the environment sets a different value than config.json", () => {
    const warnings = configJsonOverrideWarnings(
      createStartupSources({
        environment: { AWS_REGION: "eu-west-1" },
        configJson: { AWS_REGION: "us-east-1" },
      }),
      definition,
    );

    expect(warnings).toStrictEqual([regionOverride]);
  });

  it("warns once when .env.local also sets a different value between them", () => {
    const warnings = configJsonOverrideWarnings(
      createStartupSources({
        environment: { AWS_REGION: "eu-west-1" },
        dotEnvLocal: { AWS_REGION: "ap-south-1" },
        configJson: { AWS_REGION: "us-east-1" },
      }),
      definition,
    );

    expect(warnings).toStrictEqual([regionOverride]);
  });

  it("doesn't warn when both values are the same once read", () => {
    const warnings = configJsonOverrideWarnings(
      createStartupSources({
        environment: { PROXY_SERVER_HTTPS_CONNECTION: "TRUE" },
        configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
      }),
      serverSettingsDefinition,
    );

    expect(warnings).toStrictEqual([]);
  });

  it("doesn't warn for an empty environment value, which leaves config.json's in effect", () => {
    const warnings = configJsonOverrideWarnings(
      createStartupSources({
        environment: { AWS_REGION: "" },
        configJson: { AWS_REGION: "us-east-1" },
      }),
      definition,
    );

    expect(warnings).toStrictEqual([]);
  });

  it("doesn't warn when .env.local, not the environment, sets a different value", () => {
    const warnings = configJsonOverrideWarnings(
      createStartupSources({
        dotEnvLocal: { AWS_REGION: "eu-west-1" },
        configJson: { AWS_REGION: "us-east-1" },
      }),
      definition,
    );

    expect(warnings).toStrictEqual([]);
  });

  it("leaves both values out of the warning", () => {
    const [warning] = configJsonOverrideWarnings(
      createStartupSources({
        environment: { AWS_REGION: "eu-west-1" },
        configJson: { AWS_REGION: "us-east-1" },
      }),
      definition,
    );

    expect(warning).not.toContain("eu-west-1");
    expect(warning).not.toContain("us-east-1");
  });

  describe("for a URL its rule refuses in both", () => {
    const urlDefinition: SettingsDefinition<{
      PUBLIC_OR_PROXY_ENDPOINT: DefaultConnectionUrlReading;
    }> = {
      text: {
        PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlReading(
          "PUBLIC_OR_PROXY_ENDPOINT",
        ),
      },
      fromConfigJson: configJson => ({
        PUBLIC_OR_PROXY_ENDPOINT: configJson.PUBLIC_OR_PROXY_ENDPOINT,
      }),
    };
    const refused = parseConfigJson(
      JSON.stringify({ PUBLIC_OR_PROXY_ENDPOINT: "https://ops:one@public" }),
      "config.json",
    );

    it("warns when the two texts differ, though both get the same refusal", () => {
      expect(
        configJsonOverrideWarnings(
          createStartupSources({
            environment: { PUBLIC_OR_PROXY_ENDPOINT: "https://ops:two@public" },
            configJson: refused,
          }),
          urlDefinition,
        ),
      ).toStrictEqual([
        "PUBLIC_OR_PROXY_ENDPOINT from the environment overrides a different value in config.json.",
      ]);
    });

    it("doesn't warn when the two texts match", () => {
      expect(
        configJsonOverrideWarnings(
          createStartupSources({
            environment: { PUBLIC_OR_PROXY_ENDPOINT: "https://ops:one@public" },
            configJson: refused,
            refusedUrlsMatchingEnvironment: new Set([
              "PUBLIC_OR_PROXY_ENDPOINT",
            ]),
          }),
          urlDefinition,
        ),
      ).toStrictEqual([]);
    });
  });
});

describe("readStartupSources", () => {
  let tmpDir: string;
  let configPath: string;
  let configJsonPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-startup-settings-"));
    configPath = path.join(tmpDir, "config");
    fs.mkdirSync(configPath);
    configJsonPath = path.join(tmpDir, "config.json");
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("reads no settings from files that aren't there", () => {
    expect(
      readStartupSources({
        environment: { AWS_REGION: "eu-west-1" },
        configPath,
        configJsonPath,
      }),
    ).toStrictEqual({
      environment: { AWS_REGION: "eu-west-1" },
      dotEnvLocal: {},
      configJson: {},
      refusedUrlsMatchingEnvironment: new Set(),
      dotEnv: {},
      ignoredDotEnvLines: [],
    });
  });

  it("reads each file", () => {
    fs.writeFileSync(path.join(configPath, ".env"), "AWS_REGION=from-env\n");
    fs.writeFileSync(
      path.join(configPath, ".env.local"),
      "AWS_REGION=from-env-local\n",
    );
    fs.writeFileSync(configJsonPath, '{"AWS_REGION": "from-config-json"}');

    expect(
      readStartupSources({ environment: {}, configPath, configJsonPath }),
    ).toStrictEqual({
      environment: {},
      dotEnvLocal: { AWS_REGION: "from-env-local" },
      configJson: { AWS_REGION: "from-config-json" },
      refusedUrlsMatchingEnvironment: new Set(),
      dotEnv: { AWS_REGION: "from-env" },
      ignoredDotEnvLines: [],
    });
  });

  it("leaves out the lines earlier versions appended to .env, and lists them", () => {
    fs.writeFileSync(
      path.join(configPath, ".env"),
      `LOG_LEVEL=debug\n${legacyStartupBlock({ neptuneNotebook: "false", https: "true", graphExpHttps: "true" })}`,
    );

    const sources = readStartupSources({
      environment: {},
      configPath,
      configJsonPath,
    });

    expect(sources.dotEnv).toStrictEqual({ LOG_LEVEL: "debug" });
    expect(sources.ignoredDotEnvLines).toStrictEqual([{ first: 2, last: 7 }]);
  });

  it("reads every line of .env.local, even those earlier versions appended to .env", () => {
    fs.writeFileSync(
      path.join(configPath, ".env.local"),
      legacyStartupBlock({
        neptuneNotebook: "false",
        https: "false",
        graphExpHttps: "true",
      }),
    );

    expect(
      readStartupSources({ environment: {}, configPath, configJsonPath })
        .dotEnvLocal,
    ).toStrictEqual({
      NEPTUNE_NOTEBOOK: "false",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      GRAPH_EXP_HTTPS_CONNECTION: "true",
    });
  });

  it("reads no settings from a config.json that is a directory", () => {
    fs.mkdirSync(configJsonPath);

    expect(
      readStartupSources({ environment: {}, configPath, configJsonPath })
        .configJson,
    ).toStrictEqual({});
  });

  it.for<[string, string, string[]]>([
    [
      "https://ops:one@public:9250",
      "https://ops:one@public:9250",
      ["PUBLIC_OR_PROXY_ENDPOINT"],
    ],
    ["https://ops:one@public:9250", "https://ops:two@public:9250", []],
    ["https://ops:one@public:9250", "https://public:9250", []],
  ])(
    "for config.json's refused URL %j and the environment's %j, lists the settings whose texts match",
    ([configJsonUrl, environmentUrl, expected]) => {
      fs.writeFileSync(
        configJsonPath,
        JSON.stringify({ PUBLIC_OR_PROXY_ENDPOINT: configJsonUrl }),
      );

      const sources = readStartupSources({
        environment: { PUBLIC_OR_PROXY_ENDPOINT: environmentUrl },
        configPath,
        configJsonPath,
      });

      expect([...sources.refusedUrlsMatchingEnvironment]).toStrictEqual(
        expected,
      );
      expect(JSON.stringify(sources.configJson)).not.toContain("ops");
    },
  );

  it("throws for a .env it can't read, naming the file", () => {
    const dotEnvPath = path.join(configPath, ".env");
    fs.mkdirSync(dotEnvPath);

    const error = catchError(() =>
      readStartupSources({ environment: {}, configPath, configJsonPath }),
    );

    expect(error).toBeInstanceOf(StartupError);
    expect(error.message).toBe(unreadableFileMessage(dotEnvPath, "EISDIR"));
  });

  it("throws for a config.json that isn't plain JSON", () => {
    fs.writeFileSync(configJsonPath, '{\n  // a comment\n  "IAM": true\n}');

    const error = catchError(() =>
      readStartupSources({ environment: {}, configPath, configJsonPath }),
    );

    expect(error).toBeInstanceOf(ConfigJsonError);
    expect(error.message).toMatch(
      new RegExp(
        `^Graph Explorer can't start, because ${RegExp.escape(configJsonPath)} isn't valid JSON: [\\s\\S]+\\. config\\.json must be plain JSON, without comments or trailing commas\\.$`,
      ),
    );
  });

  it("leaves process.env as it was", () => {
    fs.writeFileSync(
      path.join(configPath, ".env"),
      "GE_STARTUP_SETTINGS_TEST=from-env\n",
    );
    const before = { ...process.env };

    readStartupSources({ environment: {}, configPath, configJsonPath });

    expect({ ...process.env }).toStrictEqual(before);
  });
});
