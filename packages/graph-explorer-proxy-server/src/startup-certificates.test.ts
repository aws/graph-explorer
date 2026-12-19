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

import { CertificateError } from "./certificates.ts";
import { setUpCertificates } from "./startup-certificates.ts";
import {
  readCertificate,
  seedTemplates,
  snapshotFolder,
} from "./testing/certificate-files.ts";

describe("setUpCertificates", () => {
  let certDir: string;
  const logger = { info: vi.fn(), warn: vi.fn() };

  beforeEach(() => {
    certDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "ge-startup-certificates-"),
    );
    seedTemplates(certDir);
    vi.clearAllMocks();
  });

  afterEach(() => {
    fs.rmSync(certDir, { recursive: true, force: true });
  });

  function setUp({
    https,
    neptuneNotebook = false,
    host,
  }: {
    https: boolean;
    neptuneNotebook?: boolean;
    host: string | undefined;
  }) {
    setUpCertificates({
      env: {
        HOST: host,
        NEPTUNE_NOTEBOOK: neptuneNotebook,
        PROXY_SERVER_HTTPS_CONNECTION: https,
      },
      certDir,
      logger,
    });
  }

  it("logs that SSL is disabled and leaves cert-info alone when HTTPS is off", () => {
    const before = snapshotFolder(certDir);

    setUp({ https: false, host: "localhost" });

    expect(snapshotFolder(certDir)).toStrictEqual(before);
    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      "SSL disabled. Skipping self-signed certificate generation.",
    );
  });

  it("logs the preset notice and leaves cert-info alone under the Neptune Notebook preset", () => {
    const before = snapshotFolder(certDir);

    setUp({ https: false, neptuneNotebook: true, host: "localhost" });

    expect(snapshotFolder(certDir)).toStrictEqual(before);
    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      "Neptune Notebook preset enabled. Skipping self-signed certificate generation.",
    );
  });

  it("generates a certificate for HOST when HTTPS is on", () => {
    setUp({ https: true, host: "localhost" });

    expect(readCertificate(certDir, "server.crt").subjectAltName).toContain(
      "DNS:localhost:*",
    );
  });

  it("reuses the certificate it generated on the next start", () => {
    setUp({ https: true, host: "localhost" });
    const first = snapshotFolder(certDir);

    setUp({ https: true, host: "localhost" });

    expect(snapshotFolder(certDir)).toStrictEqual(first);
    expect(logger.info).toHaveBeenCalledWith(
      expect.stringContaining("Re-using existing cert"),
    );
  });

  it("stops naming server.key and server.crt when HTTPS is on without HOST and they are missing", () => {
    expect(() => setUp({ https: true, host: undefined })).toThrow(
      new CertificateError(
        `Missing certificate files in ${certDir}: server.key server.crt. Set HOST to generate a self-signed certificate, such as --env HOST=<hostname> with docker run, or HOST=<hostname> in .env.`,
      ),
    );
    expect(logger.info).toHaveBeenCalledWith(
      "HOST isn't set, so no self-signed certificate is generated.",
    );
  });
});
