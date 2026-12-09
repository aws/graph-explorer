import { execFileSync } from "child_process";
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

import {
  CertificateError,
  type CertificateSummary,
  generateCertificates,
  prepareCertificates,
  readCertificateSummary,
} from "./certificates.ts";
import { catchError } from "./testing.ts";
import {
  certConfWithoutHostLine,
  certificateFiles,
  DAY_MS,
  readCertificate,
  removeHostLine,
  seedTemplates,
  snapshotFolder,
} from "./testing/certificate-files.ts";

function seedCertificateFiles(certDir: string, files = certificateFiles) {
  for (const file of files) {
    fs.writeFileSync(path.join(certDir, file), "placeholder");
  }
}

/**
 * Writes the five certificate files from a root CA that isn't Graph
 * Explorer's. Its EC keys generate far faster than RSA ones.
 */
function writeOwnCertificates(certDir: string) {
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

function ownCertificateWarning(certDir: string, host: string) {
  return `HOST ${host} is set, but ${certDir} holds your own certificate, so it is served as it is and HOST isn't used for it.`;
}

function ownCertificateMissingFiles(
  certDir: string,
  host: string,
  missing: string[],
) {
  return new CertificateError(
    `Missing certificate files in ${certDir}: ${missing.join(" ")}. ${certDir} holds your own certificate, so it isn't regenerated for HOST ${host}. Add the missing files, or remove your certificate files so a new self-signed certificate is generated.`,
  );
}

function unclearProvenance(certDir: string, host: string) {
  return new CertificateError(
    `${path.join(certDir, "rootCA.crt")} and ${path.join(certDir, "server.crt")} both name Graph Explorer's root CA, but the root CA in rootCA.crt didn't sign server.crt, so startup can't tell whether Graph Explorer generated them. Remove rootCA.key rootCA.crt server.key server.csr server.crt from ${certDir} so a new self-signed certificate is generated for HOST ${host}.`,
  );
}

function unreadableFiles(paths: string[]) {
  return new CertificateError(
    `These certificate files can't be read: ${paths.join(" ")}. Fix their permissions, or replace them.`,
  );
}

function missingFiles(certDir: string, missing: string[]) {
  return new CertificateError(
    `Missing certificate files in ${certDir}: ${missing.join(" ")}. Set HOST in the environment to generate a self-signed certificate, such as --env HOST=<hostname> with docker run or HOST=<hostname> pnpm start.`,
  );
}

describe("readCertificateSummary", () => {
  let certDir: string;

  beforeEach(() => {
    certDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-read-cert-test-"));
    seedTemplates(certDir);
    generateCertificates(certDir, "my-host.example.com");
  });

  afterEach(() => {
    fs.rmSync(certDir, { recursive: true, force: true });
  });

  /** Replaces the root with one issued for `days`. */
  function reissueRoot(days: number) {
    execFileSync("openssl", [
      "req",
      "-x509",
      "-sha256",
      "-days",
      String(days),
      "-nodes",
      "-newkey",
      "rsa:2048",
      "-subj",
      "/CN=Graph Explorer",
      "-keyout",
      path.join(certDir, "rootCA.key"),
      "-out",
      path.join(certDir, "rootCA.crt"),
    ]);
  }

  it("reads the name generation gives the host", () => {
    expect(readCertificateSummary(certDir).dnsNames).toStrictEqual([
      "my-host.example.com:*",
    ]);
  });

  it("reports the root when it expires first", () => {
    reissueRoot(30);

    const { expiresAt, expiringFile } = readCertificateSummary(certDir);

    expect(expiringFile).toBe("rootCA.crt");
    expect(expiresAt).toStrictEqual(
      readCertificate(certDir, "rootCA.crt").validToDate,
    );
  });

  it("reports the server certificate when it expires first", () => {
    reissueRoot(400);

    const { expiresAt, expiringFile } = readCertificateSummary(certDir);

    expect(expiringFile).toBe("server.crt");
    expect(expiresAt).toStrictEqual(
      readCertificate(certDir, "server.crt").validToDate,
    );
  });

  it.for(["server.crt", "rootCA.crt"])(
    "throws naming %s when it isn't a certificate",
    file => {
      fs.writeFileSync(path.join(certDir, file), "placeholder");

      const error = catchError(() => readCertificateSummary(certDir));

      expect(error).toBeInstanceOf(CertificateError);
      const [before, after] = error.message.split("PEM routines");
      expect(before).toMatch(
        `${path.join(certDir, file)} can't be read as a certificate (`,
      );
      expect(after).toMatch(
        `). Replace it, or remove the certificate files from ${certDir} so a new self-signed certificate is generated.`,
      );
    },
  );

  it("says Graph Explorer issued the certificates it generates", () => {
    expect(readCertificateSummary(certDir).provenance).toBe("graph-explorer");
  });

  it("says certificates from another root CA are the user's own", () => {
    writeOwnCertificates(certDir);

    expect(readCertificateSummary(certDir).provenance).toBe("own");
  });

  it("says a server certificate from another root CA is the user's own, even beside Graph Explorer's rootCA.crt", () => {
    const otherDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-own-cert-"));
    try {
      writeOwnCertificates(otherDir);
      fs.copyFileSync(
        path.join(otherDir, "server.crt"),
        path.join(certDir, "server.crt"),
      );
    } finally {
      fs.rmSync(otherDir, { recursive: true, force: true });
    }

    expect(readCertificateSummary(certDir).provenance).toBe("own");
  });

  // Each generation makes a new root CA with the same name.
  it(
    "can't tell whose a server certificate is when it names Graph Explorer's root CA but this rootCA.crt didn't sign it",
    {
      timeout: 20_000,
    },
    () => {
      const otherDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-other-run-"));
      try {
        seedTemplates(otherDir);
        generateCertificates(otherDir, "my-host.example.com");
        fs.copyFileSync(
          path.join(otherDir, "server.crt"),
          path.join(certDir, "server.crt"),
        );
      } finally {
        fs.rmSync(otherDir, { recursive: true, force: true });
      }

      expect(readCertificateSummary(certDir).provenance).toBe("ambiguous");
    },
  );

  it("judges rootCA.crt alone by its subject", () => {
    fs.rmSync(path.join(certDir, "server.crt"));
    expect(readCertificateSummary(certDir)).toMatchObject({
      provenance: "graph-explorer",
      dnsNames: [],
      expiringFile: "rootCA.crt",
    });

    writeOwnCertificates(certDir);
    fs.rmSync(path.join(certDir, "server.crt"));
    expect(readCertificateSummary(certDir).provenance).toBe("own");
  });

  it("judges server.crt alone by its issuer", () => {
    fs.rmSync(path.join(certDir, "rootCA.crt"));
    expect(readCertificateSummary(certDir)).toMatchObject({
      provenance: "graph-explorer",
      dnsNames: ["my-host.example.com:*"],
      expiringFile: "server.crt",
    });

    writeOwnCertificates(certDir);
    fs.rmSync(path.join(certDir, "rootCA.crt"));
    expect(readCertificateSummary(certDir).provenance).toBe("own");
  });
});

describe("prepareCertificates", () => {
  let certDir: string;
  const generate = vi.fn<(certDir: string, host: string) => void>();
  const logger = { info: vi.fn(), warn: vi.fn() };
  const farFuture = new Date("2999-01-01T00:00:00Z");

  /** The certificate `readCertificate` finds in `certDir`. */
  let certificate: CertificateSummary | Error;
  const readCertificate = vi.fn((_certDir: string) => {
    if (certificate instanceof Error) {
      throw certificate;
    }
    return certificate;
  });

  beforeEach(() => {
    certDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-prepare-test-"));
    certificate = {
      provenance: "graph-explorer",
      dnsNames: ["localhost:*"],
      expiresAt: farFuture,
      expiringFile: "server.crt",
    };
    vi.clearAllMocks();
    generate.mockReset();
  });

  afterEach(() => {
    fs.rmSync(certDir, { recursive: true, force: true });
  });

  function prepare(host: string | undefined) {
    return prepareCertificates({
      certDir,
      host,
      generate,
      readCertificate,
      logger,
    });
  }

  it("generates for the host when cert-info holds no certificate files", () => {
    prepare("localhost");

    expect(generate).toHaveBeenCalledExactlyOnceWith(certDir, "localhost");
    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      "Generating new self-signed SSL cert using localhost...",
    );
  });

  // A restart, or a new container that mounts the same cert-info volume.
  it("reuses the certificate that names the host and hasn't expired", () => {
    seedCertificateFiles(certDir);

    prepare("localhost");

    expect(generate).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      "Found existing self-signed SSL certificate for localhost, valid until 2999-01-01. Re-using existing cert.",
    );
  });

  it("generates again when the certificate names another host", () => {
    seedCertificateFiles(certDir);
    certificate = {
      provenance: "graph-explorer",
      dnsNames: ["other.example.com:*"],
      expiresAt: farFuture,
      expiringFile: "server.crt",
    };

    prepare("localhost");

    expect(generate).toHaveBeenCalledExactlyOnceWith(certDir, "localhost");
    expect(logger.info).toHaveBeenCalledWith(
      "The existing certificate doesn't name localhost, so a new certificate is generated.",
    );
  });

  // The name generation writes ends in ":*", so the bare host isn't it.
  it("generates again when the certificate lists only the bare host", () => {
    seedCertificateFiles(certDir);
    certificate = {
      provenance: "graph-explorer",
      dnsNames: ["localhost"],
      expiresAt: farFuture,
      expiringFile: "server.crt",
    };

    prepare("localhost");

    expect(generate).toHaveBeenCalledExactlyOnceWith(certDir, "localhost");
  });

  it.for(["server.crt", "rootCA.crt"] as const)(
    "generates again when %s has expired, naming it",
    expiringFile => {
      seedCertificateFiles(certDir);
      certificate = {
        provenance: "graph-explorer",
        dnsNames: ["localhost:*"],
        expiresAt: new Date("2020-03-04T05:06:07Z"),
        expiringFile,
      };

      prepare("localhost");

      expect(generate).toHaveBeenCalledExactlyOnceWith(certDir, "localhost");
      expect(logger.info).toHaveBeenCalledWith(
        `The existing ${expiringFile} expired on 2020-03-04, so a new certificate is generated.`,
      );
    },
  );

  it("stops when a certificate can't be read", () => {
    seedCertificateFiles(certDir);
    certificate = new CertificateError("server.crt can't be read");

    expect(() => prepare("localhost")).toThrow(certificate);

    expect(generate).not.toHaveBeenCalled();
  });

  it("serves the user's own certificate as it is, warning that HOST isn't used for it", () => {
    seedCertificateFiles(certDir);
    certificate = {
      provenance: "own",
      dnsNames: ["graph.example.com"],
      expiresAt: farFuture,
      expiringFile: "server.crt",
    };

    prepare("localhost");

    expect(generate).not.toHaveBeenCalled();
    expect(logger.info).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      ownCertificateWarning(certDir, "localhost"),
    );
  });

  it("stops when the user's own certificate is missing its key, naming only server.key", () => {
    seedCertificateFiles(certDir, ["rootCA.key", "rootCA.crt", "server.crt"]);
    certificate = {
      provenance: "own",
      dnsNames: ["graph.example.com"],
      expiresAt: farFuture,
      expiringFile: "server.crt",
    };

    expect(() => prepare("localhost")).toThrow(
      ownCertificateMissingFiles(certDir, "localhost", ["server.key"]),
    );
    expect(generate).not.toHaveBeenCalled();
  });

  it("stops when it can't tell whose the certificate is", () => {
    seedCertificateFiles(certDir);
    certificate = {
      provenance: "ambiguous",
      dnsNames: ["localhost:*"],
      expiresAt: farFuture,
      expiringFile: "server.crt",
    };

    expect(() => prepare("localhost")).toThrow(
      unclearProvenance(certDir, "localhost"),
    );
    expect(generate).not.toHaveBeenCalled();
  });

  // Without a certificate, nothing says whose the keys are.
  it("stops naming the files when cert-info holds keys but neither certificate", () => {
    seedCertificateFiles(certDir, ["rootCA.key", "server.key"]);

    expect(() => prepare("localhost")).toThrow(
      new CertificateError(
        `${certDir} holds rootCA.key server.key but neither server.crt nor rootCA.crt, so startup can't tell whether Graph Explorer generated them. Add your server.crt, or remove these files so a new self-signed certificate is generated for HOST localhost.`,
      ),
    );
    expect(readCertificate).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it("generates again when some certificate files are missing, naming them", () => {
    seedCertificateFiles(certDir, ["rootCA.key", "rootCA.crt", "server.key"]);

    prepare("localhost");

    expect(generate).toHaveBeenCalledExactlyOnceWith(certDir, "localhost");
    expect(logger.info).toHaveBeenCalledWith(
      `Some certificate files are missing from ${certDir} (server.csr server.crt), so a new certificate is generated.`,
    );
  });

  it("reuses the files in cert-info without a host, whatever they name", () => {
    seedCertificateFiles(certDir);

    prepare(undefined);

    expect(generate).not.toHaveBeenCalled();
    expect(readCertificate).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      `Found existing SSL certificate in ${certDir}. Re-using it.`,
    );
  });

  it("names server.key and server.crt when both are missing without a host", () => {
    seedCertificateFiles(certDir, ["rootCA.key", "rootCA.crt", "server.csr"]);

    expect(() => prepare(undefined)).toThrow(
      missingFiles(certDir, ["server.key", "server.crt"]),
    );
  });

  // Docker creates a directory for a bind mount whose host path doesn't exist.
  it("names a certificate file that is a directory as missing without a host", () => {
    seedCertificateFiles(certDir, certificateFiles.slice(0, -1));
    fs.mkdirSync(path.join(certDir, "server.crt"));

    expect(() => prepare(undefined)).toThrow(
      missingFiles(certDir, ["server.crt"]),
    );
  });

  it.for([
    "localhost",
    "127.0.0.1",
    "::1",
    "graph-explorer.example.com",
    "*.example.com",
    "my_host",
  ])("generates for the host %s", host => {
    prepare(host);

    expect(generate).toHaveBeenCalledExactlyOnceWith(certDir, host);
  });

  it.for([
    "my host",
    " localhost",
    "localhost\nDNS.2 = extra.example.com",
    "a/b",
    "a&b",
    "a\\b",
    "host$",
  ])(
    "refuses the host %j before generating, naming HOST and the characters it may hold",
    host => {
      seedCertificateFiles(certDir);

      expect(() => prepare(host)).toThrow(
        new CertificateError(
          `HOST ${JSON.stringify(host)} can't name the self-signed certificate. HOST may hold only letters, digits, ".", "-", "_", ":", and "*".`,
        ),
      );
      expect(generate).not.toHaveBeenCalled();
      expect(readCertificate).not.toHaveBeenCalled();
      expect(logger.info).not.toHaveBeenCalled();
    },
  );

  it("treats an empty host as no host", () => {
    expect(() => prepare("")).toThrow(
      new CertificateError(
        `Missing certificate files in ${certDir}: server.key server.crt. Set HOST in the environment to generate a self-signed certificate, such as --env HOST=<hostname> with docker run or HOST=<hostname> pnpm start.`,
      ),
    );
    expect(generate).not.toHaveBeenCalled();
  });
});

describe("prepareCertificates with the certificates generation writes", () => {
  let certDir: string;
  const logger = { info: vi.fn(), warn: vi.fn() };

  beforeEach(() => {
    certDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-reuse-test-"));
    seedTemplates(certDir);
    vi.clearAllMocks();
  });

  afterEach(() => {
    fs.chmodSync(certDir, 0o755);
    fs.rmSync(certDir, { recursive: true, force: true });
  });

  const generate = vi.fn(generateCertificates);

  function prepare(host: string | undefined) {
    prepareCertificates({
      certDir,
      host,
      generate,
      readCertificate: readCertificateSummary,
      logger,
    });
  }

  /** Runs {@link prepare} for `host` and says whether it generated a new certificate. */
  function prepareGenerates(host: string) {
    generate.mockClear();
    prepare(host);
    return generate.mock.calls.length > 0;
  }

  function rootFingerprint() {
    return readCertificate(certDir, "rootCA.crt").fingerprint256;
  }

  it("keeps the certificate for the same host and replaces it for another", () => {
    expect(prepareGenerates("my-host.example.com")).toBe(true);
    const first = rootFingerprint();

    expect(prepareGenerates("my-host.example.com")).toBe(false);
    expect(rootFingerprint()).toBe(first);

    expect(prepareGenerates("other.example.com")).toBe(true);
    expect(rootFingerprint()).not.toBe(first);
  });

  it("serves the user's own certificate unchanged, warning that HOST isn't used for it", () => {
    writeOwnCertificates(certDir);
    const before = snapshotFolder(certDir);

    expect(prepareGenerates("localhost")).toBe(false);

    expect(snapshotFolder(certDir)).toStrictEqual(before);
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      ownCertificateWarning(certDir, "localhost"),
    );
  });

  /** Writes the user's own certificate as only the two files the server serves. */
  function writeOwnServerFiles() {
    writeOwnCertificates(certDir);
    for (const file of ["rootCA.key", "rootCA.crt", "server.csr"]) {
      fs.rmSync(path.join(certDir, file));
    }
  }

  it("serves the user's own server.key and server.crt alone without a host", () => {
    writeOwnServerFiles();
    const before = snapshotFolder(certDir);

    prepare(undefined);

    expect(snapshotFolder(certDir)).toStrictEqual(before);
    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      `Found existing SSL certificate in ${certDir}. Re-using it.`,
    );
  });

  it("serves the user's own server.key and server.crt alone with a host, warning that HOST isn't used for it", () => {
    writeOwnServerFiles();
    const before = snapshotFolder(certDir);

    expect(prepareGenerates("localhost")).toBe(false);

    expect(snapshotFolder(certDir)).toStrictEqual(before);
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      ownCertificateWarning(certDir, "localhost"),
    );
  });

  it("stops naming server.key when cert-info holds only server.crt without a host", () => {
    writeOwnServerFiles();
    fs.rmSync(path.join(certDir, "server.key"));

    expect(() => prepare(undefined)).toThrow(
      missingFiles(certDir, ["server.key"]),
    );
  });

  it("stops naming only server.key when the user's own certificate is missing it and server.csr, leaving cert-info as it is", () => {
    writeOwnCertificates(certDir);
    fs.rmSync(path.join(certDir, "server.key"));
    fs.rmSync(path.join(certDir, "server.csr"));
    const before = snapshotFolder(certDir);

    expect(() => prepare("localhost")).toThrow(
      ownCertificateMissingFiles(certDir, "localhost", ["server.key"]),
    );
    expect(snapshotFolder(certDir)).toStrictEqual(before);
  });

  it("generates again when the certificate Graph Explorer generated is missing rootCA.crt", () => {
    prepare("localhost");
    fs.rmSync(path.join(certDir, "rootCA.crt"));

    expect(prepareGenerates("localhost")).toBe(true);
  });

  it("reuses the certificate Graph Explorer generated without rootCA.crt when there is no host", () => {
    prepare("localhost");
    fs.rmSync(path.join(certDir, "rootCA.crt"));
    const before = snapshotFolder(certDir);

    prepare(undefined);

    expect(snapshotFolder(certDir)).toStrictEqual(before);
  });

  describe.skipIf(process.platform === "win32")("file permissions", () => {
    function makeUnreadable(file: string) {
      fs.chmodSync(path.join(certDir, file), 0o000);
    }

    it("stops naming server.key when it can't be read, before reusing the certificate", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      prepare("localhost");
      makeUnreadable("server.key");

      expect(() => prepare("localhost")).toThrow(
        unreadableFiles([path.join(certDir, "server.key")]),
      );
      expect(logger.info).not.toHaveBeenCalledWith(
        expect.stringContaining("Re-using existing cert"),
      );
    });

    it("stops naming server.csr when it can't be read, before reusing the certificate", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      prepare("localhost");
      makeUnreadable("server.csr");

      expect(() => prepare("localhost")).toThrow(
        unreadableFiles([path.join(certDir, "server.csr")]),
      );
      expect(logger.info).not.toHaveBeenCalledWith(
        expect.stringContaining("Re-using existing cert"),
      );
    });

    it("stops naming server.key when it can't be read without a host, before reusing the files", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      writeOwnCertificates(certDir);
      makeUnreadable("server.key");

      expect(() => prepare(undefined)).toThrow(
        unreadableFiles([path.join(certDir, "server.key")]),
      );
      expect(logger.info).not.toHaveBeenCalledWith(
        `Found existing SSL certificate in ${certDir}. Re-using it.`,
      );
    });

    it("stops naming rootCA.crt and server.key together when neither can be read", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      prepare("localhost");
      makeUnreadable("rootCA.crt");
      makeUnreadable("server.key");

      expect(() => prepare("localhost")).toThrow(
        unreadableFiles([
          path.join(certDir, "rootCA.crt"),
          path.join(certDir, "server.key"),
        ]),
      );
    });

    it("stops naming only rootCA.crt when it can't be read beside a missing file", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      prepare("localhost");
      fs.rmSync(path.join(certDir, "server.csr"));
      makeUnreadable("rootCA.crt");

      expect(() => prepare("localhost")).toThrow(
        unreadableFiles([path.join(certDir, "rootCA.crt")]),
      );
    });

    it("serves the user's own certificate when server.csr can't be read, warning that HOST isn't used for it", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      writeOwnCertificates(certDir);
      makeUnreadable("server.csr");

      expect(prepareGenerates("localhost")).toBe(false);

      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
        ownCertificateWarning(certDir, "localhost"),
      );
    });

    it("stops naming server.key when it can't be read, before serving the user's own certificate", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      writeOwnCertificates(certDir);
      makeUnreadable("server.key");

      expect(() => prepare("localhost")).toThrow(
        unreadableFiles([path.join(certDir, "server.key")]),
      );
      expect(logger.warn).not.toHaveBeenCalled();
    });
  });

  // Docker creates a directory for a bind mount whose host path doesn't exist.
  it("stops naming server.crt as missing when it is a directory beside the user's own root", () => {
    writeOwnCertificates(certDir);
    fs.rmSync(path.join(certDir, "server.crt"));
    fs.mkdirSync(path.join(certDir, "server.crt"));
    const before = snapshotFolder(certDir);

    expect(() => prepare("localhost")).toThrow(
      ownCertificateMissingFiles(certDir, "localhost", ["server.crt"]),
    );
    expect(snapshotFolder(certDir)).toStrictEqual(before);
  });

  it("stops naming server.crt when it is a directory beside Graph Explorer's root, leaving cert-info as it is", () => {
    prepare("localhost");
    fs.rmSync(path.join(certDir, "server.crt"));
    fs.mkdirSync(path.join(certDir, "server.crt"));
    const before = snapshotFolder(certDir);

    expect(() => prepare("localhost")).toThrow(
      new CertificateError(
        `${path.join(certDir, "server.crt")} isn't a file, so the self-signed certificate for HOST localhost can't replace it. Remove it, or mount a certificate file there.`,
      ),
    );
    expect(snapshotFolder(certDir)).toStrictEqual(before);
  });

  // What a generation interrupted between moving rootCA.crt and server.crt leaves.
  it(
    "stops when Graph Explorer's root CA in cert-info didn't sign its server.crt, leaving cert-info as it is",
    {
      timeout: 20_000,
    },
    () => {
      prepare("localhost");
      const otherDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-other-run-"));
      try {
        seedTemplates(otherDir);
        generateCertificates(otherDir, "localhost");
        fs.copyFileSync(
          path.join(otherDir, "server.crt"),
          path.join(certDir, "server.crt"),
        );
      } finally {
        fs.rmSync(otherDir, { recursive: true, force: true });
      }
      const before = snapshotFolder(certDir);

      expect(() => prepare("localhost")).toThrow(
        unclearProvenance(certDir, "localhost"),
      );
      expect(snapshotFolder(certDir)).toStrictEqual(before);
    },
  );

  it(
    "keeps the certificate when generating one for another host fails, and reuses it on the next start",
    {
      timeout: 20_000,
    },
    () => {
      prepare("my-host.example.com");
      const first = rootFingerprint();
      const certConf = path.join(certDir, "cert.conf");
      const shipped = fs.readFileSync(certConf, "utf-8");
      // openssl rejects the extensions only when it signs server.crt, its last step.
      fs.writeFileSync(certConf, `${shipped}\nINVALID\n`);
      const before = snapshotFolder(certDir);

      expect(() => prepare("other.example.com")).toThrow(CertificateError);
      expect(snapshotFolder(certDir)).toStrictEqual(before);

      fs.writeFileSync(certConf, shipped);
      expect(prepareGenerates("my-host.example.com")).toBe(false);
      expect(rootFingerprint()).toBe(first);
    },
  );

  it("stops naming server.crt when it isn't a certificate, leaving cert-info as it is", () => {
    prepare("localhost");
    fs.writeFileSync(path.join(certDir, "server.crt"), "placeholder");
    const before = snapshotFolder(certDir);

    const error = catchError(() => prepare("localhost"));

    expect(error).toBeInstanceOf(CertificateError);
    expect(
      error.message.startsWith(
        `${path.join(certDir, "server.crt")} can't be read as a certificate (`,
      ),
    ).toBe(true);
    expect(snapshotFolder(certDir)).toStrictEqual(before);
  });

  it("stops, keeping the certificate for another host, when cert.conf has no DNS.1 line to hold the new one", () => {
    prepare("other.example.com");
    removeHostLine(certDir, "cert.conf");
    const before = snapshotFolder(certDir);

    expect(() => prepare("localhost")).toThrow(
      certConfWithoutHostLine(certDir, "localhost"),
    );
    expect(snapshotFolder(certDir)).toStrictEqual(before);
  });

  // A restart with a read-only root filesystem keeps nothing outside cert-info.
  it("keeps the certificate on a restart when cert-info can't be written", ({
    skip,
  }) => {
    // Root ignores file permissions, so chmod can't make anything read-only.
    skip(process.getuid?.() === 0);
    expect(prepareGenerates("localhost")).toBe(true);
    const first = rootFingerprint();
    fs.chmodSync(certDir, 0o555);

    expect(prepareGenerates("localhost")).toBe(false);
    expect(rootFingerprint()).toBe(first);
  });

  describe("as time passes", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("keeps the certificate until it expires, then replaces it", () => {
      expect(prepareGenerates("my-host.example.com")).toBe(true);
      const first = rootFingerprint();

      vi.setSystemTime(Date.now() + 364 * DAY_MS);
      expect(prepareGenerates("my-host.example.com")).toBe(false);

      vi.setSystemTime(Date.now() + 2 * DAY_MS);
      expect(prepareGenerates("my-host.example.com")).toBe(true);
      expect(rootFingerprint()).not.toBe(first);
    });
  });
});
