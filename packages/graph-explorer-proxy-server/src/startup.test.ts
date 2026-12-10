import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { StartupError } from "./startup-error.ts";
import { exportFileSettings, loadStartup } from "./startup.ts";
import { catchError, legacyStartupBlock } from "./testing.ts";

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
      "There's no Default Connection, because USING_PROXY_SERVER is true but GRAPH_CONNECTION_URL isn't set. Set GRAPH_CONNECTION_URL, or set USING_PROXY_SERVER to false to connect directly to PUBLIC_OR_PROXY_ENDPOINT.",
    ]);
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

  describe("a # in a URL setting", () => {
    const files = [".env", ".env.local"] as const;

    function writeSetting(
      file: (typeof files)[number],
      setting: string,
      value: string,
    ) {
      fs.writeFileSync(path.join(configPath, file), `${setting}=${value}\n`);
    }

    const servedConnection = z.object({
      GRAPH_EXP_CONNECTION_URL: z.string(),
    });

    function connectionUrl() {
      const { defaultConnection } = start();
      if (defaultConnection.kind !== "connection") {
        throw new Error(
          `Expected a connection, but got ${defaultConnection.kind}`,
        );
      }
      return servedConnection.parse(JSON.parse(defaultConnection.json))
        .GRAPH_EXP_CONNECTION_URL;
    }

    function origins(
      setting: "PROXY_SERVER_CORS_ORIGIN" | "PROXY_SERVER_ALLOWED_DB_ORIGINS",
    ) {
      return [...(start().env[setting] ?? [])];
    }

    function refusal() {
      const error = catchError(() => start());
      expect(error).toBeInstanceOf(StartupError);
      return error.message;
    }

    const urlSettings = [
      "GRAPH_CONNECTION_URL",
      "PUBLIC_OR_PROXY_ENDPOINT",
    ] as const;
    const originSettings = [
      "PROXY_SERVER_CORS_ORIGIN",
      "PROXY_SERVER_ALLOWED_DB_ORIGINS",
    ] as const;
    const originListError = {
      PROXY_SERVER_CORS_ORIGIN:
        "PROXY_SERVER_CORS_ORIGIN must be HTTP or HTTPS URLs separated by commas, such as https://example.com.",
      PROXY_SERVER_ALLOWED_DB_ORIGINS:
        "PROXY_SERVER_ALLOWED_DB_ORIGINS must be HTTP or HTTPS URLs separated by commas, such as https://neptune:8182.",
    };

    describe.for(
      files.flatMap(file => urlSettings.map(setting => ({ file, setting }))),
    )("$setting in $file", ({ file, setting }) => {
      it.for([
        [
          "an unquoted #",
          "https://cluster-a:8182/#graph",
          "https://cluster-a:8182/",
        ],
        [
          "an unquoted # after a space",
          "https://cluster-a:8182/ #graph",
          "https://cluster-a:8182/",
        ],
        [
          "a # in double quotes",
          '"https://cluster-a:8182/#graph"',
          "https://cluster-a:8182/#graph",
        ],
        [
          "a # in single quotes",
          "'https://cluster-a:8182/#graph'",
          "https://cluster-a:8182/#graph",
        ],
        [
          "a quoted # after a space in the path",
          '"https://cluster-a:8182/ #graph"',
          "https://cluster-a:8182/ #graph",
        ],
      ] as const)("checks %s", ([, written, checked]) => {
        writeSetting(file, setting, written);

        expect(connectionUrl()).toBe(checked);
      });

      it("stops on a quoted # after a space after the port", () => {
        writeSetting(file, setting, '"https://cluster-a:8182 #graph"');

        expect(refusal()).toBe(
          `Graph Explorer can't start, because it can't use these settings:\n- ${setting} must be an HTTP or HTTPS URL, such as https://example.com:8182. It's set in ${file}.`,
        );
      });
    });

    describe.for(
      files.flatMap(file => originSettings.map(setting => ({ file, setting }))),
    )("$setting in $file", ({ file, setting }) => {
      it.for([
        [
          "drops every entry after an unquoted #",
          "https://cluster-a:8182#note,https://cluster-b:8182",
          ["https://cluster-a:8182"],
        ],
        [
          "reads the list before an unquoted # after a space",
          "https://cluster-a:8182,https://cluster-b:8182 # note",
          ["https://cluster-a:8182", "https://cluster-b:8182"],
        ],
        [
          "reads the whole list around a # in double quotes",
          '"https://cluster-a:8182#note,https://cluster-b:8182"',
          ["https://cluster-a:8182", "https://cluster-b:8182"],
        ],
        [
          "reads the whole list around a # in single quotes",
          "'https://cluster-a:8182#note,https://cluster-b:8182'",
          ["https://cluster-a:8182", "https://cluster-b:8182"],
        ],
      ] as const)("%s", ([, written, checked]) => {
        writeSetting(file, setting, written);

        expect(origins(setting)).toStrictEqual(checked);
      });

      it("stops on a quoted # after a space", () => {
        writeSetting(file, setting, '"https://cluster-a:8182 #note"');

        expect(refusal()).toBe(
          `Graph Explorer can't start, because it can't use these settings:\n- ${originListError[setting]} It's set in ${file}.`,
        );
      });
    });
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
