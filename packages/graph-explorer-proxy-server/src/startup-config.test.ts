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
import { legacyStartupBlock } from "./testing.ts";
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

describe("resolveStartupConfig with imageDefaults", () => {
  it("defaults PROXY_SERVER_HTTPS_CONNECTION to true and sets up the certificate", () => {
    const startup = resolve({ processEnv: { HOST: "localhost" } });

    expect(startup.serverEnv.PROXY_SERVER_HTTPS_CONNECTION).toBe("true");
    expect(startup.setUpCertificates).toBe(true);
    expect(startup.certificateHost).toBe("localhost");
  });

  it("takes PROXY_SERVER_LISTEN_ADDRESS from the environment over .env and .env.local", () => {
    const startup = resolve({
      processEnv: { PROXY_SERVER_LISTEN_ADDRESS: "::" },
      dotEnv: "PROXY_SERVER_LISTEN_ADDRESS=127.0.0.1\n",
      dotEnvLocal: "PROXY_SERVER_LISTEN_ADDRESS=192.0.2.10\n",
    });

    expect(startup.serverEnv.PROXY_SERVER_LISTEN_ADDRESS).toBe("::");
  });

  it("serves the environment's connection settings without a config.json", () => {
    expect(
      resolve({ processEnv: { GRAPH_CONNECTION_URL: db, IAM: "true" } })
        .defaultConnectionJson,
    ).toContain('"GRAPH_EXP_IAM":true,');
  });

  it("lets config.json replace every key it can hold, even one it leaves out", () => {
    const startup = resolve({
      processEnv: {
        GRAPH_CONNECTION_URL: db,
        NEPTUNE_NOTEBOOK: "true",
        PROXY_SERVER_HTTPS_CONNECTION: "false",
      },
      configJson: { GRAPH_TYPE: "gremlin" },
    });

    expect(startup.defaultConnectionJson).toBeUndefined();
    expect(startup.serverEnv.NEPTUNE_NOTEBOOK).toBe("false");
    expect(startup.setUpCertificates).toBe(true);
  });

  it("passes the environment to the server over config.json", () => {
    expect(
      resolve({
        processEnv: { PROXY_SERVER_HTTPS_CONNECTION: "false" },
        configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
      }).serverEnv.PROXY_SERVER_HTTPS_CONNECTION,
    ).toBe("false");
  });

  it("gives the server NEPTUNE_NOTEBOOK from the block, over a line in .env", () => {
    expect(
      resolve({ dotEnv: "NEPTUNE_NOTEBOOK=true\n" }).serverEnv.NEPTUNE_NOTEBOOK,
    ).toBe("false");
  });

  it("applies the preset's port and log style from the block over .env, and yields to .env.local", () => {
    const { serverEnv } = resolve({
      processEnv: { NEPTUNE_NOTEBOOK: "true" },
      dotEnv: "PROXY_SERVER_PORT=8081\nLOG_STYLE=default\n",
      dotEnvLocal: "LOG_STYLE=default\n",
    });

    expect(serverEnv).toMatchObject({
      NEPTUNE_NOTEBOOK: "true",
      PROXY_SERVER_PORT: "9250",
      LOG_STYLE: "default",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
    });
  });

  it("holds the settings dotenv loaded into process.env: mounted lines, then the block over them, then .env.local over both", () => {
    const { envFileValues } = resolve({
      dotEnv:
        "AWS_REGION=us-west-2\nLOG_STYLE=default\nNEPTUNE_NOTEBOOK=true\nPROXY_SERVER_PORT=8081\n",
      dotEnvLocal: "LOG_STYLE=cloudwatch\nLOG_LEVEL=debug\n",
    });

    expect(envFileValues).toStrictEqual({
      AWS_REGION: "us-west-2",
      LOG_STYLE: "cloudwatch",
      LOG_LEVEL: "debug",
      PROXY_SERVER_PORT: "8081",
      NEPTUNE_NOTEBOOK: "false",
      PROXY_SERVER_HTTPS_CONNECTION: "true",
      GRAPH_EXP_HTTPS_CONNECTION: "true",
    });
  });

  describe("under the preset", () => {
    it("leaves the preset's port out when the environment sets PROXY_SERVER_HTTP_PORT", () => {
      const { serverEnv, envFileValues } = resolve({
        processEnv: {
          NEPTUNE_NOTEBOOK: "true",
          PROXY_SERVER_HTTP_PORT: "8080",
        },
      });

      expect(envFileValues).not.toHaveProperty("PROXY_SERVER_PORT");
      expect(serverEnv).not.toHaveProperty("PROXY_SERVER_PORT");
      expect(serverEnv.PROXY_SERVER_HTTP_PORT).toBe("8080");
    });

    it("writes the preset's port when the environment's PROXY_SERVER_PORT is empty", () => {
      expect(
        resolve({
          processEnv: { NEPTUNE_NOTEBOOK: "true", PROXY_SERVER_PORT: "" },
        }).envFileValues.PROXY_SERVER_PORT,
      ).toBe("9250");
    });

    it.for([
      ["yes", "false"],
      ["null", "false"],
      ["0", "false"],
      ["TRUE", "TRUE"],
    ])(
      "holds an HTTPS of %s from the environment as %s in the .env settings",
      ([value, written]) => {
        expect(
          resolve({
            processEnv: {
              NEPTUNE_NOTEBOOK: "true",
              PROXY_SERVER_HTTPS_CONNECTION: value,
            },
          }).envFileValues.PROXY_SERVER_HTTPS_CONNECTION,
        ).toBe(written);
      },
    );
  });

  it.for<[string, Inputs]>([
    [
      "-e",
      {
        processEnv: {
          NEPTUNE_NOTEBOOK: "true",
          GRAPH_EXP_HTTPS_CONNECTION: "true",
        },
      },
    ],
    [
      "config.json",
      {
        configJson: {
          NEPTUNE_NOTEBOOK: true,
          GRAPH_EXP_HTTPS_CONNECTION: true,
        },
      },
    ],
  ])(
    "holds the preset's GRAPH_EXP_HTTPS_CONNECTION=false in the .env settings over a true from %s",
    ([_source, inputs]) => {
      expect(resolve(inputs).envFileValues.GRAPH_EXP_HTTPS_CONNECTION).toBe(
        "false",
      );
    },
  );

  describe("certificate setup", () => {
    it("happens for one exact true line", () => {
      expect(
        resolve({ processEnv: { PROXY_SERVER_HTTPS_CONNECTION: "true" } })
          .setUpCertificates,
      ).toBe(true);
    });

    it("doesn't happen for a value that only reads as true", () => {
      expect(
        resolve({ processEnv: { PROXY_SERVER_HTTPS_CONNECTION: "TRUE" } })
          .setUpCertificates,
      ).toBe(false);
    });

    it("doesn't happen when .env holds its own HTTPS line", () => {
      expect(
        resolve({ dotEnv: "PROXY_SERVER_HTTPS_CONNECTION=true\n" })
          .setUpCertificates,
      ).toBe(false);
    });

    it("doesn't happen when .env holds a block from an earlier start", () => {
      expect(
        resolve({
          dotEnv: legacyStartupBlock({
            neptuneNotebook: "false",
            https: "true",
            graphExpHttps: "true",
          }),
        }).setUpCertificates,
      ).toBe(false);
    });

    it("doesn't happen under the preset", () => {
      expect(
        resolve({
          processEnv: {
            NEPTUNE_NOTEBOOK: "true",
            PROXY_SERVER_HTTPS_CONNECTION: "true",
          },
        }).setUpCertificates,
      ).toBe(false);
    });

    it("comes from config.json's HTTPS setting, not the environment's", () => {
      expect(
        resolve({
          processEnv: { PROXY_SERVER_HTTPS_CONNECTION: "true" },
          configJson: { PROXY_SERVER_HTTPS_CONNECTION: false },
        }).setUpCertificates,
      ).toBe(false);
    });
  });

  describe("HTTPS notice", () => {
    it("is unset when the certificate is set up", () => {
      expect(resolve().httpsNotice).toBeUndefined();
    });

    it("says SSL is disabled when HTTPS is off", () => {
      expect(
        resolve({ processEnv: { PROXY_SERVER_HTTPS_CONNECTION: "false" } })
          .httpsNotice,
      ).toBe("SSL disabled. Skipping self-signed certificate generation.");
    });

    it("names the preset under the preset", () => {
      expect(
        resolve({ processEnv: { NEPTUNE_NOTEBOOK: "true" } }).httpsNotice,
      ).toBe(
        "Neptune Notebook preset enabled. Skipping self-signed certificate generation.",
      );
    });
  });

  describe("NEPTUNE_NOTEBOOK in any letter case", () => {
    it("applies the preset from config.json", () => {
      const startup = resolve({ configJson: { NEPTUNE_NOTEBOOK: "True" } });

      expect(startup.serverEnv.NEPTUNE_NOTEBOOK).toBe("true");
      expect(startup.serverEnv.PROXY_SERVER_PORT).toBe("9250");
      expect(startup.setUpCertificates).toBe(false);
    });

    it("doesn't apply the preset from the environment, which takes only an exact true", () => {
      const startup = resolve({ processEnv: { NEPTUNE_NOTEBOOK: "True" } });

      expect(startup.serverEnv.NEPTUNE_NOTEBOOK).toBe("True");
      expect(startup.setUpCertificates).toBe(true);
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
});

describe("resolveStartupConfig from source", () => {
  it("reads the environment, then .env.local, then .env", () => {
    const { serverEnv, envFileValues } = resolve({
      imageDefaults: false,
      processEnv: { LOG_LEVEL: "debug" },
      dotEnv: "LOG_LEVEL=info\nLOG_STYLE=cloudwatch\nPROXY_SERVER_PORT=8081\n",
      dotEnvLocal: "LOG_STYLE=default\nLOG_LEVEL=warn\n",
    });

    expect(serverEnv).toStrictEqual({
      LOG_LEVEL: "debug",
      LOG_STYLE: "default",
      PROXY_SERVER_PORT: "8081",
    });
    expect(envFileValues).toStrictEqual({
      LOG_LEVEL: "warn",
      LOG_STYLE: "default",
      PROXY_SERVER_PORT: "8081",
    });
  });

  it("serves no Default Connection, sets up no certificate, and appends nothing", () => {
    expect(
      resolve({
        imageDefaults: false,
        processEnv: { GRAPH_CONNECTION_URL: db, HOST: "localhost" },
      }),
    ).toStrictEqual({
      serverEnv: { GRAPH_CONNECTION_URL: db, HOST: "localhost" },
      envFileValues: {},
      defaultConnectionJson: undefined,
      setUpCertificates: false,
      certificateHost: undefined,
      httpsNotice: undefined,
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

    const { env, startup } = load();

    expect(env.PROXY_SERVER_HTTPS_CONNECTION).toBe(false);
    expect(startup.defaultConnectionJson).toContain(db);
  });

  it("never reads config.json from source", () => {
    fs.writeFileSync(configJsonPath, '{"NEPTUNE_NOTEBOOK": true');

    const { env, startup } = load({}, false);

    expect(env.NEPTUNE_NOTEBOOK).toBe(false);
    expect(startup.defaultConnectionJson).toBeUndefined();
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
      const json = load().startup.defaultConnectionJson;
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
    expect(() => load({ PROXY_SERVER_HTTPS_CONNECTION: "" })).toThrow(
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
