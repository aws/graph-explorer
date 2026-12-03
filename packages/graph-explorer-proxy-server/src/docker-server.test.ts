import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { certificateDir } from "./paths.ts";

const serverPath = path.resolve(import.meta.dirname, "docker-server.ts");

/** Runs the image's server until it exits, and reports what it printed. */
function runUntilExit(env: Record<string, string | undefined>) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>(
    (resolve, reject) => {
      const child = spawn(process.execPath, [serverPath], {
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

describe("docker-server.ts", () => {
  let configDir: string;

  beforeEach(() => {
    configDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-docker-server-"));
  });

  afterEach(() => {
    fs.rmSync(configDir, { recursive: true, force: true });
  });

  it("exits 1 naming a configuration folder that doesn't exist", async () => {
    const missing = path.join(configDir, "missing");

    const { code, stderr } = await runUntilExit({
      CONFIGURATION_FOLDER_PATH: missing,
    });

    expect(code).toBe(1);
    expect(stderr).toBe(
      `Configuration folder does not exist: CONFIGURATION_FOLDER_PATH="${missing}"\n`,
    );
  }, 20_000);

  it("exits 1 naming HOST when it can't name the certificate, before writing to cert-info", async () => {
    const certificateFilesBefore = fs.readdirSync(certificateDir);

    const { code, stdout, stderr } = await runUntilExit({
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
