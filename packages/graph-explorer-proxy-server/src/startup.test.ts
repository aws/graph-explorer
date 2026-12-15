import fs from "fs";
import os from "os";
import path from "path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";

import { exportFileSettings, loadStartup } from "./startup.ts";
import { legacyStartupBlock } from "./testing.ts";

const appendedBlock = legacyStartupBlock({
  neptuneNotebook: "false",
  https: "false",
  graphExpHttps: "true",
});

describe("loadStartup", () => {
  let tmpDir: string;
  let configPath: string;
  let configJsonPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-startup-"));
    configPath = path.join(tmpDir, "config");
    fs.mkdirSync(configPath);
    configJsonPath = path.join(tmpDir, "config.json");
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function start(environment: Record<string, string> = {}) {
    return loadStartup({
      environment,
      configPath,
      configJsonPath,
      useImageDefaults: true,
    });
  }

  function writeDotEnv(text: string) {
    fs.writeFileSync(path.join(configPath, ".env"), text);
  }

  function writeDefaultConnectionFile() {
    fs.writeFileSync(
      path.join(configPath, "defaultConnection.json"),
      JSON.stringify({ GRAPH_EXP_CONNECTION_URL: "https://mounted:8182" }),
    );
  }

  it("ignores the lines earlier versions appended to .env, with a warning", () => {
    writeDotEnv(`LOG_LEVEL=debug\n${appendedBlock}`);

    const startup = start();

    expect(startup.sources.ignoredDotEnvLines).toStrictEqual([
      { first: 2, last: 7 },
    ]);
    expect(startup.env.PROXY_SERVER_HTTPS_CONNECTION).toBe(true);
    expect(startup.env.LOG_LEVEL).toBe("debug");
    expect(startup.warnings).toStrictEqual([
      "Ignored lines 2-7 of .env, which earlier versions of Graph Explorer added at every start. You can delete them.",
    ]);
  });

  it("lists the warnings for the .env lines, the ports, and the Default Connection, in that order, with none for a HOST in .env", () => {
    writeDotEnv(`HOST=graph.example.com\n${appendedBlock}`);

    const startup = start({
      PROXY_SERVER_HTTPS_PORT: "8443",
      PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182",
      USING_PROXY_SERVER: "true",
    });

    expect(startup.warnings).toStrictEqual([
      "Ignored lines 2-7 of .env, which earlier versions of Graph Explorer added at every start. You can delete them.",
      "PROXY_SERVER_HTTPS_PORT is deprecated. Use PROXY_SERVER_PORT instead.",
      "There's no Default Connection, because USING_PROXY_SERVER, set in the environment, is true but GRAPH_CONNECTION_URL isn't set. Set GRAPH_CONNECTION_URL, or set USING_PROXY_SERVER to false to connect directly to PUBLIC_OR_PROXY_ENDPOINT.",
    ]);
  });

  describe("configJson", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    /** Makes the `count`th look at config.json find nothing, as if the file weren't there yet or were gone by then. */
    function missConfigJsonOnLook(count: number) {
      const statSync = fs.statSync;
      let looks = 0;
      vi.spyOn(fs, "statSync").mockImplementation(
        (filePath: fs.PathLike, options?: fs.StatSyncOptions) => {
          if (filePath === configJsonPath && ++looks === count) {
            throw Object.assign(new Error("not there"), { code: "ENOENT" });
          }
          return statSync(filePath, options);
        },
      );
    }

    it("names the config.json it read, even one that appears after startup first looks for it", () => {
      fs.writeFileSync(
        configJsonPath,
        JSON.stringify({ HOST: "config.example.com" }),
      );
      missConfigJsonOnLook(1);

      const startup = start();

      expect(startup.settingsSummary).toContain(
        `  Config file: ${configJsonPath}\n`,
      );
      expect(startup.env.HOST).toBe("config.example.com");
    });

    it("says it found no config.json when the file goes before startup reads it", () => {
      fs.writeFileSync(
        configJsonPath,
        JSON.stringify({ HOST: "config.example.com" }),
      );
      missConfigJsonOnLook(2);

      const startup = start();

      expect(startup.settingsSummary).toContain(
        `  Config file: none found at ${configJsonPath}\n`,
      );
      expect(startup.env.HOST).toBeUndefined();
    });

    it("names every place it looked when the config.json it found goes before startup reads it", () => {
      fs.writeFileSync(
        configJsonPath,
        JSON.stringify({ HOST: "config.example.com" }),
      );
      missConfigJsonOnLook(2);

      const startup = start({ CONFIGURATION_FOLDER_PATH: configPath });

      expect(startup.settingsSummary).toContain(
        `  Config file: none found at ${path.join(configPath, "config.json")} or ${configJsonPath}\n`,
      );
      expect(startup.env.HOST).toBeUndefined();
    });
  });

  it("starts with a warning for a Default Connection value it can't use when no source names a URL", () => {
    const startup = start({ GRAPH_EXP_NODE_EXPANSION_LIMIT: "0" });

    expect(startup.defaultConnection).toStrictEqual({ kind: "not-configured" });
    expect(startup.warnings).toStrictEqual([
      "Graph Explorer ignores GRAPH_EXP_NODE_EXPANSION_LIMIT, set in the environment, because no source sets GRAPH_CONNECTION_URL or PUBLIC_OR_PROXY_ENDPOINT. Fix or remove it, since it stops startup once one is set: GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0.",
    ]);
  });

  it("warns when the environment overrides a different config.json value", () => {
    fs.writeFileSync(
      configJsonPath,
      JSON.stringify({ PROXY_SERVER_HTTPS_CONNECTION: false }),
    );

    const startup = start({ PROXY_SERVER_HTTPS_CONNECTION: "true" });

    expect(startup.warnings).toStrictEqual([
      "PROXY_SERVER_HTTPS_CONNECTION from the environment overrides a different value in config.json.",
    ]);
  });

  describe("settingsSummary", () => {
    function settingsSummary(environment: Record<string, string> = {}) {
      writeDotEnv("LOG_LEVEL=debug\n");
      return start({ GRAPH_CONNECTION_URL: "https://db:8182", ...environment })
        .settingsSummary;
    }

    it("summarizes each setting's value and source, grouped, in order", () => {
      expect(settingsSummary()).toBe(
        [
          "Startup settings",
          "",
          "Server",
          "  Listen address: ::  (image defaults)",
          "  HTTPS: on  (image defaults)",
          "  Port: 443  (HTTPS default)",
          "  Log level: debug  (.env, LOG_LEVEL)",
          "  Log style: default  (default)",
          `  Config folder: ${configPath}  (default)`,
          `  Config file: none found at ${configJsonPath}`,
          "  Not set: HOST, PROXY_SERVER_CORS_ORIGIN, PROXY_SERVER_ALLOWED_DB_ORIGINS",
          "",
          "Default Connection",
          "  URL: https://db:8182  (environment, GRAPH_CONNECTION_URL)",
          "  Service: neptune-db  (default)",
          "  Through proxy: yes  (default)",
          "  IAM signing: off  (default)",
          "  Not set: GRAPH_TYPE, GRAPH_EXP_FETCH_REQUEST_TIMEOUT, GRAPH_EXP_NODE_EXPANSION_LIMIT",
        ].join("\n"),
      );
    });

    it("names the environment as where the configuration folder came from, and both places it looked for config.json", () => {
      expect(
        settingsSummary({ CONFIGURATION_FOLDER_PATH: configPath }),
      ).toContain(
        `  Config folder: ${configPath}  (environment, CONFIGURATION_FOLDER_PATH)\n` +
          `  Config file: none found at ${path.join(configPath, "config.json")} or ${configJsonPath}\n`,
      );
    });

    it("names the configuration folder's config.json as the one it read", () => {
      const folderConfigJsonPath = path.join(configPath, "config.json");
      fs.writeFileSync(folderConfigJsonPath, "{}");

      expect(
        settingsSummary({ CONFIGURATION_FOLDER_PATH: configPath }),
      ).toContain(`  Config file: ${folderConfigJsonPath}\n`);
    });

    it("says when the environment overrides config.json, and logs a URL without its query string", () => {
      fs.writeFileSync(
        configJsonPath,
        JSON.stringify({
          GRAPH_CONNECTION_URL: "https://config:8182",
          IAM: true,
          AWS_REGION: "us-east-1",
        }),
      );

      const summary = settingsSummary({
        GRAPH_CONNECTION_URL: "https://db:8182/gremlin?token=SECRET",
      });

      expect(summary).toContain(
        "  URL: https://db:8182/gremlin  (environment, overrides config.json, GRAPH_CONNECTION_URL)",
      );
      expect(summary).toContain(
        "  IAM signing: on, us-east-1  (config.json, IAM, AWS_REGION)",
      );
      expect(summary).not.toContain("SECRET");
    });

    it("logs a direct connection's URL from PUBLIC_OR_PROXY_ENDPOINT without its fragment", () => {
      const summary = start({
        PUBLIC_OR_PROXY_ENDPOINT: "https://public:9250/#token=SECRET",
      }).settingsSummary;

      expect(summary).toContain(
        "  URL: https://public:9250  (environment, PUBLIC_OR_PROXY_ENDPOINT)\n",
      );
      expect(summary).not.toContain("SECRET");
    });

    it("says when the environment overrides a server setting in config.json", () => {
      fs.writeFileSync(
        configJsonPath,
        JSON.stringify({ HOST: "config.example.com" }),
      );

      expect(settingsSummary({ HOST: "env.example.com" })).toContain(
        "  Host: env.example.com  (environment, overrides config.json, HOST)\n",
      );
    });

    it("shows the deprecated HTTPS port and the port it picks", () => {
      const summary = settingsSummary({ PROXY_SERVER_HTTPS_PORT: "8443" });

      expect(summary).toContain(
        "  Port: 8443  (environment, PROXY_SERVER_HTTPS_PORT)\n",
      );
      expect(summary).toContain(
        "  HTTPS port (deprecated): 8443  (environment, PROXY_SERVER_HTTPS_PORT)\n",
      );
    });

    it("shows the query language, request timeout, and expansion limit", () => {
      const summary = settingsSummary({
        GRAPH_TYPE: "gremlin",
        GRAPH_EXP_FETCH_REQUEST_TIMEOUT: "30000",
        GRAPH_EXP_NODE_EXPANSION_LIMIT: "500",
      });

      expect(summary).toContain(
        "  Query language: gremlin  (environment, GRAPH_TYPE)\n",
      );
      expect(summary).toContain(
        "  Request timeout: 30000 ms  (environment, GRAPH_EXP_FETCH_REQUEST_TIMEOUT)\n",
      );
      expect(summary).toMatch(
        /\n {2}Expansion limit: 500 {2}\(environment, GRAPH_EXP_NODE_EXPANSION_LIMIT\)$/,
      );
      expect(summary).not.toContain("Not set: GRAPH_TYPE");
    });

    it("names SERVICE_TYPE's source for a direct connection's query language that follows from it", () => {
      fs.writeFileSync(
        configJsonPath,
        JSON.stringify({ SERVICE_TYPE: "neptune-db" }),
      );

      const summary = start({
        PUBLIC_OR_PROXY_ENDPOINT: "https://public:9250",
        SERVICE_TYPE: "neptune-graph",
      }).settingsSummary;

      expect(summary).toContain(
        "  Query language: openCypher  (SERVICE_TYPE default, environment, overrides config.json, SERVICE_TYPE)\n",
      );
    });

    function connectionGroup(summary: string) {
      return summary.slice(summary.indexOf("Default Connection"));
    }

    it("lists the settings a direct connection ignores", () => {
      const summary = start({
        PUBLIC_OR_PROXY_ENDPOINT: "https://public:9250",
        SERVICE_TYPE: "neptune-db",
        IAM: "true",
        AWS_REGION: "us-east-1",
      }).settingsSummary;

      expect(connectionGroup(summary)).toBe(
        [
          "Default Connection",
          "  URL: https://public:9250  (environment, PUBLIC_OR_PROXY_ENDPOINT)",
          "  Through proxy: no  (default)",
          "  Ignored for a direct connection: SERVICE_TYPE, IAM, AWS_REGION",
          "  Not set: GRAPH_TYPE, GRAPH_EXP_FETCH_REQUEST_TIMEOUT, GRAPH_EXP_NODE_EXPANSION_LIMIT",
        ].join("\n"),
      );
    });

    it("lists defaultConnection.json in the config folder as ignored, sourced to the URL setting the connection uses", () => {
      writeDefaultConnectionFile();

      const summary = start({
        PUBLIC_OR_PROXY_ENDPOINT: "https://public:9250",
      }).settingsSummary;

      expect(connectionGroup(summary)).toBe(
        [
          "Default Connection",
          "  URL: https://public:9250  (environment, PUBLIC_OR_PROXY_ENDPOINT)",
          "  Ignored file: defaultConnection.json in the config folder  (environment, PUBLIC_OR_PROXY_ENDPOINT)",
          "  Through proxy: no  (default)",
          "  Not set: GRAPH_TYPE, GRAPH_EXP_FETCH_REQUEST_TIMEOUT, GRAPH_EXP_NODE_EXPANSION_LIMIT",
        ].join("\n"),
      );
    });

    it("lists defaultConnection.json in the config folder as ignored for a connection to GRAPH_CONNECTION_URL", () => {
      writeDefaultConnectionFile();

      expect(settingsSummary()).toContain(
        "  URL: https://db:8182  (environment, GRAPH_CONNECTION_URL)\n  Ignored file: defaultConnection.json in the config folder  (environment, GRAPH_CONNECTION_URL)\n",
      );
    });

    it("lists no ignored file for a connection when the config folder has no defaultConnection.json", () => {
      expect(settingsSummary()).not.toContain("Ignored file");
    });

    it("lists no ignored file for a connection when defaultConnection.json in the config folder is a directory", () => {
      fs.mkdirSync(path.join(configPath, "defaultConnection.json"));

      expect(settingsSummary()).not.toContain("Ignored file");
    });

    it("lists no ignored settings for a direct connection whose SERVICE_TYPE picks the query language", () => {
      const summary = start({
        PUBLIC_OR_PROXY_ENDPOINT: "https://public:9250",
        SERVICE_TYPE: "neptune-graph",
      }).settingsSummary;

      expect(connectionGroup(summary)).toBe(
        [
          "Default Connection",
          "  URL: https://public:9250  (environment, PUBLIC_OR_PROXY_ENDPOINT)",
          "  Query language: openCypher  (SERVICE_TYPE default, environment, SERVICE_TYPE)",
          "  Through proxy: no  (default)",
          "  Not set: GRAPH_EXP_FETCH_REQUEST_TIMEOUT, GRAPH_EXP_NODE_EXPANSION_LIMIT",
        ].join("\n"),
      );
    });

    it("says browsers ignore the connection for a query language they don't know, without the text", () => {
      const summary = settingsSummary({ GRAPH_TYPE: "cypher-ish" });

      expect(summary).toContain(
        "  Query language: not gremlin, openCypher, or sparql, so browsers ignore this connection  (environment, GRAPH_TYPE)\n",
      );
      expect(summary).not.toContain("cypher-ish");
    });

    it("says browsers use neptune-db for a service they don't know, without the text", () => {
      const summary = settingsSummary({ SERVICE_TYPE: "neptune-other" });

      expect(summary).toContain(
        "  Service: neptune-db, since the setting isn't neptune-db or neptune-graph  (environment, SERVICE_TYPE)\n",
      );
      expect(summary).not.toContain("neptune-other");
    });

    it("says browsers ignore the connection for IAM text that isn't true or false, without the text", () => {
      const summary = settingsSummary({
        IAM: "maybe",
        AWS_REGION: "us-east-1",
      });

      expect(summary).toContain(
        "  IAM signing: not true or false, so browsers ignore this connection  (environment, IAM, AWS_REGION)\n",
      );
      expect(summary).not.toContain("maybe");
    });

    it("says the proxy refuses the queries IAM signing makes for a URL that isn't https://", () => {
      expect(
        settingsSummary({
          GRAPH_CONNECTION_URL: "http://db:8182",
          IAM: "true",
          AWS_REGION: "us-east-1",
        }),
      ).toContain(
        "  IAM signing: on, us-east-1, but the proxy refuses its queries, since the URL isn't https://  (environment, IAM, AWS_REGION)\n",
      );
    });

    it.for([
      ["false", "off"],
      ["true", "on"],
    ])(
      "says AWS_REGION isn't a region name, without its text, with IAM %s",
      ([iam, signing]) => {
        const summary = settingsSummary({
          IAM: iam,
          AWS_REGION: "us-east-1 fake-secret",
        });

        expect(summary).toContain(
          `  IAM signing: ${signing}, not a region name  (environment, IAM, AWS_REGION)\n`,
        );
        expect(summary).not.toContain("fake-secret");
      },
    );

    it("names the region's source after IAM's default when only AWS_REGION is set", () => {
      expect(settingsSummary({ AWS_REGION: "us-east-1" })).toContain(
        "  IAM signing: off, us-east-1  (default, environment, AWS_REGION)\n",
      );
    });

    it.for<Record<string, string>>([{}, { AWS_REGION: "" }])(
      "says IAM signing is off when IAM is on and the environment %j gives no AWS_REGION",
      environment => {
        fs.writeFileSync(configJsonPath, JSON.stringify({ IAM: true }));

        expect(settingsSummary(environment)).toContain(
          "  IAM signing: off, AWS_REGION isn't set  (config.json, IAM)\n",
        );
      },
    );

    it("says IAM signing is off when the environment overrides config.json's AWS_REGION with spaces, and names where the region came from", () => {
      fs.writeFileSync(
        configJsonPath,
        JSON.stringify({ IAM: true, AWS_REGION: "us-east-1" }),
      );

      expect(settingsSummary({ AWS_REGION: "  " })).toContain(
        "  IAM signing: off, AWS_REGION isn't set  (config.json, IAM, environment, overrides config.json, AWS_REGION)\n",
      );
    });

    it("connects directly to PUBLIC_OR_PROXY_ENDPOINT and lists GRAPH_CONNECTION_URL as unused, both without their query strings", () => {
      fs.writeFileSync(
        configJsonPath,
        JSON.stringify({ GRAPH_CONNECTION_URL: "https://config:8182" }),
      );

      const summary = settingsSummary({
        PUBLIC_OR_PROXY_ENDPOINT: "https://public:9250/?key=SECRET",
        GRAPH_CONNECTION_URL: "https://db:8182/?key=SECRET",
      });

      expect(summary).toContain(
        "  URL: https://public:9250  (environment, PUBLIC_OR_PROXY_ENDPOINT)\n" +
          "  Unused URL: https://db:8182  (environment, overrides config.json, GRAPH_CONNECTION_URL)\n",
      );
      expect(summary).not.toContain("SECRET");
    });

    it("says an unused URL that fails its check is refused and ignored, without its text", () => {
      const summary = settingsSummary({
        PUBLIC_OR_PROXY_ENDPOINT: "https://user:fake-pass@public:9250",
        USING_PROXY_SERVER: "true",
      });

      expect(summary).toContain(
        "  URL: https://db:8182  (environment, GRAPH_CONNECTION_URL)\n" +
          "  Unused URL: refused, so it's ignored (see the warning)  (environment, PUBLIC_OR_PROXY_ENDPOINT)\n",
      );
      expect(summary).not.toContain("fake-pass");
    });

    it.for([
      ["https://ops:other-pass@public:9250", ", overrides config.json"],
      ["https://ops:fake-pass@public:9250", ""],
    ])(
      "says whether an unused URL that fails its check, %j, overrides config.json's, which fails it too",
      ([environmentUrl, override]) => {
        fs.writeFileSync(
          configJsonPath,
          JSON.stringify({
            PUBLIC_OR_PROXY_ENDPOINT: "https://ops:fake-pass@public:9250",
          }),
        );

        const startup = start({
          GRAPH_CONNECTION_URL: "https://db:8182",
          USING_PROXY_SERVER: "true",
          PUBLIC_OR_PROXY_ENDPOINT: environmentUrl,
        });

        expect(startup.settingsSummary).toContain(
          `  Unused URL: refused, so it's ignored (see the warning)  (environment${override}, PUBLIC_OR_PROXY_ENDPOINT)\n`,
        );
        expect(
          startup.warnings.includes(
            "PUBLIC_OR_PROXY_ENDPOINT from the environment overrides a different value in config.json.",
          ),
        ).toBe(override !== "");
      },
    );

    it("lists PUBLIC_OR_PROXY_ENDPOINT as unused for a proxied connection", () => {
      expect(
        settingsSummary({
          PUBLIC_OR_PROXY_ENDPOINT: "https://public:9250",
          USING_PROXY_SERVER: "true",
        }),
      ).toContain(
        "  URL: https://db:8182  (environment, GRAPH_CONNECTION_URL)\n" +
          "  Unused URL: https://public:9250  (environment, PUBLIC_OR_PROXY_ENDPOINT)\n",
      );
    });

    it.for([
      ["true", "  Port: 443  (HTTPS default)\n"],
      ["false", "  Port: 80  (HTTP default)\n"],
    ])(
      "names the port's default for PROXY_SERVER_HTTPS_CONNECTION %s",
      ([https, portLine]) => {
        expect(
          settingsSummary({ PROXY_SERVER_HTTPS_CONNECTION: https }),
        ).toContain(portLine);
      },
    );

    it("shows the port a deprecated setting picks", () => {
      const summary = settingsSummary({
        PROXY_SERVER_HTTPS_CONNECTION: "false",
        PROXY_SERVER_HTTP_PORT: "8080",
      });

      expect(summary).toContain(
        "  Port: 8080  (environment, PROXY_SERVER_HTTP_PORT)",
      );
      expect(summary).toContain(
        "  HTTP port (deprecated): 8080  (environment, PROXY_SERVER_HTTP_PORT)",
      );
    });

    it("says the port is assigned when listening for a port of 0", () => {
      expect(
        settingsSummary({
          PROXY_SERVER_HTTPS_CONNECTION: "false",
          PROXY_SERVER_HTTP_PORT: "0",
        }),
      ).toContain(
        "  Port: assigned when listening  (environment, PROXY_SERVER_HTTP_PORT)",
      );
    });

    it("shows the Neptune Notebook preset's values with no key", () => {
      const summary = settingsSummary({ NEPTUNE_NOTEBOOK: "true" });

      expect(summary).toContain("  HTTPS: off  (Neptune Notebook preset)");
      expect(summary).toContain("  Port: 9250  (Neptune Notebook preset)");
      expect(summary).toContain(
        "  Log style: cloudwatch  (Neptune Notebook preset)",
      );
      expect(summary).toContain(
        "  Neptune Notebook preset: on  (environment, NEPTUNE_NOTEBOOK)",
      );
    });

    it.for(["false", ""])(
      "leaves the Neptune Notebook preset out when NEPTUNE_NOTEBOOK is %j",
      notebook => {
        expect(settingsSummary({ NEPTUNE_NOTEBOOK: notebook })).not.toContain(
          "Neptune Notebook preset",
        );
      },
    );

    it("lists the origins", () => {
      const summary = settingsSummary({
        PROXY_SERVER_CORS_ORIGIN: "https://a.example/app, https://b.example",
        PROXY_SERVER_ALLOWED_DB_ORIGINS: "https://db.example:8182",
      });

      expect(summary).toContain(
        "  CORS origins: https://a.example, https://b.example  (environment, PROXY_SERVER_CORS_ORIGIN)",
      );
      expect(summary).toContain(
        "  Allowed database origins: https://db.example:8182  (environment, PROXY_SERVER_ALLOWED_DB_ORIGINS)",
      );
      expect(summary).toContain("  Not set: HOST\n");
    });

    it("says there's no Default Connection when the settings make none", () => {
      const { settingsSummary: summary } = start({
        PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182",
        USING_PROXY_SERVER: "true",
      });

      expect(summary).toMatch(/Default Connection\n {2}None$/);
    });

    it("says there's no Default Connection when the settings make none, even with defaultConnection.json in the config folder", () => {
      fs.writeFileSync(
        path.join(configPath, "defaultConnection.json"),
        JSON.stringify({ GRAPH_EXP_CONNECTION_URL: "https://mounted:8182" }),
      );

      const { settingsSummary: summary } = start({
        PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182",
        USING_PROXY_SERVER: "true",
      });

      expect(summary).toMatch(/Default Connection\n {2}None$/);
    });

    it("names defaultConnection.json when no setting names a URL and the config folder has one", () => {
      fs.writeFileSync(
        path.join(configPath, "defaultConnection.json"),
        JSON.stringify({
          GRAPH_EXP_CONNECTION_URL: "https://u:SECRET@db:8182",
        }),
      );

      const summary = start().settingsSummary;

      expect(summary).toMatch(
        /Default Connection\n {2}From defaultConnection\.json in the config folder$/,
      );
      expect(summary).not.toContain("SECRET");
    });

    it("says there's no Default Connection when no setting names a URL and the config folder has no defaultConnection.json", () => {
      expect(start().settingsSummary).toMatch(/Default Connection\n {2}None$/);
    });

    it("says there's no Default Connection when defaultConnection.json in the config folder is a directory", () => {
      fs.mkdirSync(path.join(configPath, "defaultConnection.json"));

      expect(start().settingsSummary).toMatch(/Default Connection\n {2}None$/);
    });

    function loopDefaultConnectionFile() {
      const file = path.join(configPath, "defaultConnection.json");
      fs.symlinkSync(file, file);
    }

    it("summarizes a connection the settings make when defaultConnection.json in the config folder can't be read", () => {
      loopDefaultConnectionFile();

      expect(settingsSummary()).toContain(
        "  URL: https://db:8182  (environment, GRAPH_CONNECTION_URL)\n",
      );
    });

    it("says there's no Default Connection when no setting names a URL and defaultConnection.json in the config folder can't be read", () => {
      loopDefaultConnectionFile();

      expect(start().settingsSummary).toMatch(/Default Connection\n {2}None$/);
    });
  });

  describe("defaultConnection.json in the config folder", () => {
    const noConnectionWarning =
      "There's no Default Connection, because USING_PROXY_SERVER, set in the environment, is true but GRAPH_CONNECTION_URL isn't set. Set GRAPH_CONNECTION_URL, or set USING_PROXY_SERVER to false to connect directly to PUBLIC_OR_PROXY_ENDPOINT.";

    it("warns that the file isn't served while PUBLIC_OR_PROXY_ENDPOINT is set and the settings make no connection, naming where it's set", () => {
      writeDefaultConnectionFile();
      fs.writeFileSync(
        configJsonPath,
        JSON.stringify({ PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182" }),
      );

      expect(start({ USING_PROXY_SERVER: "true" }).warnings).toStrictEqual([
        noConnectionWarning,
        "Graph Explorer doesn't serve defaultConnection.json from the config folder while PUBLIC_OR_PROXY_ENDPOINT, set in config.json, is set. To serve it, remove PUBLIC_OR_PROXY_ENDPOINT and USING_PROXY_SERVER.",
      ]);
    });

    it("gives no file warning when the settings make no connection and the config folder has no defaultConnection.json", () => {
      expect(
        start({
          PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182",
          USING_PROXY_SERVER: "true",
        }).warnings,
      ).toStrictEqual([noConnectionWarning]);
    });

    it("gives no file warning when the settings make a connection", () => {
      writeDefaultConnectionFile();

      expect(
        start({ GRAPH_CONNECTION_URL: "https://db:8182" }).warnings,
      ).toStrictEqual([]);
    });

    it("warns about each Default Connection setting a source sets when it serves the file, naming where each is set and not its value", () => {
      writeDefaultConnectionFile();
      fs.writeFileSync(
        configJsonPath,
        JSON.stringify({ SERVICE_TYPE: "neptune-graph" }),
      );
      writeDotEnv("USING_PROXY_SERVER=true\n");

      expect(start({ GRAPH_TYPE: "sparql" }).warnings).toStrictEqual([
        "Graph Explorer ignores GRAPH_TYPE, set in the environment, because no source sets GRAPH_CONNECTION_URL or PUBLIC_OR_PROXY_ENDPOINT, so it serves defaultConnection.json from the config folder as written.",
        "Graph Explorer ignores SERVICE_TYPE, set in config.json, because no source sets GRAPH_CONNECTION_URL or PUBLIC_OR_PROXY_ENDPOINT, so it serves defaultConnection.json from the config folder as written.",
        "Graph Explorer ignores USING_PROXY_SERVER, set in .env, because no source sets GRAPH_CONNECTION_URL or PUBLIC_OR_PROXY_ENDPOINT, so it serves defaultConnection.json from the config folder as written.",
      ]);
    });

    it("warns about a refused setting only once when it serves the file", () => {
      writeDefaultConnectionFile();

      expect(
        start({ GRAPH_EXP_FETCH_REQUEST_TIMEOUT: "soon" }).warnings,
      ).toStrictEqual([
        "Graph Explorer ignores GRAPH_EXP_FETCH_REQUEST_TIMEOUT, set in the environment, because no source sets GRAPH_CONNECTION_URL or PUBLIC_OR_PROXY_ENDPOINT. Fix or remove it, since it stops startup once one is set: GRAPH_EXP_FETCH_REQUEST_TIMEOUT must be a whole number of milliseconds from 1 to 86400000 (24 hours).",
      ]);
    });

    it.for([
      ["no defaultConnection.json", () => {}],
      [
        "a directory at defaultConnection.json",
        () => fs.mkdirSync(path.join(configPath, "defaultConnection.json")),
      ],
    ] as const)(
      "gives no warning for a Default Connection setting when the config folder has %s",
      ([, arrange]) => {
        arrange();

        expect(start({ GRAPH_TYPE: "sparql" }).warnings).toStrictEqual([]);
      },
    );
  });

  it("reads HOST from .env, with the environment winning", () => {
    writeDotEnv("HOST=graph.example.com\n");

    const http = {
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1",
    };
    const fromFile = start(http);
    const fromEnvironment = start({ ...http, HOST: "env.example.com" });

    expect(fromFile.env.HOST).toBe("graph.example.com");
    expect(fromFile.serverConfig.hostCheck).toStrictEqual({
      allowedHost: "graph.example.com",
    });
    expect(fromFile.serverConfig.baseUrl).toBe("http://graph.example.com");
    expect(fromEnvironment.env.HOST).toBe("env.example.com");
    expect(fromEnvironment.serverConfig.hostCheck).toStrictEqual({
      allowedHost: "env.example.com",
    });
  });

  it("reads HOST from config.json over .env, with the environment winning", () => {
    writeDotEnv("HOST=dotenv.example.com\n");
    fs.writeFileSync(
      configJsonPath,
      JSON.stringify({ HOST: "config.example.com" }),
    );

    const http = {
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1",
    };
    const fromFiles = start(http);
    const fromEnvironment = start({ ...http, HOST: "env.example.com" });

    expect(fromFiles.serverConfig.hostCheck).toStrictEqual({
      allowedHost: "config.example.com",
    });
    expect(fromFiles.serverConfig.baseUrl).toBe("http://config.example.com");
    expect(fromEnvironment.serverConfig.hostCheck).toStrictEqual({
      allowedHost: "env.example.com",
    });
    expect(fromEnvironment.serverConfig.baseUrl).toBe("http://env.example.com");
  });

  it("leaves HOST unset when no source sets it", () => {
    const startup = start({
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1",
    });

    expect(startup.env.HOST).toBeUndefined();
    expect(startup.serverConfig.hostCheck).toStrictEqual({
      allowedHost: undefined,
    });
    expect(startup.serverConfig.baseUrl).toBe("http://localhost");
  });

  describe("exportFileSettings", () => {
    function exported(target: NodeJS.ProcessEnv) {
      exportFileSettings(start(), target);
      return target;
    }

    it("keeps a value the target already has", () => {
      fs.writeFileSync(
        path.join(configPath, ".env.local"),
        "AWS_PROFILE=from-env-local\n",
      );
      writeDotEnv("AWS_PROFILE=from-dotenv\n");

      expect(exported({ AWS_PROFILE: "from-environment" })).toStrictEqual({
        AWS_PROFILE: "from-environment",
      });
    });

    it("takes a value from .env.local over .env", () => {
      fs.writeFileSync(
        path.join(configPath, ".env.local"),
        "AWS_REGION=us-west-2\n",
      );
      writeDotEnv("AWS_REGION=us-east-1\nAWS_PROFILE=from-dotenv\n");

      expect(exported({})).toStrictEqual({
        AWS_REGION: "us-west-2",
        AWS_PROFILE: "from-dotenv",
      });
    });

    it("leaves out the lines earlier versions appended to .env", () => {
      writeDotEnv(`AWS_REGION=us-east-1\n${appendedBlock}`);

      expect(exported({})).toStrictEqual({ AWS_REGION: "us-east-1" });
    });
  });

  it("writes nothing to the configuration folder", () => {
    writeDotEnv(`PROXY_SERVER_HTTPS_CONNECTION=false\n${appendedBlock}`);
    fs.writeFileSync(path.join(configPath, ".env.local"), "LOG_LEVEL=warn\n");
    const before = fs
      .readdirSync(configPath)
      .map(file => [
        file,
        fs.readFileSync(path.join(configPath, file), "utf-8"),
      ]);

    start({ GRAPH_CONNECTION_URL: "https://endpoint:8182" });

    expect(
      fs
        .readdirSync(configPath)
        .map(file => [
          file,
          fs.readFileSync(path.join(configPath, file), "utf-8"),
        ]),
    ).toStrictEqual(before);
  });
});
