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
  generateCertificates,
  prepareCertificates,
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

  it("returns no warnings when both templates hold a DNS.1 line", () => {
    expect(generateCertificates(certDir, "localhost")).toStrictEqual([]);
  });

  it("generates from a template with no DNS.1 line as it is, and warns that HOST wasn't added to it", () => {
    for (const template of templates) {
      const templatePath = path.join(certDir, template);
      fs.writeFileSync(
        templatePath,
        fs
          .readFileSync(templatePath, "utf-8")
          .replace(/^DNS\.1 = .*$/m, "DNS.2 = custom.example.com"),
      );
    }

    const warnings = generateCertificates(certDir, "localhost");

    expect(warnings).toStrictEqual(
      templates.map(
        template =>
          `${path.join(certDir, template)} has no "DNS.1 = " line, so HOST localhost was not added to it.`,
      ),
    );
    const text = describeCertificate(certDir, "server.crt");
    expect(text).toContain("DNS:custom.example.com");
    expect(text).not.toContain("localhost");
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

describe("prepareCertificates", () => {
  let certDir: string;
  const generate = vi.fn<(certDir: string, host: string) => string[]>();
  const logger = { info: vi.fn(), warn: vi.fn() };

  beforeEach(() => {
    certDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-prepare-test-"));
    vi.resetAllMocks();
    generate.mockReturnValue([]);
  });

  afterEach(() => {
    fs.rmSync(certDir, { recursive: true, force: true });
  });

  function prepare(host: string | undefined) {
    return prepareCertificates({ certDir, host, generate, logger });
  }

  it("generates for the host", () => {
    prepare("localhost");

    expect(generate).toHaveBeenCalledExactlyOnceWith(certDir, "localhost");
  });

  it("generates for the host even when the files exist", () => {
    seedCertificateFiles(certDir);

    prepare("localhost");

    expect(generate).toHaveBeenCalledExactlyOnceWith(certDir, "localhost");
  });

  it("reuses the files in cert-info without a host", () => {
    seedCertificateFiles(certDir);

    prepare(undefined);

    expect(generate).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      "Found existing self-signed SSL certificate. Re-using existing cert.",
    );
  });

  it("names each missing file without a host", () => {
    seedCertificateFiles(certDir, ["rootCA.key"]);

    expect(() => prepare(undefined)).toThrow(
      `Missing certificate files in ${certDir}: rootCA.crt server.key server.csr server.crt\nPlease specify --env HOST=<hostname> during docker run command to create SSL cert.`,
    );
  });

  // Docker creates a directory for a bind mount whose host path doesn't exist.
  it("names a certificate file that is a directory as missing without a host", () => {
    seedCertificateFiles(certDir, certificateFiles.slice(0, -1));
    fs.mkdirSync(path.join(certDir, "server.crt"));

    expect(() => prepare(undefined)).toThrow(
      new CertificateError(
        `Missing certificate files in ${certDir}: server.crt\nPlease specify --env HOST=<hostname> during docker run command to create SSL cert.`,
      ),
    );
  });

  it("logs each warning the generation returns", () => {
    generate.mockReturnValue(["first warning", "second warning"]);

    prepare("localhost");

    expect(logger.warn.mock.calls).toStrictEqual([
      ["first warning"],
      ["second warning"],
    ]);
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
      expect(() => prepare(host)).toThrow(
        new CertificateError(
          `HOST ${JSON.stringify(host)} can't name the self-signed certificate. HOST may hold only letters, digits, ".", "-", "_", ":", and "*".`,
        ),
      );
      expect(generate).not.toHaveBeenCalled();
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

  it("names the new host and not the old one, without a warning", () => {
    const warnings = generateCertificates(certDir, "new-host.example.com");

    expect(warnings).toStrictEqual([]);
    const text = describeCertificate(certDir, "server.crt");
    expect(text).toContain("DNS:new-host.example.com:*");
    expect(text).not.toContain("old.example.com");
  });
});
