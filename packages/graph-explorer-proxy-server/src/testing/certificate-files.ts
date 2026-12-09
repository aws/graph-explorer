import { execFileSync } from "child_process";
import { X509Certificate } from "crypto";
import fs from "fs";
import path from "path";

import { CertificateError } from "../certificates.ts";

export const templateDir = path.resolve(import.meta.dirname, "../../cert-info");
export const templates = ["csr.conf", "cert.conf"];
export const certificateFiles = [
  "rootCA.key",
  "rootCA.crt",
  "server.key",
  "server.csr",
  "server.crt",
];

/** Copies the real openssl templates, so tests break if they change. */
export function seedTemplates(certDir: string) {
  for (const template of templates) {
    fs.copyFileSync(
      path.join(templateDir, template),
      path.join(certDir, template),
    );
  }
}

/** The certificate in `file` of `certDir`. */
export function readCertificate(certDir: string, file: string) {
  return new X509Certificate(fs.readFileSync(path.join(certDir, file)));
}

/** Every entry in `certDir` and its contents, or `"directory"` for a directory. */
export function snapshotFolder(certDir: string) {
  return Object.fromEntries(
    fs
      .readdirSync(certDir)
      .sort()
      .map(entry => {
        const entryPath = path.join(certDir, entry);
        return [
          entry,
          fs.statSync(entryPath).isDirectory()
            ? "directory"
            : fs.readFileSync(entryPath),
        ];
      }),
  );
}

/** Replaces the template's `DNS.1 = ` line with a `DNS.2 = ` one. */
export function removeHostLine(certDir: string, template: string) {
  const templatePath = path.join(certDir, template);
  fs.writeFileSync(
    templatePath,
    fs
      .readFileSync(templatePath, "utf-8")
      .replace(/^DNS\.1 = .*$/m, "DNS.2 = custom.example.com"),
  );
}

/** The error for a `cert.conf` in `certDir` with no `DNS.1 = ` line to hold `host`. */
export function certConfWithoutHostLine(certDir: string, host: string) {
  return new CertificateError(
    `${path.join(certDir, "cert.conf")} has no "DNS.1 = " line to hold HOST ${host}, so the self-signed certificate can't be generated. Add a "DNS.1 = " line to it.`,
  );
}

/**
 * Writes the five certificate files from a root CA that isn't Graph
 * Explorer's. Its EC keys generate far faster than RSA ones.
 */
export function writeOwnCertificates(certDir: string) {
  const inCertDir = (name: string) => path.join(certDir, name);
  for (const args of [
    [
      "req",
      "-x509",
      "-sha256",
      "-days",
      "30",
      "-nodes",
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:P-256",
      "-subj",
      "/CN=Example Corp Root CA",
      "-keyout",
      inCertDir("rootCA.key"),
      "-out",
      inCertDir("rootCA.crt"),
    ],
    [
      "genpkey",
      "-algorithm",
      "EC",
      "-pkeyopt",
      "ec_paramgen_curve:P-256",
      "-out",
      inCertDir("server.key"),
    ],
    [
      "req",
      "-new",
      "-key",
      inCertDir("server.key"),
      "-subj",
      "/CN=graph.example.com",
      "-out",
      inCertDir("server.csr"),
    ],
    [
      "x509",
      "-req",
      "-in",
      inCertDir("server.csr"),
      "-CA",
      inCertDir("rootCA.crt"),
      "-CAkey",
      inCertDir("rootCA.key"),
      "-set_serial",
      "01",
      "-out",
      inCertDir("server.crt"),
      "-days",
      "30",
    ],
  ]) {
    execFileSync("openssl", args, { stdio: "ignore" });
  }
}

/** Writes the user's own certificate as only the two files the server serves. */
export function writeOwnServerFiles(certDir: string) {
  writeOwnCertificates(certDir);
  for (const file of ["rootCA.key", "rootCA.crt", "server.csr"]) {
    fs.rmSync(path.join(certDir, file));
  }
}

/** The warning for a `certDir` holding the user's own certificate while HOST is set. */
export function ownCertificateWarning(certDir: string, host: string) {
  return `HOST ${host} is set, but ${certDir} holds your own certificate, so it is served as it is and HOST isn't used for it.`;
}

/** The error naming each of `paths` as unreadable. */
export function unreadableFiles(paths: string[]) {
  return new CertificateError(
    `These certificate files can't be read: ${paths.join(" ")}. Fix their permissions, or replace them.`,
  );
}

export const DAY_MS = 24 * 60 * 60 * 1000;
