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

/** Every file in `certDir` and its contents. */
export function snapshotFolder(certDir: string) {
  return Object.fromEntries(
    fs
      .readdirSync(certDir)
      .sort()
      .map(file => [file, fs.readFileSync(path.join(certDir, file))]),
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
    `${path.join(certDir, "cert.conf")} has no "DNS.1 = " line to hold HOST ${host}, so the self-signed certificate can't be generated. Add a "DNS.1 = " line to it, or copy cert.conf from the image into ${certDir}.`,
  );
}

export const DAY_MS = 24 * 60 * 60 * 1000;
