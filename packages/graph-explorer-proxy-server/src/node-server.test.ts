import { type ChildProcess, spawn } from "child_process";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { certificateDir } from "./paths.ts";

const serverPath = path.resolve(
  import.meta.dirname,
  "testing/start-test-server.ts",
);

/** Runs the server with only `env`, PATH, and the CloudWatch log style set, reading `config.json` from `configJsonPath`, stopping it once its output matches `stopAt`. */
function runServer(
  env: Record<string, string>,
  stopAt: RegExp,
  configJsonPath: string,
) {
  return new Promise<{ code: number | null; output: string }>(
    (resolve, reject) => {
      const child = spawn(process.execPath, [serverPath, configJsonPath], {
        cwd: path.dirname(serverPath),
        env: { PATH: process.env.PATH, LOG_STYLE: "cloudwatch", ...env },
      });
      let output = "";
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`The server didn't stop in time:\n${output}`));
      }, 15_000);
      function onData(chunk: Buffer) {
        output += chunk.toString();
        if (stopAt.test(output)) {
          child.kill();
        }
      }
      child.stdout.on("data", onData);
      child.stderr.on("data", onData);
      child.once("close", code => {
        clearTimeout(timer);
        resolve({ code, output });
      });
    },
  );
}

function waitForOutput(
  child: ChildProcess,
  pattern: RegExp,
  timeoutMs: number,
) {
  return new Promise<string>((resolve, reject) => {
    let output = "";
    const timer = setTimeout(
      () => reject(new Error(`No output matched ${pattern}:\n${output}`)),
      timeoutMs,
    );
    function onData(chunk: Buffer) {
      output += chunk.toString();
      if (pattern.test(output)) {
        clearTimeout(timer);
        resolve(output);
      }
    }
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.once("exit", code => {
      clearTimeout(timer);
      reject(new Error(`Server exited with code ${code}:\n${output}`));
    });
  });
}

function statusFor(port: string | undefined, host: string) {
  return new Promise<number | undefined>((resolve, reject) => {
    http
      .get(
        { host: "127.0.0.1", port, path: "/status", headers: { Host: host } },
        response => {
          response.resume();
          resolve(response.statusCode);
        },
      )
      .on("error", reject);
  });
}

async function getJson(
  port: string | undefined,
  requestPath: string,
): Promise<unknown> {
  const text = await new Promise<string>((resolve, reject) => {
    http
      .get(
        {
          host: "127.0.0.1",
          port,
          path: requestPath,
          headers: { Host: "localhost" },
        },
        response => {
          let body = "";
          response.setEncoding("utf8");
          response.on("data", (chunk: string) => (body += chunk));
          response.on("end", () => resolve(body));
        },
      )
      .on("error", reject);
  });
  return JSON.parse(text);
}

describe("node-server.ts", () => {
  let configDir: string;
  let configJsonPath: string;
  const children: ChildProcess[] = [];

  /**
   * Starts the server with only PATH and `env`, reading the test's own
   * `config.json` path, and stops it after the test, even one that fails or
   * times out.
   */
  function startServer(env: Record<string, string>, args: string[] = []) {
    const child = spawn(
      process.execPath,
      [serverPath, configJsonPath, ...args],
      {
        cwd: import.meta.dirname,
        env: { PATH: process.env.PATH, ...env },
      },
    );
    children.push(child);
    return child;
  }

  /** Resolves with the exit code and everything the server wrote to stderr. */
  function exitOf(child: ChildProcess) {
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    return new Promise<{ exitCode: number | null; stderr: string }>(resolve =>
      child.once("close", exitCode => resolve({ exitCode, stderr })),
    );
  }

  beforeEach(() => {
    configDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-node-server-test-"));
    configJsonPath = path.join(configDir, "config.json");
  });

  afterEach(() => {
    for (const child of children.splice(0)) {
      child.kill();
    }
    fs.rmSync(configDir, { recursive: true, force: true });
  });

  it("listens on 127.0.0.1 when PROXY_SERVER_LISTEN_ADDRESS is unset", async () => {
    // The child gets only these variables, so the listen address is unset and
    // port 0 lets the OS pick a free port that the log line reports.
    // PROXY_SERVER_PORT rejects 0, so this uses the deprecated variable.
    const child = startServer({
      CONFIGURATION_FOLDER_PATH: configDir,
      PROXY_SERVER_HTTP_PORT: "0",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      LOG_STYLE: "cloudwatch",
    });

    const output = await waitForOutput(
      child,
      /Proxy server listening on 127\.0\.0\.1:\d+[\s\S]*Only this machine can connect/,
      15_000,
    );

    expect(output).toMatch(/Proxy server listening on 127\.0\.0\.1:\d+/);
  }, 20_000);

  it("refuses a hostname other than HOST over loopback HTTP", async () => {
    const child = startServer({
      CONFIGURATION_FOLDER_PATH: configDir,
      PROXY_SERVER_HTTP_PORT: "0",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      HOST: "graph.example.test",
      LOG_STYLE: "cloudwatch",
    });

    const output = await waitForOutput(
      child,
      /Proxy server listening on 127\.0\.0\.1:\d+/,
      15_000,
    );
    const port = output.match(/listening on 127\.0\.0\.1:(\d+)/)?.[1];

    expect(await statusFor(port, "other.example.test")).toBe(403);
    expect(await statusFor(port, "graph.example.test")).toBe(200);
  }, 20_000);

  it("serves the Default Connection from the environment over .env", async () => {
    fs.writeFileSync(
      path.join(configDir, ".env"),
      "GRAPH_CONNECTION_URL=https://from-env-file:8182\nUSING_PROXY_SERVER=false\n",
    );
    const child = startServer({
      CONFIGURATION_FOLDER_PATH: configDir,
      PROXY_SERVER_HTTP_PORT: "0",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      LOG_STYLE: "cloudwatch",
      GRAPH_CONNECTION_URL: "https://from-environment:8182",
      USING_PROXY_SERVER: "true",
    });

    const output = await waitForOutput(
      child,
      /Proxy server listening on 127\.0\.0\.1:\d+/,
      15_000,
    );
    const port = output.match(/listening on 127\.0\.0\.1:(\d+)/)?.[1];

    expect(await getJson(port, "/defaultConnection")).toMatchObject({
      GRAPH_EXP_CONNECTION_URL: "https://from-environment:8182",
      GRAPH_EXP_USING_PROXY_SERVER: true,
    });
  }, 20_000);

  it("warns at startup when the settings make no Default Connection", async () => {
    fs.writeFileSync(
      configJsonPath,
      JSON.stringify({ PUBLIC_OR_PROXY_ENDPOINT: "https://public:9250" }),
    );
    const child = startServer({
      CONFIGURATION_FOLDER_PATH: configDir,
      PROXY_SERVER_HTTP_PORT: "0",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      LOG_STYLE: "cloudwatch",
      USING_PROXY_SERVER: "true",
    });

    const output = await waitForOutput(
      child,
      /Proxy server listening on 127\.0\.0\.1:\d+/,
      15_000,
    );

    expect(output).toContain(
      "There's no Default Connection, because USING_PROXY_SERVER, set in the environment, is true but GRAPH_CONNECTION_URL isn't set.",
    );
  }, 20_000);

  it("logs each setting's value and source in one summary, without a URL's query string", async () => {
    fs.writeFileSync(path.join(configDir, ".env"), "LOG_LEVEL=debug\n");
    const child = startServer({
      CONFIGURATION_FOLDER_PATH: configDir,
      PROXY_SERVER_HTTP_PORT: "0",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      LOG_STYLE: "cloudwatch",
      GRAPH_CONNECTION_URL: "https://db.example:8182/gremlin?token=fake-token",
      GRAPH_TYPE: "gremlin",
    });

    const output = await waitForOutput(
      child,
      /Proxy server listening on 127\.0\.0\.1:\d+/,
      15_000,
    );

    // The summary is one log entry: its header has the only log prefix, and
    // every line up to the next entry's prefix belongs to it.
    const lines = output.split("\n");
    const start = lines.indexOf("INFO: Startup settings");
    const end = lines.findIndex(
      (line, index) => index > start && /^[A-Z]+: /.test(line),
    );
    expect(output.match(/Startup settings/g)).toHaveLength(1);
    expect(lines.slice(start, end)).toStrictEqual([
      "INFO: Startup settings",
      "",
      "Server",
      "  Listen address: 127.0.0.1  (default)",
      "  HTTPS: off  (environment, PROXY_SERVER_HTTPS_CONNECTION)",
      "  Port: assigned when listening  (environment, PROXY_SERVER_HTTP_PORT)",
      "  HTTP port (deprecated): 0  (environment, PROXY_SERVER_HTTP_PORT)",
      "  Log level: debug  (.env, LOG_LEVEL)",
      "  Log style: cloudwatch  (environment, LOG_STYLE)",
      `  Config folder: ${configDir}  (environment, CONFIGURATION_FOLDER_PATH)`,
      `  Config file: none found at ${path.join(configDir, "config.json")} or ${configJsonPath}`,
      "  Not set: HOST, PROXY_SERVER_CORS_ORIGIN, PROXY_SERVER_ALLOWED_DB_ORIGINS",
      "",
      "Default Connection",
      "  URL: https://db.example:8182/gremlin  (environment, GRAPH_CONNECTION_URL)",
      "  Query language: gremlin  (environment, GRAPH_TYPE)",
      "  Service: neptune-db  (default)",
      "  Through proxy: yes  (default)",
      "  IAM signing: off  (default)",
      "  Not set: GRAPH_EXP_FETCH_REQUEST_TIMEOUT, GRAPH_EXP_NODE_EXPANSION_LIMIT",
    ]);
    expect(output).not.toContain("fake-token");
    expect(output).not.toContain("Parsed environment values");
  }, 20_000);

  it("stops with the setting it can't use", async () => {
    const child = startServer({
      CONFIGURATION_FOLDER_PATH: configDir,
      PROXY_SERVER_HTTP_PORT: "0",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      LOG_STYLE: "cloudwatch",
      GRAPH_CONNECTION_URL: "https://db:8182",
      GRAPH_EXP_FETCH_REQUEST_TIMEOUT: "soon",
    });

    const { exitCode, stderr } = await exitOf(child);

    expect(exitCode).toBe(1);
    expect(stderr).toContain(
      "- GRAPH_EXP_FETCH_REQUEST_TIMEOUT must be a whole number of milliseconds from 1 to 86400000 (24 hours). It's set in the environment.",
    );
  }, 20_000);

  it("stops naming a Default Connection URL with an @ and where it's set, without logging the URL", async () => {
    const child = startServer({
      CONFIGURATION_FOLDER_PATH: configDir,
      PROXY_SERVER_HTTP_PORT: "0",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      LOG_STYLE: "cloudwatch",
      GRAPH_CONNECTION_URL: "https://user:fake-pass@db.example:8182",
    });
    let stdout = "";
    child.stdout?.on("data", (chunk: Buffer) => (stdout += chunk.toString()));

    const { exitCode, stderr } = await exitOf(child);

    expect(exitCode).toBe(1);
    expect(stderr).toContain(
      "- GRAPH_CONNECTION_URL must be a URL without an @, such as https://example.com:8182. Remove any user info before the host, and write an @ in a path, query, or fragment as %40. It's set in the environment.",
    );
    expect(stdout).not.toContain("fake-pass");
    expect(stderr).not.toContain("fake-pass");
  }, 20_000);

  it("stops when config.json isn't plain JSON", async () => {
    fs.writeFileSync(configJsonPath, '{\n  // the cluster\n  "IAM": true\n}\n');
    const child = startServer({
      CONFIGURATION_FOLDER_PATH: configDir,
      PROXY_SERVER_HTTP_PORT: "0",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      LOG_STYLE: "cloudwatch",
    });

    const { exitCode, stderr } = await exitOf(child);

    expect(exitCode).toBe(1);
    expect(stderr).toContain(
      `Graph Explorer can't start, because ${configJsonPath} isn't valid JSON`,
    );
    expect(stderr).toContain(
      "config.json must be plain JSON, without comments or trailing commas.",
    );
  }, 20_000);

  it("exits 1 naming HOST when it can't name the certificate, before writing to cert-info", async () => {
    const before = fs.readdirSync(certificateDir);

    const { code, output } = await runServer(
      {
        CONFIGURATION_FOLDER_PATH: configDir,
        PROXY_SERVER_HTTPS_CONNECTION: "true",
        PROXY_SERVER_HTTPS_PORT: "0",
        HOST: "my host",
      },
      /Proxy server listening/,
      configJsonPath,
    );

    expect(code).toBe(1);
    expect(output).toContain(
      'HOST "my host" can\'t name the self-signed certificate. HOST may hold only letters, digits, ".", "-", "_", ":", and "*".',
    );
    expect(output).not.toContain("CertificateError");
    expect(fs.readdirSync(certificateDir)).toStrictEqual(before);
  }, 20_000);

  it("names the certificate with a HOST from .env", async () => {
    fs.writeFileSync(
      path.join(configDir, ".env"),
      "HOST=my host\nPROXY_SERVER_HTTPS_CONNECTION=true\n",
    );
    const before = fs.readdirSync(certificateDir);

    const { code, output } = await runServer(
      {
        CONFIGURATION_FOLDER_PATH: configDir,
        PROXY_SERVER_HTTPS_PORT: "0",
      },
      /Proxy server listening/,
      configJsonPath,
    );

    expect(code).toBe(1);
    expect(output).toContain(
      'HOST "my host" can\'t name the self-signed certificate.',
    );
    expect(fs.readdirSync(certificateDir)).toStrictEqual(before);
  }, 20_000);

  it("names the certificate with a HOST from config.json", async () => {
    fs.writeFileSync(
      configJsonPath,
      JSON.stringify({ HOST: "my host", PROXY_SERVER_HTTPS_CONNECTION: true }),
    );
    const before = fs.readdirSync(certificateDir);

    const { code, output } = await runServer(
      {
        CONFIGURATION_FOLDER_PATH: configDir,
        PROXY_SERVER_HTTPS_PORT: "0",
      },
      /Proxy server listening/,
      configJsonPath,
    );

    expect(code).toBe(1);
    expect(output).toContain(
      'HOST "my host" can\'t name the self-signed certificate.',
    );
    expect(fs.readdirSync(certificateDir)).toStrictEqual(before);
  }, 20_000);

  it("names the certificate with a HOST from the configuration folder's config.json", async () => {
    fs.mkdirSync(path.join(configDir, "repo-root"));
    configJsonPath = path.join(configDir, "repo-root", "config.json");
    fs.writeFileSync(
      path.join(configDir, "config.json"),
      JSON.stringify({ HOST: "my host", PROXY_SERVER_HTTPS_CONNECTION: true }),
    );
    const before = fs.readdirSync(certificateDir);

    const { code, output } = await runServer(
      {
        CONFIGURATION_FOLDER_PATH: configDir,
        PROXY_SERVER_HTTPS_PORT: "0",
      },
      /Proxy server listening/,
      configJsonPath,
    );

    expect(code).toBe(1);
    expect(output).toContain(
      'HOST "my host" can\'t name the self-signed certificate.',
    );
    expect(fs.readdirSync(certificateDir)).toStrictEqual(before);
  }, 20_000);

  it("logs the configuration folder's config.json as the one it reads", async () => {
    fs.mkdirSync(path.join(configDir, "repo-root"));
    configJsonPath = path.join(configDir, "repo-root", "config.json");
    const folderConfigJsonPath = path.join(configDir, "config.json");
    fs.writeFileSync(folderConfigJsonPath, "{}");
    const child = startServer({
      CONFIGURATION_FOLDER_PATH: configDir,
      PROXY_SERVER_HTTP_PORT: "0",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      LOG_STYLE: "cloudwatch",
    });

    const output = await waitForOutput(
      child,
      /Proxy server listening on 127\.0\.0\.1:\d+/,
      15_000,
    );

    expect(output).toContain(`\n  Config file: ${folderConfigJsonPath}\n`);
    expect(output).not.toContain("Reading config.json");
  }, 20_000);

  it("logs that it found no config.json when neither path has one", async () => {
    fs.mkdirSync(path.join(configDir, "repo-root"));
    configJsonPath = path.join(configDir, "repo-root", "config.json");
    const child = startServer({
      CONFIGURATION_FOLDER_PATH: configDir,
      PROXY_SERVER_HTTP_PORT: "0",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      LOG_STYLE: "cloudwatch",
    });

    const output = await waitForOutput(
      child,
      /Proxy server listening on 127\.0\.0\.1:\d+/,
      15_000,
    );

    expect(output).toContain(
      `\n  Config file: none found at ${path.join(configDir, "config.json")} or ${configJsonPath}\n`,
    );
    expect(output).not.toContain("No config.json found");
  }, 20_000);

  it("stops naming both config.json files when the configuration folder and the repository root each have one", async () => {
    fs.mkdirSync(path.join(configDir, "repo-root"));
    configJsonPath = path.join(configDir, "repo-root", "config.json");
    const folderConfigJsonPath = path.join(configDir, "config.json");
    fs.writeFileSync(folderConfigJsonPath, "{}");
    fs.writeFileSync(configJsonPath, "{}");
    const child = startServer({
      CONFIGURATION_FOLDER_PATH: configDir,
      PROXY_SERVER_HTTP_PORT: "0",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      LOG_STYLE: "cloudwatch",
    });

    const { exitCode, stderr } = await exitOf(child);

    expect(exitCode).toBe(1);
    expect(stderr).toContain(
      `Graph Explorer can't start, because both ${folderConfigJsonPath} and ${configJsonPath} exist, and it reads only one config.json. Remove ${configJsonPath} to use the configuration folder's file, or remove ${folderConfigJsonPath} to keep using ${configJsonPath}.`,
    );
  }, 20_000);

  it("stops with one line naming an argument it doesn't take", async () => {
    const child = startServer({ CONFIGURATION_FOLDER_PATH: configDir }, [
      "serve",
    ]);

    const { exitCode, stderr } = await exitOf(child);

    expect(exitCode).toBe(1);
    expect(stderr.trim()).toBe(
      `Graph Explorer doesn't take the argument "serve". Remove it from the container's command or args, and set settings with -e, .env, or config.json instead.`,
    );
  }, 20_000);

  it("serves HTTP with --use-image-defaults when .env turns HTTPS off", async () => {
    fs.writeFileSync(
      path.join(configDir, ".env"),
      "PROXY_SERVER_HTTPS_CONNECTION=false\n",
    );
    const child = startServer(
      {
        CONFIGURATION_FOLDER_PATH: configDir,
        // --use-image-defaults would listen on every interface of this machine.
        PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1",
        PROXY_SERVER_HTTP_PORT: "0",
        LOG_STYLE: "cloudwatch",
      },
      ["--use-image-defaults"],
    );

    const output = await waitForOutput(
      child,
      /Proxy server listening on 127\.0\.0\.1:\d+/,
      15_000,
    );
    const port = output.match(/listening on 127\.0\.0\.1:(\d+)/)?.[1];

    expect(await statusFor(port, "localhost")).toBe(200);
  }, 20_000);
});
