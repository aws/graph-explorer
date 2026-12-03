import { execFileSync } from "child_process";
import { X509Certificate } from "crypto";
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

const templateDir = path.resolve(import.meta.dirname, "../cert-info");
const templates = ["csr.conf", "cert.conf"];
const certificateFiles = [
  "rootCA.key",
  "rootCA.crt",
  "server.key",
  "server.csr",
  "server.crt",
];

/** Copies the real openssl templates, so tests break if they change. */
function seedTemplates(certDir: string) {
  for (const template of templates) {
    fs.copyFileSync(
      path.join(templateDir, template),
      path.join(certDir, template),
    );
  }
}

function seedCertificateFiles(certDir: string, files = certificateFiles) {
  for (const file of files) {
    fs.writeFileSync(path.join(certDir, file), "placeholder");
  }
}

function readTemplates(certDir: string) {
  return templates.map(template =>
    fs.readFileSync(path.join(certDir, template), "utf-8"),
  );
}

/** The `openssl x509 -text` output of a certificate. */
function describeCertificate(certDir: string, file: string) {
  return execFileSync(
    "openssl",
    ["x509", "-noout", "-text", "-in", path.join(certDir, file)],
    { encoding: "utf-8" },
  );
}

function readCertificate(certDir: string, file: string) {
  return new X509Certificate(fs.readFileSync(path.join(certDir, file)));
}

/** Every file in `certDir` and its contents. */
function snapshotFolder(certDir: string) {
  return Object.fromEntries(
    fs
      .readdirSync(certDir)
      .sort()
      .map(file => [file, fs.readFileSync(path.join(certDir, file))]),
  );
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

/** Replaces the template's `DNS.1 = ` line with a `DNS.2 = ` one. */
function removeHostLine(certDir: string, template: string) {
  const templatePath = path.join(certDir, template);
  fs.writeFileSync(
    templatePath,
    fs
      .readFileSync(templatePath, "utf-8")
      .replace(/^DNS\.1 = .*$/m, "DNS.2 = custom.example.com"),
  );
}

function certConfWithoutHostLine(certDir: string, host: string) {
  return new CertificateError(
    `${path.join(certDir, "cert.conf")} has no "DNS.1 = " line to hold HOST ${host}, so the self-signed certificate can't be generated. Add a "DNS.1 = " line to it, or copy cert.conf from the image into ${certDir}.`,
  );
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

function missingFiles(certDir: string, missing: string[]) {
  return new CertificateError(
    `Missing certificate files in ${certDir}: ${missing.join(" ")}\nPlease specify --env HOST=<hostname> during docker run command to create SSL cert.`,
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How far a certificate's validity is from 365 days. openssl may read the
 * clock for its start and end a second apart.
 */
function offsetFrom365Days(certificate: X509Certificate) {
  return Math.abs(
    certificate.validToDate.getTime() -
      certificate.validFromDate.getTime() -
      365 * DAY_MS,
  );
}

function catchError(run: () => void) {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error("Expected an error to be thrown");
}

describe("generateCertificates", () => {
  let certDir: string;

  beforeEach(() => {
    certDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-certificates-test-"));
    seedTemplates(certDir);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.chmodSync(certDir, 0o755);
    fs.rmSync(certDir, { recursive: true, force: true });
  });

  it("writes the root CA, the server key, request, and certificate", () => {
    generateCertificates(certDir, "localhost");

    expect(fs.readdirSync(certDir).sort()).toStrictEqual(
      [...templates, ...certificateFiles, "rootCA.srl"].sort(),
    );
  });

  it("leaves the templates as they were", () => {
    const before = readTemplates(certDir);

    generateCertificates(certDir, "my-host.example.com");

    expect(readTemplates(certDir)).toStrictEqual(before);
  });

  it("signs a server certificate for the host with the root CA", () => {
    generateCertificates(certDir, "my-host.example.com");

    expect(describeCertificate(certDir, "server.crt")).toContain(
      "DNS:my-host.example.com:*",
    );
    const root = new X509Certificate(
      fs.readFileSync(path.join(certDir, "rootCA.crt")),
    );
    const server = new X509Certificate(
      fs.readFileSync(path.join(certDir, "server.crt")),
    );
    expect(server.verify(root.publicKey)).toBe(true);
  });

  it("issues the root and server certificates for 365 days with 2048-bit RSA keys, and a server certificate browsers can use for TLS", () => {
    generateCertificates(certDir, "localhost");

    const root = readCertificate(certDir, "rootCA.crt");
    const server = readCertificate(certDir, "server.crt");
    expect(root.subject).toBe("CN=Graph Explorer\nC=US\nL=Seattle");
    expect(offsetFrom365Days(root)).toBeLessThanOrEqual(1000);
    expect(server.subject).toBe(
      "C=US\nST=Washington\nL=Seattle\nO=Graph Explorer\nCN=Graph Explorer",
    );
    expect(offsetFrom365Days(server)).toBeLessThanOrEqual(1000);
    // The root is generated a few seconds before the server certificate.
    expect(
      server.validToDate.getTime() - root.validToDate.getTime(),
    ).toBeLessThan(60_000);
    for (const certificate of [root, server]) {
      expect(certificate.publicKey.asymmetricKeyType).toBe("rsa");
      expect(certificate.publicKey.asymmetricKeyDetails?.modulusLength).toBe(
        2048,
      );
    }
    expect(server.ca).toBe(false);
    const text = describeCertificate(certDir, "server.crt");
    expect(text).toContain("CA:FALSE");
    expect(text).toContain(
      "Digital Signature, Non Repudiation, Key Encipherment, Data Encipherment",
    );
  });

  it("generates without a temporary directory, keeping its working copies in the certificate folder", () => {
    vi.stubEnv("TMPDIR", path.join(certDir, "missing"));

    generateCertificates(certDir, "localhost");

    expect(fs.readdirSync(certDir).sort()).toStrictEqual(
      [...templates, ...certificateFiles, "rootCA.srl"].sort(),
    );
  });

  // A read-only root filesystem with no writable volume mounted on cert-info.
  it("throws naming the certificate folder when it can't be written", ({
    skip,
  }) => {
    // Root ignores file permissions, so chmod can't make anything read-only.
    skip(process.getuid?.() === 0);
    fs.chmodSync(certDir, 0o555);

    expect(() => generateCertificates(certDir, "localhost")).toThrow(
      new CertificateError(
        `The certificate folder ${certDir} must be writable to generate a self-signed certificate for HOST localhost. Make it writable, or leave HOST unset to use the certificate files already in it.`,
      ),
    );
  });

  // Only cert.conf sets the server certificate's names.
  it("generates from a csr.conf with no DNS.1 line as it is", () => {
    removeHostLine(certDir, "csr.conf");

    generateCertificates(certDir, "localhost");

    expect(describeCertificate(certDir, "server.crt")).toContain(
      "DNS:localhost:*",
    );
  });

  it("throws before writing anything when cert.conf has no DNS.1 line to hold the host", () => {
    removeHostLine(certDir, "cert.conf");

    expect(() => generateCertificates(certDir, "localhost")).toThrow(
      certConfWithoutHostLine(certDir, "localhost"),
    );
    expect(fs.readdirSync(certDir).sort()).toStrictEqual([...templates].sort());
  });

  it.for(["csr.conf", "cert.conf"])(
    "throws naming the template and the folder when %s is missing",
    template => {
      fs.rmSync(path.join(certDir, template));

      expect(() => generateCertificates(certDir, "localhost")).toThrow(
        new CertificateError(
          `The openssl template ${template} is missing from ${certDir}, so the self-signed certificate can't be generated. Copy csr.conf and cert.conf from the image into ${certDir}, or mount your own certificate files in ${certDir} and leave HOST unset.`,
        ),
      );
    },
  );

  it("throws and writes no certificate files when openssl rejects the configuration", () => {
    for (const template of templates) {
      fs.writeFileSync(path.join(certDir, template), "DNS.1 = \nINVALID\n");
    }

    const error = catchError(() => generateCertificates(certDir, "localhost"));

    expect(error).toBeInstanceOf(CertificateError);
    expect(error.message).toMatch(
      /^Generating the self-signed certificate failed: Command failed: openssl /,
    );
    expect(fs.readdirSync(certDir).sort()).toStrictEqual([...templates].sort());
  });

  // Signing the server certificate is the last openssl step.
  it("leaves the existing certificate files as they were when signing the server certificate fails", () => {
    generateCertificates(certDir, "localhost");
    fs.writeFileSync(path.join(certDir, "cert.conf"), "DNS.1 = \nINVALID\n");
    const before = snapshotFolder(certDir);

    expect(() => generateCertificates(certDir, "localhost")).toThrow(
      CertificateError,
    );

    expect(snapshotFolder(certDir)).toStrictEqual(before);
  });

  // Docker can mount a single file, and a mounted file can't be renamed over.
  it(
    "writes over certificate files mounted one by one",
    { timeout: 20_000 },
    () => {
      generateCertificates(certDir, "localhost");
      const fingerprint = readCertificate(certDir, "rootCA.crt").fingerprint256;
      const rename = fs.renameSync;
      vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
        if (path.dirname(to.toString()) === certDir) {
          throw Object.assign(new Error("resource busy"), { code: "EBUSY" });
        }
        rename(from, to);
      });

      generateCertificates(certDir, "localhost");

      const root = readCertificate(certDir, "rootCA.crt");
      expect(root.fingerprint256).not.toBe(fingerprint);
      expect(
        readCertificate(certDir, "server.crt").verify(root.publicKey),
      ).toBe(true);
    },
  );

  it("throws naming a certificate file that can't be written, and moves no file", () => {
    generateCertificates(certDir, "localhost");
    const before = snapshotFolder(certDir);
    const serverCertificate = path.join(certDir, "server.crt");
    const access = fs.accessSync;
    vi.spyOn(fs, "accessSync").mockImplementation((file, mode) => {
      if (file === serverCertificate) {
        throw Object.assign(new Error("read-only file system"), {
          code: "EROFS",
        });
      }
      access(file, mode);
    });

    expect(() => generateCertificates(certDir, "localhost")).toThrow(
      new CertificateError(
        `${serverCertificate} can't be written, so the self-signed certificate for HOST localhost can't replace it. Mount it writable, or mount the whole cert-info folder.`,
      ),
    );
    expect(snapshotFolder(certDir)).toStrictEqual(before);
  });

  // Docker creates a directory where a bind-mounted host file is missing.
  it("throws naming a certificate path that is a directory, and moves no file", () => {
    generateCertificates(certDir, "localhost");
    const serverCertificate = path.join(certDir, "server.crt");
    fs.rmSync(serverCertificate);
    fs.mkdirSync(serverCertificate);
    const files = fs
      .readdirSync(certDir)
      .filter(file => fs.statSync(path.join(certDir, file)).isFile());
    const before = files.map(file => fs.readFileSync(path.join(certDir, file)));

    expect(() => generateCertificates(certDir, "localhost")).toThrow(
      new CertificateError(
        `${serverCertificate} isn't a file, so the self-signed certificate for HOST localhost can't replace it. Remove it, or mount a certificate file there.`,
      ),
    );
    expect(
      files.map(file => fs.readFileSync(path.join(certDir, file))),
    ).toStrictEqual(before);
    expect(fs.statSync(serverCertificate).isDirectory()).toBe(true);
    expect(
      fs.readdirSync(certDir).filter(file => file.startsWith(".generating-")),
    ).toStrictEqual([]);
  });

  it("throws naming a certificate file mounted on its own that can't be written", () => {
    const serverCertificate = path.join(certDir, "server.crt");
    const rename = fs.renameSync;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (to === serverCertificate) {
        throw Object.assign(new Error("resource busy"), { code: "EBUSY" });
      }
      rename(from, to);
    });
    const copy = fs.copyFileSync;
    vi.spyOn(fs, "copyFileSync").mockImplementation((from, to) => {
      if (to === serverCertificate) {
        throw Object.assign(new Error("read-only file system"), {
          code: "EROFS",
        });
      }
      copy(from, to);
    });

    expect(() => generateCertificates(certDir, "localhost")).toThrow(
      new CertificateError(
        `${serverCertificate} can't be written, so the self-signed certificate for HOST localhost can't replace it. Mount it writable, or mount the whole cert-info folder.`,
      ),
    );
  });
});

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

  it("stops when the user's own certificate is missing a file, naming it", () => {
    seedCertificateFiles(certDir, [
      "rootCA.key",
      "rootCA.crt",
      "server.key",
      "server.crt",
    ]);
    certificate = {
      provenance: "own",
      dnsNames: ["graph.example.com"],
      expiresAt: farFuture,
      expiringFile: "server.crt",
    };

    expect(() => prepare("localhost")).toThrow(
      ownCertificateMissingFiles(certDir, "localhost", ["server.csr"]),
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
        `${certDir} holds rootCA.key server.key but neither server.crt nor rootCA.crt, so startup can't tell whether Graph Explorer generated them. Add your server.crt and rootCA.crt, or remove these files so a new self-signed certificate is generated for HOST localhost.`,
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

  // Docker creates a directory for a bind mount whose host path doesn't exist.
  it("generates again when server.crt is a directory beside Graph Explorer's root", () => {
    seedCertificateFiles(certDir, certificateFiles.slice(0, -1));
    fs.mkdirSync(path.join(certDir, "server.crt"));
    certificate = {
      provenance: "graph-explorer",
      dnsNames: [],
      expiresAt: farFuture,
      expiringFile: "rootCA.crt",
    };

    prepare("localhost");

    expect(generate).toHaveBeenCalledExactlyOnceWith(certDir, "localhost");
    expect(logger.info).toHaveBeenCalledWith(
      `Some certificate files are missing from ${certDir} (server.crt), so a new certificate is generated.`,
    );
  });

  it("stops naming server.crt when it is a directory beside the user's own root", () => {
    seedCertificateFiles(certDir, certificateFiles.slice(0, -1));
    fs.mkdirSync(path.join(certDir, "server.crt"));
    certificate = {
      provenance: "own",
      dnsNames: [],
      expiresAt: farFuture,
      expiringFile: "rootCA.crt",
    };

    expect(() => prepare("localhost")).toThrow(
      ownCertificateMissingFiles(certDir, "localhost", ["server.crt"]),
    );
    expect(generate).not.toHaveBeenCalled();
  });

  it("reuses the files in cert-info without a host, whatever they name", () => {
    seedCertificateFiles(certDir);

    prepare(undefined);

    expect(generate).not.toHaveBeenCalled();
    expect(readCertificate).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      "Found existing self-signed SSL certificate. Re-using existing cert.",
    );
  });

  it("names each missing file without a host", () => {
    seedCertificateFiles(certDir, ["rootCA.key"]);

    expect(() => prepare(undefined)).toThrow(
      missingFiles(certDir, [
        "rootCA.crt",
        "server.key",
        "server.csr",
        "server.crt",
      ]),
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
        `Missing certificate files in ${certDir}: rootCA.key rootCA.crt server.key server.csr server.crt\nPlease specify --env HOST=<hostname> during docker run command to create SSL cert.`,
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

  function prepare(host: string) {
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

  it("stops when the user's own certificate is missing a file, leaving cert-info as it is", () => {
    writeOwnCertificates(certDir);
    fs.rmSync(path.join(certDir, "server.csr"));
    const before = snapshotFolder(certDir);

    expect(() => prepare("localhost")).toThrow(
      ownCertificateMissingFiles(certDir, "localhost", ["server.csr"]),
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

  it("stops naming server.crt when it can't be read, leaving cert-info as it is", () => {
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

/*
 * 3.3's setup-ssl.sh rewrote the DNS.1 line of csr.conf and cert.conf in
 * place, so a cert-info volume kept from 3.3 holds templates naming the old
 * host and a certificate naming `HOST:*`. Do not delete or weaken these
 * without confirming that no deployment keeps a cert-info volume from 3.3 or
 * earlier.
 */
describe("backward compatibility: cert-info templates written by 3.3", () => {
  let certDir: string;

  beforeEach(() => {
    certDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-certificates-3.3-"));
    for (const template of templates) {
      fs.writeFileSync(
        path.join(certDir, template),
        fs
          .readFileSync(path.join(templateDir, template), "utf-8")
          .replace(/^DNS\.1 = .*$/m, "DNS.1 = old.example.com:*"),
      );
    }
  });

  afterEach(() => {
    fs.rmSync(certDir, { recursive: true, force: true });
  });

  it("reuses the certificate 3.3 generated for the same host", () => {
    const inCertDir = (name: string) => path.join(certDir, name);
    for (const args of [
      [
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
        inCertDir("rootCA.key"),
        "-out",
        inCertDir("rootCA.crt"),
      ],
      ["genrsa", "-out", inCertDir("server.key"), "2048"],
      [
        "req",
        "-new",
        "-key",
        inCertDir("server.key"),
        "-out",
        inCertDir("server.csr"),
        "-config",
        inCertDir("csr.conf"),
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
        "-CAcreateserial",
        "-out",
        inCertDir("server.crt"),
        "-days",
        "365",
        "-sha256",
        "-extfile",
        inCertDir("cert.conf"),
      ],
    ]) {
      execFileSync("openssl", args, { stdio: "ignore" });
    }
    const fingerprint = readCertificate(certDir, "rootCA.crt").fingerprint256;
    const generate = vi.fn(generateCertificates);
    function prepare(host: string) {
      prepareCertificates({
        certDir,
        host,
        generate,
        readCertificate: readCertificateSummary,
        logger: { info: () => undefined, warn: () => undefined },
      });
    }

    prepare("old.example.com");
    expect(generate).not.toHaveBeenCalled();
    expect(readCertificate(certDir, "rootCA.crt").fingerprint256).toBe(
      fingerprint,
    );

    prepare("new-host.example.com");
    expect(generate).toHaveBeenCalledExactlyOnceWith(
      certDir,
      "new-host.example.com",
    );
    expect(readCertificate(certDir, "rootCA.crt").fingerprint256).not.toBe(
      fingerprint,
    );
  });

  it("names the new host and not the old one", () => {
    generateCertificates(certDir, "new-host.example.com");

    const text = describeCertificate(certDir, "server.crt");
    expect(text).toContain("DNS:new-host.example.com:*");
    expect(text).not.toContain("old.example.com");
  });
});
