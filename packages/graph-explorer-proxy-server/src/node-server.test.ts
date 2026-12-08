import { spawn } from "child_process";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { certificateDir } from "./paths.ts";
import { legacyStartupBlock } from "./testing.ts";

const serverPath = path.resolve(import.meta.dirname, "node-server.ts");

function waitForOutput(
  child: ReturnType<typeof spawn>,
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

/** Runs the server with `args` until it exits, and reports what it printed. */
function runUntilExit(args: string[], env: Record<string, string | undefined>) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>(
    (resolve, reject) => {
      const child = spawn(process.execPath, [serverPath, ...args], {
        cwd: path.dirname(serverPath),
        env: { PATH: process.env.PATH, ...env },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`The server didn't exit:\n${stdout}${stderr}`));
      }, 15_000);
      child.once("exit", code => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      });
    },
  );
}

describe("node-server.ts", () => {
  let configDir: string;

  beforeEach(() => {
    configDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-node-server-test-"));
  });

  afterEach(() => {
    fs.chmodSync(configDir, 0o755);
    fs.rmSync(configDir, { recursive: true, force: true });
  });

  it("starts with a read-only configuration folder that holds a .env", async ({
    skip,
  }) => {
    // Root ignores file permissions, so chmod can't make anything read-only.
    skip(process.getuid?.() === 0);
    fs.writeFileSync(path.join(configDir, ".env"), "LOG_STYLE=cloudwatch\n");
    fs.chmodSync(configDir, 0o555);

    const child = spawn(process.execPath, [serverPath], {
      cwd: path.dirname(serverPath),
      env: {
        PATH: process.env.PATH,
        CONFIGURATION_FOLDER_PATH: configDir,
        PROXY_SERVER_HTTP_PORT: "0",
        PROXY_SERVER_HTTPS_CONNECTION: "false",
      },
    });
    try {
      const output = await waitForOutput(
        child,
        /Proxy server listening on 127\.0\.0\.1:\d+/,
        15_000,
      );

      expect(output).toMatch(/Proxy server listening on 127\.0\.0\.1:\d+/);
    } finally {
      child.kill();
    }
  }, 20_000);

  it("listens on 127.0.0.1 when PROXY_SERVER_LISTEN_ADDRESS is unset", async () => {
    // The child gets only these variables, so the listen address is unset and
    // port 0 lets the OS pick a free port that the log line reports.
    // PROXY_SERVER_PORT rejects 0, so this uses the deprecated variable.
    const child = spawn(process.execPath, [serverPath], {
      cwd: path.dirname(serverPath),
      env: {
        PATH: process.env.PATH,
        CONFIGURATION_FOLDER_PATH: configDir,
        PROXY_SERVER_HTTP_PORT: "0",
        PROXY_SERVER_HTTPS_CONNECTION: "false",
        LOG_STYLE: "cloudwatch",
      },
    });
    try {
      const output = await waitForOutput(
        child,
        /Proxy server listening on 127\.0\.0\.1:\d+[\s\S]*Only this machine can connect/,
        15_000,
      );

      expect(output).toMatch(/Proxy server listening on 127\.0\.0\.1:\d+/);
    } finally {
      child.kill();
    }
  }, 20_000);

  it("logs each setting with where it came from", async () => {
    const child = spawn(process.execPath, [serverPath], {
      cwd: path.dirname(serverPath),
      env: {
        PATH: process.env.PATH,
        CONFIGURATION_FOLDER_PATH: configDir,
        PROXY_SERVER_HTTP_PORT: "0",
        PROXY_SERVER_HTTPS_CONNECTION: "false",
      },
    });
    try {
      const output = await waitForOutput(
        child,
        /Proxy server listening on 127\.0\.0\.1:\d+/,
        15_000,
      );

      expect(output).toContain(
        "PROXY_SERVER_HTTPS_CONNECTION=false (environment)",
      );
      expect(output).toContain("LOG_LEVEL=info (default)");
    } finally {
      child.kill();
    }
  }, 20_000);

  it("logs the lines of .env that earlier versions appended", async () => {
    fs.writeFileSync(
      path.join(configDir, ".env"),
      legacyStartupBlock({
        neptuneNotebook: "false",
        https: "true",
        graphExpHttps: "true",
      }),
    );
    const child = spawn(process.execPath, [serverPath], {
      cwd: path.dirname(serverPath),
      env: {
        PATH: process.env.PATH,
        CONFIGURATION_FOLDER_PATH: configDir,
        PROXY_SERVER_HTTP_PORT: "0",
        PROXY_SERVER_HTTPS_CONNECTION: "false",
      },
    });
    try {
      const output = await waitForOutput(
        child,
        /Proxy server listening on 127\.0\.0\.1:\d+/,
        15_000,
      );

      expect(output).toContain(
        "Ignored lines 1-6 of .env, which earlier versions of Graph Explorer appended at each start. Startup now reads those settings directly, so you can delete the lines.",
      );
    } finally {
      child.kill();
    }
  }, 20_000);

  it("refuses a hostname other than HOST over loopback HTTP", async () => {
    const child = spawn(process.execPath, [serverPath], {
      cwd: path.dirname(serverPath),
      env: {
        PATH: process.env.PATH,
        CONFIGURATION_FOLDER_PATH: configDir,
        PROXY_SERVER_HTTP_PORT: "0",
        PROXY_SERVER_HTTPS_CONNECTION: "false",
        HOST: "graph.example.test",
        LOG_STYLE: "cloudwatch",
      },
    });
    try {
      const output = await waitForOutput(
        child,
        /Proxy server listening on 127\.0\.0\.1:\d+/,
        15_000,
      );
      const port = output.match(/listening on 127\.0\.0\.1:(\d+)/)?.[1];

      expect(await statusFor(port, "other.example.test")).toBe(403);
      expect(await statusFor(port, "graph.example.test")).toBe(200);
    } finally {
      child.kill();
    }
  }, 20_000);

  /**
   * BACKWARD COMPATIBILITY: .env VALUES REACH process.env
   *
   * A `.env` in the configuration folder has always set `process.env` for the
   * whole server, so settings that only libraries read, such as AWS_PROFILE for
   * the AWS SDK, work from it. A value in the real environment
   * still wins over `.env`.
   *
   * Do not delete without confirming that no deployment keeps library
   * settings in a mounted `.env`.
   */
  describe("backward compatibility: .env values reach process.env", () => {
    it("sets values from .env that the environment doesn't, and keeps the environment's", async () => {
      fs.writeFileSync(
        path.join(configDir, ".env"),
        [
          "AWS_PROFILE=from-dotenv",
          "GE_TEST_SENTINEL=from-dotenv",
          "GE_TEST_OVERRIDE=from-dotenv",
          "",
        ].join("\n"),
      );
      const dumpPath = path.join(configDir, "process-env.json");
      const preloadPath = path.join(configDir, "dump-env.mjs");
      // The dump goes out at exit, which the graceful shutdown on SIGTERM reaches.
      fs.writeFileSync(
        preloadPath,
        `import fs from "node:fs";
process.on("exit", () => {
  fs.writeFileSync(${JSON.stringify(dumpPath)}, JSON.stringify(process.env));
});
`,
      );

      const child = spawn(
        process.execPath,
        ["--import", preloadPath, serverPath],
        {
          cwd: path.dirname(serverPath),
          env: {
            PATH: process.env.PATH,
            CONFIGURATION_FOLDER_PATH: configDir,
            PROXY_SERVER_HTTP_PORT: "0",
            PROXY_SERVER_HTTPS_CONNECTION: "false",
            GE_TEST_OVERRIDE: "from-env",
          },
        },
      );
      try {
        await waitForOutput(
          child,
          /Proxy server listening on 127\.0\.0\.1:\d+/,
          15_000,
        );
      } finally {
        const exited = new Promise(resolve => child.once("exit", resolve));
        child.kill();
        await exited;
      }

      expect(JSON.parse(fs.readFileSync(dumpPath, "utf-8"))).toMatchObject({
        AWS_PROFILE: "from-dotenv",
        GE_TEST_SENTINEL: "from-dotenv",
        GE_TEST_OVERRIDE: "from-env",
      });
    }, 20_000);
  });
});

describe("node-server.ts --image-defaults", () => {
  let configDir: string;

  beforeEach(() => {
    configDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-image-defaults-"));
  });

  afterEach(() => {
    fs.rmSync(configDir, { recursive: true, force: true });
  });

  it("exits 1 naming a configuration folder that doesn't exist", async () => {
    const missing = path.join(configDir, "missing");

    const { code, stderr } = await runUntilExit(["--image-defaults"], {
      CONFIGURATION_FOLDER_PATH: missing,
    });

    expect(code).toBe(1);
    expect(stderr).toBe(
      `Configuration folder does not exist: CONFIGURATION_FOLDER_PATH="${missing}"\n`,
    );
  }, 20_000);

  it("exits 1 naming HOST when it can't name the certificate, before writing to cert-info", async () => {
    const certificateFilesBefore = fs.readdirSync(certificateDir);

    const { code, stdout, stderr } = await runUntilExit(["--image-defaults"], {
      CONFIGURATION_FOLDER_PATH: configDir,
      HOST: "my host",
    });

    expect(code).toBe(1);
    expect(stdout + stderr).toContain(
      `HOST "my host" can't name the self-signed certificate. HOST may hold only letters, digits, ".", "-", "_", ":", and "*".`,
    );
    expect(fs.readdirSync(certificateDir)).toStrictEqual(
      certificateFilesBefore,
    );
  }, 20_000);
});
