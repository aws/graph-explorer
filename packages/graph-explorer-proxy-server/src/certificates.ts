import { execFileSync } from "child_process";
import { X509Certificate } from "crypto";
import fs from "fs";
import { isIPv4, isIPv6 } from "net";
import path from "path";

import {
  isMissingFileError,
  isPermissionError,
  isUnwritableError,
} from "./paths.ts";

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
// Generation moves these in this order, rootCA.crt first and server.crt last, so a set a stopped process left half moved shows as a root that didn't sign server.crt, which startup won't reuse.
const generatedFiles = [
  "rootCA.crt",
  "rootCA.srl",
  "rootCA.key",
  "server.key",
  "server.csr",
  "server.crt",
];
const ownerOnlyFiles = ["rootCA.key", "server.key"];
/** The files the HTTPS listener reads, all a certificate Graph Explorer didn't generate needs. */
const servedFiles = ["server.key", "server.crt"];

function servedFilesIn(files: string[]) {
  return files.filter(file => servedFiles.includes(file));
}

const alternativeNameLines = /^DNS\.1 = .*$/gm;
const hostCharacters = /^[A-Za-z0-9._:*-]+$/;

/** The name generation gives `host` in the certificate's alternative names. */
function certificateDnsName(host: string) {
  return `${host}:*`;
}

/**
 * Writes the openssl config for the root CA to `workDir` and returns its path.
 * The root may vouch only for TLS servers, and only for the names
 * `permittedSubtrees` permit.
 */
function writeRootConfig(permittedSubtrees: string[], workDir: string) {
  const subtrees = [...permittedSubtrees];
  if (!subtrees.some(subtree => subtree.startsWith("permitted;DNS:"))) {
    subtrees.push("permitted;DNS:.invalid");
  }
  if (!subtrees.some(subtree => subtree.startsWith("permitted;IP:"))) {
    // IPv6 is spelled out, since LibreSSL rejects `::/0`.
    subtrees.push(
      "excluded;IP:0.0.0.0/0.0.0.0",
      "excluded;IP:0:0:0:0:0:0:0:0/0:0:0:0:0:0:0:0",
    );
  }
  // No name can sit under `.invalid`, so a type the server certificate
  // doesn't use permits nothing.
  subtrees.push("permitted;email:.invalid", "permitted;URI:.invalid");
  const configPath = path.join(workDir, "root.conf");
  fs.writeFileSync(
    configPath,
    [
      "[ req ]",
      "distinguished_name = dn",
      "",
      "[ dn ]",
      "",
      // Every extension is named, since LibreSSL's `req -x509` adds none of its own.
      "[ root_ext ]",
      "basicConstraints = critical,CA:TRUE,pathlen:0",
      "keyUsage = critical,keyCertSign,cRLSign",
      "extendedKeyUsage = serverAuth",
      "subjectKeyIdentifier = hash",
      `nameConstraints = critical,${subtrees.join(",")}`,
      "",
    ].join("\n"),
  );
  return configPath;
}

const ipv4HostMask = "255.255.255.255";
const ipv6HostMask = "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff";

/** The name constraint that permits `name`, an alternative name as `X509Certificate` prints it, and for a DNS name the names under it. */
function permittedSubtree(name: string, certConfigPath: string) {
  const dnsName = name.match(/^DNS:(.*)$/)?.[1];
  if (dnsName !== undefined && hostCharacters.test(dnsName)) {
    return `permitted;DNS:${dnsName}`;
  }
  const address = name.match(/^IP Address:(.*)$/)?.[1];
  if (address !== undefined && isIPv4(address)) {
    return `permitted;IP:${address}/${ipv4HostMask}`;
  }
  if (address !== undefined && isIPv6(address)) {
    return `permitted;IP:${address}/${ipv6HostMask}`;
  }
  throw new CertificateError(
    `${certConfigPath} gives the server certificate the name ${name}, which the self-signed certificate can't hold. Name only DNS names of letters, digits, ".", "-", "_", ":", and "*", and IP addresses, in it.`,
  );
}

/** The subject generation gives the root CA, as openssl's `-subj` takes it. */
const rootSubject = "/CN=Graph Explorer/C=US/L=Seattle";
/** {@link rootSubject} as `X509Certificate` prints it. */
const rootSubjectName = rootSubject.slice(1).replaceAll("/", "\n");

/**
 * Generates a root CA and a server certificate signed by it in `certDir`,
 * valid for `host`. The root may vouch only for the server certificate's
 * names, and only for TLS servers. It reads the openssl templates `csr.conf`
 * and `cert.conf` from `certDir` and leaves them as they are. The files
 * replace those in `certDir` only once every openssl step has succeeded.
 * Throws before writing anything when `cert.conf`, which sets the server
 * certificate's names, has no `DNS.1 = ` line to hold the host, or names
 * something other than a DNS name or an IP address, or when `csr.conf` gives
 * the server certificate an email address. Throws a {@link CertificateError}
 * naming a certificate path that isn't a writable file, before any file
 * moves.
 */
export function generateCertificates(certDir: string, host: string): void {
  const csrTemplate = readTemplate("csr.conf", certDir);
  const certTemplate = readTemplate("cert.conf", certDir);
  if (certTemplate.match(alternativeNameLines) === null) {
    throw new CertificateError(
      `${path.join(certDir, "cert.conf")} has no "DNS.1 = " line to hold HOST ${host}, so the self-signed certificate can't be generated. Add a "DNS.1 = " line to it.`,
    );
  }

  const workDir = createWorkDir(certDir, host);
  try {
    const csrConfig = writeConfigFor(host, "csr.conf", csrTemplate, workDir);
    const certConfig = writeConfigFor(host, "cert.conf", certTemplate, workDir);
    const inWorkDir = (name: string) => path.join(workDir, name);
    openssl(certDir, ["genrsa", "-out", inWorkDir("server.key"), "2048"]);
    openssl(certDir, [
      "req",
      "-new",
      "-key",
      inWorkDir("server.key"),
      "-out",
      inWorkDir("server.csr"),
      "-config",
      csrConfig,
    ]);
    const rootConfig = writeRootConfig(
      serverNameSubtrees(certDir, certConfig, workDir),
      workDir,
    );
    openssl(certDir, [
      "req",
      "-x509",
      "-sha256",
      "-days",
      "365",
      "-nodes",
      "-newkey",
      "rsa:2048",
      "-subj",
      rootSubject,
      "-config",
      rootConfig,
      "-extensions",
      "root_ext",
      "-keyout",
      inWorkDir("rootCA.key"),
      "-out",
      inWorkDir("rootCA.crt"),
    ]);
    openssl(certDir, [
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
      certConfig,
    ]);
    // openssl builds differ in the mode they give a new file. A rename carries
    // the mode, and so does the copy over a mounted file.
    for (const file of ownerOnlyFiles) {
      fs.chmodSync(inWorkDir(file), 0o600);
    }
    for (const file of generatedFiles) {
      checkReplaceable(path.join(certDir, file), host);
    }
    for (const file of generatedFiles) {
      installFile(inWorkDir(file), path.join(certDir, file), host);
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * The name constraints that permit the names openssl gives the server
 * certificate from `certConfig` and the request in `workDir`, read from a
 * certificate the request signs for itself, since the root that signs the
 * real one must name them first. Throws a {@link CertificateError} naming
 * `csr.conf` when the subject holds an email address, or `cert.conf` for an
 * alternative name that isn't a DNS name or an IP address.
 */
function serverNameSubtrees(
  certDir: string,
  certConfig: string,
  workDir: string,
) {
  const namesCertificate = path.join(workDir, "names.crt");
  openssl(certDir, [
    "x509",
    "-req",
    "-in",
    path.join(workDir, "server.csr"),
    "-signkey",
    path.join(workDir, "server.key"),
    "-days",
    "1",
    "-extfile",
    certConfig,
    "-out",
    namesCertificate,
  ]);
  const certificate = new X509Certificate(fs.readFileSync(namesCertificate));
  const email = certificate.subject.match(/^emailAddress=(.*)$/m)?.[1];
  if (email !== undefined) {
    throw new CertificateError(
      `${path.join(certDir, "csr.conf")} gives the server certificate the email address ${email}, which the self-signed certificate can't hold. Remove emailAddress from it.`,
    );
  }
  const certConfigPath = path.join(certDir, "cert.conf");
  return (certificate.subjectAltName?.split(", ") ?? []).map(name =>
    permittedSubtree(name, certConfigPath),
  );
}

/** Throws when `target` exists and isn't a file that can be written. */
function checkReplaceable(target: string, host: string) {
  let stats;
  try {
    stats = fs.statSync(target, { throwIfNoEntry: false });
  } catch (error) {
    throw new CertificateError(
      `${target} can't be checked (${messageOf(error)}), so the self-signed certificate for HOST ${host} can't replace it. Fix its permissions, or remove it.`,
    );
  }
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

/** Writes `template` to `workDir` as `name`, with `host` as its alternative name. */
function writeConfigFor(
  host: string,
  name: string,
  template: string,
  workDir: string,
) {
  const configPath = path.join(workDir, name);
  fs.writeFileSync(
    configPath,
    template.replace(
      alternativeNameLines,
      () => `DNS.1 = ${certificateDnsName(host)}`,
    ),
  );
  return configPath;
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

function readTemplate(name: string, certDir: string) {
  try {
    return fs.readFileSync(path.join(certDir, name), "utf-8");
  } catch (error) {
    if (isMissingFileError(error)) {
      throw new CertificateError(
        `The openssl template ${name} is missing from ${certDir}, so the self-signed certificate can't be generated. Copy csr.conf and cert.conf from the image into ${certDir}, or mount your own certificate files in ${certDir} and leave HOST unset.`,
      );
    }
    throw error;
  }
}

function openssl(certDir: string, args: string[]) {
  try {
    execFileSync("openssl", args, { stdio: ["ignore", "inherit", "inherit"] });
  } catch (error) {
    if (isMissingFileError(error)) {
      throw new CertificateError(
        `openssl isn't installed or isn't on PATH, so the self-signed certificate can't be generated. Install openssl, or put ${servedFiles.join(" ")} in ${certDir} and leave HOST unset.`,
      );
    }
    throw new CertificateError(
      `Generating the self-signed certificate failed: ${messageOf(error)}`,
    );
  }
}

/** Whether `file` in `certDir` is a readable file, is missing, or is unreadable, such as for lack of permission or a symlink loop. A directory counts as missing, as it did for 3.3's `test -f`. */
function certificateFileStatus(
  certDir: string,
  file: string,
): "file" | "missing" | "unreadable" {
  const filePath = path.join(certDir, file);
  try {
    if (fs.statSync(filePath, { throwIfNoEntry: false })?.isFile() !== true) {
      return "missing";
    }
    fs.accessSync(filePath, fs.constants.R_OK);
    return "file";
  } catch {
    // Only the paths that use the file decide whether this stops startup.
    return "unreadable";
  }
}

/** Whose the certificates in `cert-info` are, what they name, and when they expire. */
export type CertificateSummary = {
  /**
   * Whose the certificates are, judged from whichever of `server.crt` and
   * `rootCA.crt` exist. `graph-explorer` when `rootCA.crt` has the subject
   * generation gives it and signed `server.crt`; `ambiguous` when both name
   * that root but it didn't sign `server.crt`; `own`, the user's, otherwise.
   */
  provenance: "graph-explorer" | "own" | "ambiguous";
  /** The DNS names in the server certificate's alternative names, if it exists. */
  dnsNames: string[];
  /** The certificate that expires first, the server's or the root's, and when. */
  expiresAt: Date;
  expiringFile: "server.crt" | "rootCA.crt";
};

/**
 * Reads whichever of `server.crt` and `rootCA.crt` aren't missing from
 * `certDir`, at least one of which must be there. Throws a
 * {@link CertificateError} naming the file when either isn't a certificate, or
 * naming every certificate file it can't read.
 */
export function readCertificateSummary(certDir: string): CertificateSummary {
  const server = readCertificateFile(certDir, "server.crt");
  const root = readCertificateFile(certDir, "rootCA.crt");
  let expiring;
  if (root && (!server || root.validToDate < server.validToDate)) {
    expiring = { file: "rootCA.crt" as const, certificate: root };
  } else if (server) {
    expiring = { file: "server.crt" as const, certificate: server };
  } else {
    throw new Error(`${certDir} holds neither server.crt nor rootCA.crt.`);
  }
  return {
    provenance: provenanceOf(server, root),
    dnsNames: (server?.subjectAltName ?? "")
      .split(", ")
      .filter(name => name.startsWith("DNS:"))
      .map(name => name.slice("DNS:".length)),
    expiresAt: expiring.certificate.validToDate,
    expiringFile: expiring.file,
  };
}

function provenanceOf(
  server: X509Certificate | undefined,
  root: X509Certificate | undefined,
): CertificateSummary["provenance"] {
  if (root && root.subject !== rootSubjectName) {
    return "own";
  }
  if (server && server.issuer !== rootSubjectName) {
    return "own";
  }
  if (
    server &&
    root &&
    !(server.checkIssued(root) && server.verify(root.publicKey))
  ) {
    return "ambiguous";
  }
  return "graph-explorer";
}

/** Reads the certificate `file` in `certDir`, or nothing when it is missing. */
function readCertificateFile(certDir: string, file: string) {
  const status = certificateFileStatus(certDir, file);
  if (status === "missing") {
    return undefined;
  }
  if (status === "unreadable") {
    checkReadable(certDir, certificateFiles);
  }
  const filePath = path.join(certDir, file);
  try {
    return new X509Certificate(fs.readFileSync(filePath));
  } catch (error) {
    if (isPermissionError(error)) {
      checkReadable(certDir, certificateFiles);
    }
    throw new CertificateError(
      `${filePath} can't be read as a certificate (${messageOf(error)}). Replace it, or remove the certificate files from ${certDir} so a new self-signed certificate is generated.`,
    );
  }
}

/** What to do with the certificate files in `cert-info` when HOST is set. */
type CertificateCheck =
  | { action: "generate"; reason: string | undefined }
  | { action: "reuse"; expiresOn: string }
  | { action: "serve-own" };

/**
 * Decides from the certificates in `certDir` whether to reuse them, generate
 * new ones for `host`, or serve the user's own as they are. Throws when it
 * can't tell whose the files are, or when the user's own are incomplete.
 */
function checkCertificate(
  certDir: string,
  host: string,
  missing: string[],
  readCertificate: (certDir: string) => CertificateSummary,
): CertificateCheck {
  if (missing.includes("server.crt") && missing.includes("rootCA.crt")) {
    const present = certificateFiles.filter(file => !missing.includes(file));
    if (present.length > 0) {
      throw new CertificateError(
        `${certDir} holds ${present.join(" ")} but neither server.crt nor rootCA.crt, so startup can't tell whether Graph Explorer generated them. Add your server.crt, or remove these files so a new self-signed certificate is generated for HOST ${host}.`,
      );
    }
    return { action: "generate", reason: undefined };
  }

  const certificate = readCertificate(certDir);
  if (certificate.provenance === "ambiguous") {
    throw new CertificateError(
      `${path.join(certDir, "rootCA.crt")} and ${path.join(certDir, "server.crt")} both name Graph Explorer's root CA, but the root CA in rootCA.crt didn't sign server.crt, so startup can't tell whether Graph Explorer generated them. Remove ${certificateFiles.join(" ")} from ${certDir} so a new self-signed certificate is generated for HOST ${host}.`,
    );
  }
  if (certificate.provenance === "own") {
    const missingServed = servedFilesIn(missing);
    if (missingServed.length > 0) {
      throw new CertificateError(
        `Missing certificate files in ${certDir}: ${missingServed.join(" ")}. ${certDir} holds your own certificate, so it isn't regenerated for HOST ${host}. Add the missing files, or remove your certificate files so a new self-signed certificate is generated.`,
      );
    }
    return { action: "serve-own" };
  }
  if (missing.length > 0) {
    return {
      action: "generate",
      reason: `Some certificate files are missing from ${certDir} (${missing.join(" ")}), so a new certificate is generated.`,
    };
  }
  if (!certificate.dnsNames.includes(certificateDnsName(host))) {
    return {
      action: "generate",
      reason: `The existing certificate doesn't name ${host}, so a new certificate is generated.`,
    };
  }
  const expiresOn = certificate.expiresAt.toISOString().slice(0, 10);
  if (certificate.expiresAt.getTime() <= Date.now()) {
    return {
      action: "generate",
      reason: `The existing ${certificate.expiringFile} expired on ${expiresOn}, so a new certificate is generated.`,
    };
  }
  return { action: "reuse", expiresOn };
}

/** Throws a {@link CertificateError} naming each of `files` in `certDir` that can't be read. */
function checkReadable(certDir: string, files: string[]) {
  const unreadable = files
    .filter(file => certificateFileStatus(certDir, file) === "unreadable")
    .map(file => path.join(certDir, file));
  if (unreadable.length > 0) {
    throw new CertificateError(
      `These certificate files can't be read: ${unreadable.join(" ")}. Fix their permissions, or replace them.`,
    );
  }
}

/** Throws a {@link CertificateError} naming `certDir` when the server lacks permission to look inside it, which would make every file in it unreadable. */
function checkSearchable(certDir: string) {
  try {
    fs.accessSync(certDir, fs.constants.X_OK);
  } catch (error) {
    if (isPermissionError(error)) {
      throw new CertificateError(
        `The certificate folder ${certDir} can't be read. Fix its permissions so the server can open it.`,
      );
    }
    // A missing folder holds no files, which the checks below already report.
    if (!isMissingFileError(error)) {
      throw error;
    }
  }
}

function missingFilesError(certDir: string, missing: string[]) {
  return new CertificateError(
    `Missing certificate files in ${certDir}: ${missing.join(" ")}. Set HOST to generate a self-signed certificate, such as --env HOST=<hostname> with docker run, or HOST=<hostname> in .env.`,
  );
}

/**
 * Makes sure the certificate files exist.
 *
 * With a `host`, certificates Graph Explorer generated are reused when all
 * five files exist, the server certificate names `host` as generation writes
 * it, and neither the server certificate nor the root has expired, so a
 * restart or a new container that mounts the same `certDir` keeps the
 * certificate anyone trusted. Otherwise it generates new ones. Certificates
 * it didn't generate are the user's own, served as they are from `server.key`
 * and `server.crt` alone. With a `host`, it throws a {@link CertificateError}
 * when `host` holds a character a certificate name can't, when it can't tell
 * whose the files are or can't read a file it would use, or when the user's own lack
 * `server.key` or `server.crt`. Without a `host` it reuses the files, and
 * throws when `server.key` or `server.crt` is missing or can't be read.
 * Either way, it throws when it lacks permission to open `certDir` itself,
 * naming the folder.
 */
export function prepareCertificates({
  certDir,
  host,
  generate,
  readCertificate,
  logger,
}: {
  certDir: string;
  host: string | undefined;
  generate: (certDir: string, host: string) => void;
  readCertificate: (certDir: string) => CertificateSummary;
  logger: { info(message: string): void; warn(message: string): void };
}): void {
  if (host && !hostCharacters.test(host)) {
    // Refuses only what would garble the templates or the certificate.
    throw new CertificateError(
      `HOST ${JSON.stringify(host)} can't name the self-signed certificate. HOST may hold only letters, digits, ".", "-", "_", ":", and "*".`,
    );
  }

  checkSearchable(certDir);

  const missing = certificateFiles.filter(
    file => certificateFileStatus(certDir, file) === "missing",
  );

  if (!host) {
    const missingServed = servedFilesIn(missing);
    if (missingServed.length > 0) {
      throw missingFilesError(certDir, missingServed);
    }
    checkReadable(certDir, servedFiles);
    logger.info(`Found existing SSL certificate in ${certDir}. Re-using it.`);
    return;
  }

  const check = checkCertificate(certDir, host, missing, readCertificate);
  switch (check.action) {
    case "serve-own":
      checkReadable(certDir, servedFiles);
      logger.warn(
        `HOST ${host} is set, but ${certDir} holds your own certificate, so it is served as it is and HOST isn't used for it.`,
      );
      return;
    case "reuse":
      checkReadable(certDir, certificateFiles);
      logger.info(
        `Found existing self-signed SSL certificate for ${host}, valid until ${check.expiresOn}. Re-using existing cert.`,
      );
      return;
    case "generate":
      if (check.reason) {
        logger.info(check.reason);
      }
      logger.info(`Generating new self-signed SSL cert using ${host}...`);
      generate(certDir, host);
      return;
  }
}
