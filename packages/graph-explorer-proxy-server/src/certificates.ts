import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";

import { isMissingFileError, isUnwritableError } from "./paths.ts";

export class CertificateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CertificateError";
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const certificateFiles = [
  "rootCA.key",
  "rootCA.crt",
  "server.key",
  "server.csr",
  "server.crt",
];
// rootCA.crt moves before server.key and server.crt last, so a set a stopped process left half moved shows as a root that didn't sign server.crt.
const generatedFiles = ["rootCA.srl", ...certificateFiles];

const alternativeNameLines = /^DNS\.1 = .*$/gm;
const hostCharacters = /^[A-Za-z0-9._:*-]+$/;

/**
 * Generates a root CA and a server certificate signed by it in `certDir`,
 * valid for `host`. It reads the openssl templates `csr.conf` and `cert.conf`
 * from `certDir` and leaves them as they are. The files replace those in
 * `certDir` only once every openssl step has succeeded. Returns a warning for
 * each template with no `DNS.1 = ` line to hold the host. Throws a
 * {@link CertificateError} naming a certificate path that isn't a writable file,
 * before any file moves.
 */
export function generateCertificates(certDir: string, host: string): string[] {
  const workDir = createWorkDir(certDir, host);
  try {
    const csr = writeConfigFor(host, "csr.conf", certDir, workDir);
    const cert = writeConfigFor(host, "cert.conf", certDir, workDir);
    const inWorkDir = (name: string) => path.join(workDir, name);

    openssl([
      "req",
      "-x509",
      "-sha256",
      "-days",
      "365",
      "-nodes",
      "-newkey",
      "rsa:2048",
      "-subj",
      "/CN=Graph Explorer/C=US/L=Seattle",
      "-keyout",
      inWorkDir("rootCA.key"),
      "-out",
      inWorkDir("rootCA.crt"),
    ]);
    openssl(["genrsa", "-out", inWorkDir("server.key"), "2048"]);
    openssl([
      "req",
      "-new",
      "-key",
      inWorkDir("server.key"),
      "-out",
      inWorkDir("server.csr"),
      "-config",
      csr.configPath,
    ]);
    openssl([
      "x509",
      "-req",
      "-in",
      inWorkDir("server.csr"),
      "-CA",
      inWorkDir("rootCA.crt"),
      "-CAkey",
      inWorkDir("rootCA.key"),
      "-CAcreateserial",
      "-CAserial",
      inWorkDir("rootCA.srl"),
      "-out",
      inWorkDir("server.crt"),
      "-days",
      "365",
      "-sha256",
      "-extfile",
      cert.configPath,
    ]);
    for (const file of generatedFiles) {
      checkReplaceable(path.join(certDir, file), host);
    }
    for (const file of generatedFiles) {
      installFile(inWorkDir(file), path.join(certDir, file), host);
    }
    return [csr.warning, cert.warning].filter(warning => warning != null);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

/** Throws when `target` exists and isn't a file that can be written. */
function checkReplaceable(target: string, host: string) {
  const stats = fs.statSync(target, { throwIfNoEntry: false });
  if (!stats) {
    return;
  }
  if (!stats.isFile()) {
    throw new CertificateError(
      `${target} isn't a file, so the self-signed certificate for HOST ${host} can't replace it. Remove it, or mount a certificate file there.`,
    );
  }
  try {
    fs.accessSync(target, fs.constants.W_OK);
  } catch (error) {
    if (isUnwritableError(error)) {
      throw unwritableFileError(target, host);
    }
    throw error;
  }
}

function unwritableFileError(target: string, host: string) {
  return new CertificateError(
    `${target} can't be written, so the self-signed certificate for HOST ${host} can't replace it. Mount it writable, or mount the whole cert-info folder.`,
  );
}

/** Moves `from` to `to`, writing over `to` in place when it is mounted on its own. */
function installFile(from: string, to: string, host: string) {
  try {
    fs.renameSync(from, to);
  } catch (error) {
    if (!isMountedFileError(error)) {
      throw error;
    }
    writeOver(from, to, host);
  }
}

function isMountedFileError(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "EBUSY";
}

function writeOver(from: string, to: string, host: string) {
  try {
    fs.copyFileSync(from, to);
  } catch (error) {
    if (isUnwritableError(error)) {
      throw unwritableFileError(to, host);
    }
    throw error;
  }
}

/** Writes the template `name` from `certDir` to `workDir` with `host` as its alternative name. */
function writeConfigFor(
  host: string,
  name: string,
  certDir: string,
  workDir: string,
) {
  const templatePath = path.join(certDir, name);
  const template = readTemplate(templatePath, name, certDir);
  const config = template.replace(
    alternativeNameLines,
    () => `DNS.1 = ${host}:*`,
  );
  const configPath = path.join(workDir, name);
  fs.writeFileSync(configPath, config);
  return {
    configPath,
    warning:
      template.match(alternativeNameLines) === null
        ? `${templatePath} has no "DNS.1 = " line, so HOST ${host} was not added to it.`
        : undefined,
  };
}

function createWorkDir(certDir: string, host: string) {
  try {
    // Inside certDir, since a container may have no writable temporary directory.
    return fs.mkdtempSync(path.join(certDir, ".generating-"));
  } catch (error) {
    if (isUnwritableError(error)) {
      throw new CertificateError(
        `The certificate folder ${certDir} must be writable to generate a self-signed certificate for HOST ${host}. Make it writable, or leave HOST unset to use the certificate files already in it.`,
      );
    }
    throw error;
  }
}

function readTemplate(templatePath: string, name: string, certDir: string) {
  try {
    return fs.readFileSync(templatePath, "utf-8");
  } catch (error) {
    if (isMissingFileError(error)) {
      throw new CertificateError(
        `The openssl template ${name} is missing from ${certDir}, so the self-signed certificate can't be generated. Copy csr.conf and cert.conf from the image into ${certDir}, or mount your own certificate files in ${certDir} and leave HOST unset.`,
      );
    }
    throw error;
  }
}

function openssl(args: string[]) {
  try {
    execFileSync("openssl", args, { stdio: ["ignore", "inherit", "inherit"] });
  } catch (error) {
    throw new CertificateError(
      `Generating the self-signed certificate failed: ${messageOf(error)}`,
    );
  }
}

/**
 * Makes sure the certificate files exist. With a `host` it generates a
 * certificate. Without one it reuses the files in `certDir` and throws when
 * any is missing.
 */
export function prepareCertificates({
  certDir,
  host,
  generate,
  logger,
}: {
  certDir: string;
  host: string | undefined;
  generate: (certDir: string, host: string) => string[];
  logger: { info(message: string): void; warn(message: string): void };
}): void {
  if (host) {
    // Refuses only what would garble the templates or the certificate.
    if (!hostCharacters.test(host)) {
      throw new CertificateError(
        `HOST ${JSON.stringify(host)} can't name the self-signed certificate. HOST may hold only letters, digits, ".", "-", "_", ":", and "*".`,
      );
    }
    logger.info(`Generating new self-signed SSL cert using ${host}...`);
    for (const warning of generate(certDir, host)) {
      logger.warn(warning);
    }
    return;
  }

  // A directory counts as missing, as it did for 3.3's `test -f`.
  const missing = certificateFiles.filter(
    file =>
      fs
        .statSync(path.join(certDir, file), { throwIfNoEntry: false })
        ?.isFile() !== true,
  );
  if (missing.length > 0) {
    throw new CertificateError(
      `Missing certificate files in ${certDir}: ${missing.join(" ")}\nPlease specify --env HOST=<hostname> during docker run command to create SSL cert.`,
    );
  }
  logger.info(
    "Found existing self-signed SSL certificate. Re-using existing cert.",
  );
}

