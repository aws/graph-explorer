import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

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
