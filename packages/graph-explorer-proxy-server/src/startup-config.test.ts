import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { ConfigJsonError, parseConfigJson } from "./config-json.ts";
import {
  loadStartup,
  resolveStartupConfig,
  StartupError,
} from "./startup-config.ts";
import { catchError, legacyStartupBlock } from "./testing.ts";
import { conflictMessage } from "./testing/deployment-scenarios.ts";

type Inputs = {
  processEnv?: Record<string, string | undefined>;
  dotEnv?: string;
  dotEnvLocal?: string;
  configJson?: Record<string, unknown>;
  imageDefaults?: boolean;
};

/** Resolves the startup configuration with the image's defaults unless `imageDefaults` says otherwise. */
function resolve({
  processEnv = {},
  dotEnv,
  dotEnvLocal,
  configJson,
  imageDefaults = true,
}: Inputs = {}) {
  return resolveStartupConfig({
    processEnv,
    dotEnv,
    dotEnvLocal,
    configJson:
      configJson && parseConfigJson(JSON.stringify(configJson), "config.json"),
    imageDefaults,
  });
}

const db = "https://db:8182";

const logLevelMessage =
  'Invalid option: expected one of "fatal"|"error"|"warn"|"info"|"debug"|"trace"|"silent"';

const httpsOffNotice =
  "SSL disabled. Skipping self-signed certificate generation.";
const presetNotice =
  "Neptune Notebook preset enabled. Skipping self-signed certificate generation.";

describe("resolveStartupConfig", () => {
  it("defaults PROXY_SERVER_HTTPS_CONNECTION to true with imageDefaults and sets up the certificate", () => {
    const startup = resolve({ processEnv: { HOST: "localhost" } });

    expect(startup.env.PROXY_SERVER_HTTPS_CONNECTION).toBe(true);
    expect(startup.setUpCertificates).toBe(true);
    expect(startup.certificateHost).toBe("localhost");
  });

  it("defaults PROXY_SERVER_HTTPS_CONNECTION to false without imageDefaults", () => {
    const startup = resolve({ imageDefaults: false });

    expect(startup.env.PROXY_SERVER_HTTPS_CONNECTION).toBe(false);
    expect(startup.setUpCertificates).toBe(false);
    expect(startup.httpsNotice).toBe(httpsOffNotice);
  });

  // Each row's value is the opposite of every tier below the one it comes from.
  it.for<[string, Inputs, boolean]>([
    [
      "the environment over false",
      {
        processEnv: { PROXY_SERVER_HTTPS_CONNECTION: "false" },
        dotEnvLocal: "PROXY_SERVER_HTTPS_CONNECTION=true\n",
        configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
        dotEnv: "PROXY_SERVER_HTTPS_CONNECTION=true\n",
      },
      false,
    ],
    [
      ".env.local over false",
      {
        dotEnvLocal: "PROXY_SERVER_HTTPS_CONNECTION=false\n",
        configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
        dotEnv: "PROXY_SERVER_HTTPS_CONNECTION=true\n",
      },
      false,
    ],
    [
      "config.json over false",
      {
        configJson: { PROXY_SERVER_HTTPS_CONNECTION: false },
        dotEnv: "PROXY_SERVER_HTTPS_CONNECTION=true\n",
      },
      false,
    ],
    [
      ".env over false",
      { dotEnv: "PROXY_SERVER_HTTPS_CONNECTION=false\n" },
      false,
    ],
    ["the image default over true", {}, true],
    [
      "the environment over true",
      {
        processEnv: { PROXY_SERVER_HTTPS_CONNECTION: "true" },
        dotEnvLocal: "PROXY_SERVER_HTTPS_CONNECTION=false\n",
        configJson: { PROXY_SERVER_HTTPS_CONNECTION: false },
        dotEnv: "PROXY_SERVER_HTTPS_CONNECTION=false\n",
        imageDefaults: false,
      },
      true,
    ],
    [
      ".env.local over true",
      {
        dotEnvLocal: "PROXY_SERVER_HTTPS_CONNECTION=true\n",
        configJson: { PROXY_SERVER_HTTPS_CONNECTION: false },
        dotEnv: "PROXY_SERVER_HTTPS_CONNECTION=false\n",
        imageDefaults: false,
      },
      true,
    ],
    [
      "config.json over true",
      {
        configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
        dotEnv: "PROXY_SERVER_HTTPS_CONNECTION=false\n",
        imageDefaults: false,
      },
      true,
    ],
    [
      ".env over true",
      { dotEnv: "PROXY_SERVER_HTTPS_CONNECTION=true\n", imageDefaults: false },
      true,
    ],
  ])(
    "takes PROXY_SERVER_HTTPS_CONNECTION from %s",
    ([_source, inputs, expected]) => {
      const startup = resolve({
        ...inputs,
        processEnv: { HOST: "localhost", ...inputs.processEnv },
      });

      expect(startup.env.PROXY_SERVER_HTTPS_CONNECTION).toBe(expected);
      expect(startup.setUpCertificates).toBe(expected);
    },
  );

  it("takes PROXY_SERVER_LISTEN_ADDRESS from the environment over .env and .env.local", () => {
    const startup = resolve({
      processEnv: { PROXY_SERVER_LISTEN_ADDRESS: "::" },
      dotEnv: "PROXY_SERVER_LISTEN_ADDRESS=127.0.0.1\n",
      dotEnvLocal: "PROXY_SERVER_LISTEN_ADDRESS=192.0.2.10\n",
    });

    expect(startup.env.PROXY_SERVER_LISTEN_ADDRESS).toBe("::");
  });

  it("takes a Default Connection setting from the environment over config.json, and one config.json sets that the environment leaves out", () => {
    const json = resolve({
      processEnv: { GRAPH_CONNECTION_URL: db },
      configJson: {
        GRAPH_CONNECTION_URL: "https://other:8182",
        GRAPH_TYPE: "sparql",
      },
    }).defaultConnectionJson;

    expect(json).toContain(db);
    expect(json).toContain('"GRAPH_EXP_GRAPH_TYPE":"sparql"');
  });

  it("never takes NEPTUNE_NOTEBOOK or a Default Connection setting from .env or .env.local", () => {
    const text = `NEPTUNE_NOTEBOOK=true\nGRAPH_CONNECTION_URL=${db}\n`;
    const startup = resolve({ dotEnv: text, dotEnvLocal: text });

    expect(startup.env.NEPTUNE_NOTEBOOK).toBe(false);
    expect(startup.defaultConnectionJson).toBeUndefined();
  });

  describe("override warnings", () => {
    const precedenceLink =
      "https://aws.github.io/graph-explorer/references/configuration/#precedence";

    it("names a setting the environment sets to a different value than config.json, without either value", () => {
      const startup = resolve({
        processEnv: { GRAPH_CONNECTION_URL: "https://user:secret@env-db:8182" },
        configJson: { GRAPH_CONNECTION_URL: "https://config-db:8182" },
      });

      expect(startup.overrideWarnings).toStrictEqual([
        `GRAPH_CONNECTION_URL from the environment overrides config.json's value. Earlier versions used config.json's value. Remove GRAPH_CONNECTION_URL from the environment to use config.json's value, or from config.json to keep this one; see ${precedenceLink}`,
      ]);
    });

    it("says the certificate followed config.json for the HTTPS setting", () => {
      const startup = resolve({
        processEnv: { PROXY_SERVER_HTTPS_CONNECTION: "false" },
        configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
      });

      expect(startup.overrideWarnings).toStrictEqual([
        `PROXY_SERVER_HTTPS_CONNECTION from the environment overrides config.json's value. Earlier versions served with the environment's value but set up the certificate from config.json's. Remove PROXY_SERVER_HTTPS_CONNECTION from the environment to use config.json's value, or from config.json to keep this one; see ${precedenceLink}`,
      ]);
    });

    it("compares decoded values, so equal values in different text say nothing", () => {
      const startup = resolve({
        processEnv: {
          PROXY_SERVER_HTTPS_CONNECTION: "TRUE",
          USING_PROXY_SERVER: "True",
          IAM: "true",
        },
        configJson: {
          PROXY_SERVER_HTTPS_CONNECTION: true,
          USING_PROXY_SERVER: true,
          IAM: true,
        },
      });

      expect(startup.overrideWarnings).toStrictEqual([]);
    });

    it("says nothing about a setting only one source sets", () => {
      const startup = resolve({
        processEnv: { GRAPH_TYPE: "sparql" },
        configJson: { GRAPH_CONNECTION_URL: db },
      });

      expect(startup.overrideWarnings).toStrictEqual([]);
    });

    it("says nothing when .env.local or .env differs from config.json", () => {
      const startup = resolve({
        dotEnvLocal: "PROXY_SERVER_HTTPS_CONNECTION=false\n",
        dotEnv: "PROXY_SERVER_HTTPS_CONNECTION=false\n",
        configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
      });

      expect(startup.overrideWarnings).toStrictEqual([]);
    });
  });

  it("counts an empty value of a setting config.json can hold as unset", () => {
    const startup = resolve({
      imageDefaults: false,
      processEnv: {
        PROXY_SERVER_HTTPS_CONNECTION: "",
        GRAPH_CONNECTION_URL: "",
      },
      configJson: {
        PROXY_SERVER_HTTPS_CONNECTION: true,
        GRAPH_CONNECTION_URL: db,
      },
    });

    expect(startup.env.PROXY_SERVER_HTTPS_CONNECTION).toBe(true);
    expect(startup.defaultConnectionJson).toContain(db);
  });

  it("reads only the value that takes effect", () => {
    expect(
      resolve({
        processEnv: { LOG_LEVEL: "debug" },
        dotEnv: "LOG_LEVEL=verbose\n",
      }).env.LOG_LEVEL,
    ).toBe("debug");
  });

  it("stops startup listing every value that can't be read, at its key and source", () => {
    expect(() =>
      resolve({
        processEnv: { LOG_LEVEL: "verbose", PROXY_SERVER_PORT: "abc" },
      }),
    ).toThrow(
      new StartupError(
        `Failed to parse environment values\n✖ Must be a port number from 1 to 65535\n  → at PROXY_SERVER_PORT (environment)\n✖ ${logLevelMessage}\n  → at LOG_LEVEL (environment)`,
      ),
    );
  });

  it("names the file a value that can't be read is in", () => {
    expect(() => resolve({ dotEnv: "LOG_LEVEL=verbose\n" })).toThrow(
      new StartupError(
        `Failed to parse environment values\n✖ ${logLevelMessage}\n  → at LOG_LEVEL (.env)`,
      ),
    );
  });

  it("names where the HTTPS value that meets the preset came from", () => {
    expect(() =>
      resolve({
        processEnv: { NEPTUNE_NOTEBOOK: "true" },
        dotEnvLocal: "PROXY_SERVER_HTTPS_CONNECTION=true\n",
      }),
    ).toThrow(
      new StartupError(
        `Failed to parse environment values\n✖ ${conflictMessage}\n  → at PROXY_SERVER_HTTPS_CONNECTION (.env.local)`,
      ),
    );
  });

  it("ignores the lines earlier versions appended to .env and says which lines", () => {
    const startup = resolve({
      dotEnv:
        "PROXY_SERVER_HTTPS_CONNECTION=false\n" +
        legacyStartupBlock({
          neptuneNotebook: "false",
          https: "true",
          graphExpHttps: "true",
        }),
    });

    expect(startup.env.PROXY_SERVER_HTTPS_CONNECTION).toBe(false);
    expect(startup.ignoredLinesNotice).toBe(
      "Ignored lines 2-7 of .env, which earlier versions of Graph Explorer appended at each start. Startup now reads those settings directly, so you can delete the lines.",
    );
  });

  it("lists each stretch of ignored lines", () => {
    const block = legacyStartupBlock({
      neptuneNotebook: "false",
      https: "true",
      graphExpHttps: "true",
    });

    expect(
      resolve({
        dotEnv: `LOG_LEVEL=debug\n${block}LOG_STYLE=default\n${block}`,
      }).ignoredLinesNotice,
    ).toBe(
      "Ignored lines 2-7 and 9-14 of .env, which earlier versions of Graph Explorer appended at each start. Startup now reads those settings directly, so you can delete the lines.",
    );
  });

  it("says nothing about .env without appended lines", () => {
    expect(
      resolve({ dotEnv: "LOG_LEVEL=debug\n" }).ignoredLinesNotice,
    ).toBeUndefined();
  });

  it("holds the settings .env files give libraries, .env.local over .env, without the appended lines", () => {
    const { envFileValues } = resolve({
      dotEnv:
        "AWS_REGION=us-west-2\nLOG_STYLE=default\n" +
        legacyStartupBlock({
          neptuneNotebook: "false",
          https: "true",
          graphExpHttps: "true",
        }),
      dotEnvLocal: "LOG_STYLE=cloudwatch\n",
    });

    expect(envFileValues).toStrictEqual({
      AWS_REGION: "us-west-2",
      LOG_STYLE: "cloudwatch",
    });
  });

  it("names where each setting came from", () => {
    expect(
      resolve({
        processEnv: { HOST: "localhost" },
        dotEnv: "LOG_LEVEL=debug\n",
        dotEnvLocal: "LOG_STYLE=cloudwatch\n",
        configJson: { GRAPH_CONNECTION_URL: db },
      }).settingLines,
    ).toStrictEqual([
      "HOST=localhost (environment)",
      "PROXY_SERVER_LISTEN_ADDRESS=127.0.0.1 (default)",
      "NEPTUNE_NOTEBOOK=false (default)",
      "PROXY_SERVER_HTTPS_CONNECTION=true (image default)",
      "LOG_LEVEL=debug (.env)",
      "LOG_STYLE=cloudwatch (.env.local)",
      `GRAPH_CONNECTION_URL=${db} (config.json)`,
    ]);
  });

  it("names the preset", () => {
    const { settingLines } = resolve({
      processEnv: { NEPTUNE_NOTEBOOK: "true" },
    });

    expect(settingLines).toContain("NEPTUNE_NOTEBOOK=true (environment)");
    expect(settingLines).toContain(
      "PROXY_SERVER_PORT=9250 (Neptune Notebook preset)",
    );
  });

  it("lists origins with commas", () => {
    expect(
      resolve({
        processEnv: {
          PROXY_SERVER_ALLOWED_DB_ORIGINS:
            "https://a.example:8182, https://b.example:8182",
        },
      }).settingLines,
    ).toContain(
      "PROXY_SERVER_ALLOWED_DB_ORIGINS=https://a.example:8182,https://b.example:8182 (environment)",
    );
  });

  describe("under the preset", () => {
    it("serves HTTP on 9250 with cloudwatch logs and no certificate", () => {
      const startup = resolve({ processEnv: { NEPTUNE_NOTEBOOK: "true" } });

      expect(startup.env).toMatchObject({
        NEPTUNE_NOTEBOOK: true,
        PROXY_SERVER_HTTPS_CONNECTION: false,
        PROXY_SERVER_PORT: 9250,
        LOG_STYLE: "cloudwatch",
      });
      expect(startup.setUpCertificates).toBe(false);
      expect(startup.httpsNotice).toBe(presetNotice);
    });

    it("yields to .env.local and wins over .env", () => {
      const { env } = resolve({
        processEnv: { NEPTUNE_NOTEBOOK: "true" },
        dotEnvLocal: "LOG_STYLE=default\n",
        dotEnv: "PROXY_SERVER_PORT=8081\nPROXY_SERVER_HTTPS_CONNECTION=true\n",
      });

      expect(env.LOG_STYLE).toBe("default");
      expect(env.PROXY_SERVER_PORT).toBe(9250);
      expect(env.PROXY_SERVER_HTTPS_CONNECTION).toBe(false);
    });

    it("leaves its port out when the environment sets PROXY_SERVER_HTTP_PORT", () => {
      const { env } = resolve({
        processEnv: {
          NEPTUNE_NOTEBOOK: "true",
          PROXY_SERVER_HTTP_PORT: "8080",
        },
      });

      expect(env).not.toHaveProperty("PROXY_SERVER_PORT");
      expect(env.PROXY_SERVER_HTTP_PORT).toBe(8080);
    });

    it("keeps config.json's HTTPS true, which stops startup", () => {
      const error = catchError(() =>
        resolve({
          processEnv: { NEPTUNE_NOTEBOOK: "true" },
          configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
        }),
      );

      expect(error).toBeInstanceOf(StartupError);
      expect(error.message).toContain(conflictMessage);
    });

    it("applies from config.json in any letter case", () => {
      const startup = resolve({ configJson: { NEPTUNE_NOTEBOOK: "True" } });

      expect(startup.env.NEPTUNE_NOTEBOOK).toBe(true);
      expect(startup.env.PROXY_SERVER_PORT).toBe(9250);
      expect(startup.setUpCertificates).toBe(false);
    });

    it("applies from the environment only for an exact true", () => {
      const startup = resolve({ processEnv: { NEPTUNE_NOTEBOOK: "True" } });

      expect(startup.env.NEPTUNE_NOTEBOOK).toBe(false);
      expect(startup.setUpCertificates).toBe(true);
    });

    it("yields to -e NEPTUNE_NOTEBOOK=false over config.json's true", () => {
      expect(
        resolve({
          processEnv: { NEPTUNE_NOTEBOOK: "false" },
          configJson: { NEPTUNE_NOTEBOOK: true },
        }).env.NEPTUNE_NOTEBOOK,
      ).toBe(false);
    });
  });

  describe("certificate host", () => {
    it("never comes from .env", () => {
      expect(
        resolve({ dotEnv: "HOST=from-file\n" }).certificateHost,
      ).toBeUndefined();
    });

    it("is unset when the environment's is empty", () => {
      expect(resolve({ processEnv: { HOST: "" } }).certificateHost).toBe(
        undefined,
      );
    });
  });

  describe("from source", () => {
    it("reads config.json and serves its Default Connection", () => {
      expect(
        resolve({
          imageDefaults: false,
          configJson: { GRAPH_CONNECTION_URL: db },
        }).defaultConnectionJson,
      ).toContain(db);
    });

    it("sets up the certificate when HTTPS is on", () => {
      const startup = resolve({
        imageDefaults: false,
        processEnv: {
          PROXY_SERVER_HTTPS_CONNECTION: "true",
          HOST: "localhost",
        },
      });

      expect(startup.setUpCertificates).toBe(true);
      expect(startup.certificateHost).toBe("localhost");
    });

    it("applies the preset", () => {
      expect(
        resolve({
          imageDefaults: false,
          processEnv: { NEPTUNE_NOTEBOOK: "true" },
        }).env.PROXY_SERVER_PORT,
      ).toBe(9250);
    });
  });
});

describe("loadStartup", () => {
  let workDir: string;
  let configPath: string;
  let configJsonPath: string;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-startup-config-"));
    configPath = path.join(workDir, "config");
    fs.mkdirSync(configPath);
    configJsonPath = path.join(workDir, "config.json");
  });

  afterEach(() => {
    fs.chmodSync(configPath, 0o755);
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  function load(
    processEnv: Record<string, string | undefined> = {},
    imageDefaults = true,
  ) {
    return loadStartup({
      processEnv,
      configPath,
      configJsonPath,
      imageDefaults,
    });
  }

  it("reads .env from a custom configuration folder", () => {
    fs.writeFileSync(path.join(configPath, ".env"), "LOG_LEVEL=debug\n");

    expect(load({ CONFIGURATION_FOLDER_PATH: configPath }).env.LOG_LEVEL).toBe(
      "debug",
    );
  });

  it("starts without a .env", () => {
    expect(load().env.PROXY_SERVER_HTTPS_CONNECTION).toBe(true);
  });

  it.for([".env", ".env.local"])(
    "stops startup for a %s it can't read, naming the file and the error code",
    file => {
      const filePath = path.join(configPath, file);
      fs.mkdirSync(filePath);

      expect(() => load()).toThrow(
        new StartupError(
          `Graph Explorer can't read ${filePath} (EISDIR). Fix the file or remove it.`,
        ),
      );
    },
  );

  it("reads config.json with imageDefaults", () => {
    fs.writeFileSync(
      configJsonPath,
      `{
  "PROXY_SERVER_HTTPS_CONNECTION": false,
  "GRAPH_CONNECTION_URL": "${db}"
}`,
    );

    const startup = load();

    expect(startup.env.PROXY_SERVER_HTTPS_CONNECTION).toBe(false);
    expect(startup.defaultConnectionJson).toContain(db);
  });

  it("reads config.json without imageDefaults", () => {
    fs.writeFileSync(
      configJsonPath,
      `{"PROXY_SERVER_HTTPS_CONNECTION": false, "GRAPH_CONNECTION_URL": "${db}"}`,
    );

    expect(load({}, false).defaultConnectionJson).toContain(db);
  });

  it("ignores a config.json that is a directory, as Docker creates at a missing bind source", () => {
    fs.mkdirSync(configJsonPath);

    expect(load().env.PROXY_SERVER_HTTPS_CONNECTION).toBe(true);
  });

  it("stops startup for a config.json that isn't JSON, naming the file", () => {
    fs.writeFileSync(configJsonPath, "not json");

    expect(() => load()).toThrow(ConfigJsonError);
    expect(() => load()).toThrow(
      new RegExp(
        `^${RegExp.escape(configJsonPath)} isn't valid JSON, so Graph Explorer can't read its settings: [\\s\\S]+\\. config\\.json must be plain JSON, without comments or trailing commas\\.$`,
      ),
    );
  });

  /**
   * BACKWARD COMPATIBILITY — LEGACY DEPLOYMENT INPUT
   *
   * Older deployments set `PUBLIC_OR_PROXY_ENDPOINT` and `USING_PROXY_SERVER`
   * in `config.json`, with the boolean values JSON gives, instead of the
   * current `GRAPH_CONNECTION_URL`. The served Default Connection must keep
   * resolving them, and must never carry `PUBLIC_OR_PROXY_ENDPOINT` into a
   * proxied connection.
   *
   * DO NOT delete or weaken these tests without confirming that no deployment
   * still in the wild sets these legacy keys in `config.json`.
   */
  describe("backward compatibility: legacy connection settings in config.json", () => {
    function servedDefaultConnection(
      settings: Record<string, unknown>,
    ): unknown {
      fs.writeFileSync(configJsonPath, JSON.stringify(settings));
      const json = load().defaultConnectionJson;
      return json === undefined ? undefined : JSON.parse(json);
    }

    it("serves a direct connection to PUBLIC_OR_PROXY_ENDPOINT for USING_PROXY_SERVER false", () => {
      expect(
        servedDefaultConnection({
          USING_PROXY_SERVER: false,
          PUBLIC_OR_PROXY_ENDPOINT: "https://from-config:9250",
        }),
      ).toStrictEqual({
        GRAPH_EXP_CONNECTION_URL: "https://from-config:9250",
        GRAPH_EXP_USING_PROXY_SERVER: false,
      });
    });

    it("serves a proxied connection to GRAPH_CONNECTION_URL for USING_PROXY_SERVER true", () => {
      expect(
        servedDefaultConnection({
          USING_PROXY_SERVER: true,
          GRAPH_CONNECTION_URL: db,
          PUBLIC_OR_PROXY_ENDPOINT: "https://from-config:9250",
        }),
      ).toStrictEqual({
        GRAPH_EXP_CONNECTION_URL: db,
        GRAPH_EXP_SERVICE_TYPE: "neptune-db",
        GRAPH_EXP_IAM: false,
        GRAPH_EXP_AWS_REGION: "",
        GRAPH_EXP_USING_PROXY_SERVER: true,
      });
    });
  });

  it("stops startup when the configuration folder doesn't exist", () => {
    const missing = path.join(workDir, "missing");

    expect(() =>
      loadStartup({
        processEnv: { CONFIGURATION_FOLDER_PATH: missing },
        configPath: missing,
        configJsonPath,
        imageDefaults: true,
      }),
    ).toThrow(
      new StartupError(
        `Configuration folder does not exist: CONFIGURATION_FOLDER_PATH="${missing}"`,
      ),
    );
    expect(() =>
      loadStartup({
        processEnv: {},
        configPath: missing,
        configJsonPath,
        imageDefaults: true,
      }),
    ).toThrow(
      `Configuration folder does not exist: default config path "${missing}"`,
    );
  });

  it("stops startup with the environment parse failure", () => {
    expect(() =>
      load({ NEPTUNE_NOTEBOOK: "true", PROXY_SERVER_HTTPS_CONNECTION: "true" }),
    ).toThrow(conflictMessage);
    expect(() => load({ PROXY_SERVER_HTTPS_CONNECTION: "yes" })).toThrow(
      "Failed to parse environment values",
    );
  });

  it("stops startup when config.json's NEPTUNE_NOTEBOOK in another letter case meets HTTPS", () => {
    fs.writeFileSync(
      configJsonPath,
      JSON.stringify({
        NEPTUNE_NOTEBOOK: "True",
        PROXY_SERVER_HTTPS_CONNECTION: true,
      }),
    );

    expect(() => load()).toThrow(conflictMessage);
  });

  it("changes neither the process environment nor the configuration folder", ({
    skip,
  }) => {
    // Root ignores file permissions, so chmod can't make anything read-only.
    skip(process.getuid?.() === 0);
    fs.writeFileSync(
      path.join(configPath, ".env"),
      `LOG_LEVEL=debug${legacyStartupBlock({ neptuneNotebook: "false", https: "true", graphExpHttps: "true" })}`,
    );
    fs.writeFileSync(configJsonPath, '{"NEPTUNE_NOTEBOOK": true}');
    fs.chmodSync(configPath, 0o555);
    const processEnv = { HOST: "my-host", LOG_STYLE: "default" };
    const folderBefore = fs.readFileSync(
      path.join(configPath, ".env"),
      "utf-8",
    );

    load(processEnv);

    expect(processEnv).toStrictEqual({ HOST: "my-host", LOG_STYLE: "default" });
    expect(fs.readdirSync(configPath)).toStrictEqual([".env"]);
    expect(fs.readFileSync(path.join(configPath, ".env"), "utf-8")).toBe(
      folderBefore,
    );
  });
});
