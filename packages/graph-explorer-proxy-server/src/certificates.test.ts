import type { AddressInfo } from "net";

import { execFileSync } from "child_process";
import { X509Certificate } from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import tls from "tls";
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
  templateDir,
  templates,
} from "./testing/certificate-files.ts";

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

/** The trimmed lines under the `heading` extension in `openssl x509 -text` output. */
function extensionLines(text: string, heading: string) {
  const lines = text.split("\n").map(line => line.trim());
  const start = lines.indexOf(heading);
  if (start === -1) {
    return [];
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(
    line =>
      line === "" ||
      line.startsWith("X509v3 ") ||
      line.startsWith("Signature Algorithm"),
  );
  return end === -1 ? rest : rest.slice(0, end);
}

/** Signs `other.crt` in `certDir` for `altName`, such as `DNS:example.com`, with the root CA there and `server.key`. */
function signOtherCertificate(certDir: string, altName: string) {
  const inCertDir = (name: string) => path.join(certDir, name);
  fs.writeFileSync(inCertDir("other.ext"), `subjectAltName = ${altName}\n`);
  for (const args of [
    [
      "req",
      "-new",
      "-key",
      inCertDir("server.key"),
      "-subj",
      "/O=Other",
      "-out",
      inCertDir("other.csr"),
    ],
    [
      "x509",
      "-req",
      "-in",
      inCertDir("other.csr"),
      "-CA",
      inCertDir("rootCA.crt"),
      "-CAkey",
      inCertDir("rootCA.key"),
      "-set_serial",
      "2",
      "-days",
      "1",
      "-sha256",
      "-extfile",
      inCertDir("other.ext"),
      "-out",
      inCertDir("other.crt"),
    ],
  ]) {
    execFileSync("openssl", args, { stdio: "ignore" });
  }
}

/**
 * Why a TLS client that trusts only `rootCA.crt` in `certDir` rejects
 * `certificateFile` served with `server.key`, or `undefined` when it
 * accepts it. Node's bundled OpenSSL checks the chain alike on every
 * machine, where LibreSSL's `openssl verify` rejects the `HOST:*` name
 * once the root limits names.
 */
async function chainError(certDir: string, certificateFile: string) {
  const server = tls.createServer({
    key: fs.readFileSync(path.join(certDir, "server.key")),
    cert: fs.readFileSync(path.join(certDir, certificateFile)),
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    return await new Promise<string | undefined>(resolve => {
      const socket = tls.connect(
        {
          host: "127.0.0.1",
          port,
          ca: fs.readFileSync(path.join(certDir, "rootCA.crt")),
          checkServerIdentity: () => undefined,
        },
        () => {
          resolve(undefined);
          socket.destroy();
        },
      );
      // `authorizationError` carries only the code UNSPECIFIED for a name
      // constraint; the rejection's message names the violation.
      socket.on("error", (error: Error) => resolve(error.message));
    });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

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

  describe.skipIf(process.platform === "win32")("file modes", () => {
    const ownerOnlyFiles = ["rootCA.key", "server.key"];
    let shimDir: string;

    function modeOf(file: string) {
      return fs.statSync(path.join(certDir, file)).mode & 0o777;
    }

    /** Puts an `openssl` ahead of the real one that leaves each `.key` it wrote at 0644. */
    function useOpensslWithMode644() {
      const realOpenssl = execFileSync("sh", ["-c", "command -v openssl"], {
        encoding: "utf-8",
      }).trim();
      shimDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-openssl-shim-"));
      const shim = path.join(shimDir, "openssl");
      fs.writeFileSync(
        shim,
        [
          "#!/bin/sh",
          `"${realOpenssl}" "$@" || exit $?`,
          'for arg; do case "$arg" in *.key) [ -e "$arg" ] && chmod 644 "$arg";; esac; done',
          "",
        ].join("\n"),
        { mode: 0o755 },
      );
      vi.stubEnv("PATH", `${shimDir}${path.delimiter}${process.env.PATH}`);
    }

    beforeEach(() => {
      useOpensslWithMode644();
    });

    afterEach(() => {
      fs.rmSync(shimDir, { recursive: true, force: true });
    });

    it("installs rootCA.key and server.key with mode 0600", () => {
      generateCertificates(certDir, "localhost");

      expect(ownerOnlyFiles.map(modeOf)).toStrictEqual([0o600, 0o600]);
    });

    it("keeps mode 0600 when it writes over mounted files", () => {
      generateCertificates(certDir, "localhost");
      for (const file of ownerOnlyFiles) {
        fs.chmodSync(path.join(certDir, file), 0o644);
      }
      const rename = fs.renameSync;
      vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
        if (path.dirname(to.toString()) === certDir) {
          throw Object.assign(new Error("resource busy"), { code: "EBUSY" });
        }
        rename(from, to);
      });

      generateCertificates(certDir, "localhost");

      expect(ownerOnlyFiles.map(modeOf)).toStrictEqual([0o600, 0o600]);
    });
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

  it.for(["localhost", "10.0.0.5", "::1"])(
    "makes a root CA that vouches only for the name of HOST %s, and only for TLS servers, and a server certificate it accepts",
    async host => {
      generateCertificates(certDir, host);

      const text = describeCertificate(certDir, "rootCA.crt");
      expect(readCertificate(certDir, "rootCA.crt").ca).toBe(true);
      expect(
        extensionLines(text, "X509v3 Basic Constraints: critical"),
      ).toStrictEqual(["CA:TRUE, pathlen:0"]);
      expect(extensionLines(text, "X509v3 Key Usage: critical")).toStrictEqual([
        "Certificate Sign, CRL Sign",
      ]);
      expect(extensionLines(text, "X509v3 Extended Key Usage:")).toStrictEqual([
        "TLS Web Server Authentication",
      ]);
      expect(
        extensionLines(text, "X509v3 Subject Key Identifier:"),
      ).toStrictEqual([
        expect.stringMatching(/^([0-9A-F]{2}:){19}[0-9A-F]{2}$/),
      ]);
      expect(
        extensionLines(text, "X509v3 Name Constraints: critical"),
      ).toStrictEqual([
        "Permitted:",
        `DNS:${host}:*`,
        "email:.invalid",
        "URI:.invalid",
        "Excluded:",
        "IP:0.0.0.0/0.0.0.0",
        "IP:0:0:0:0:0:0:0:0/0:0:0:0:0:0:0:0",
      ]);
      expect(await chainError(certDir, "server.crt")).toBeUndefined();
    },
  );

  it("makes a root CA that a certificate for another name can't chain to", async () => {
    generateCertificates(certDir, "localhost");
    signOtherCertificate(certDir, "DNS:example.com");

    expect(await chainError(certDir, "other.crt")).toBe(
      "permitted subtree violation",
    );
  });

  it.for(["IP:10.0.0.5", "IP:::1"])(
    "makes a root CA that a certificate for %s can't chain to",
    async altName => {
      generateCertificates(certDir, "localhost");
      signOtherCertificate(certDir, altName);

      expect(await chainError(certDir, "other.crt")).toBe(
        "excluded subtree violation",
      );
    },
  );

  it.for(["email:someone@example.com", "URI:https://example.com"])(
    "makes a root CA that a certificate for %s can't chain to",
    async altName => {
      generateCertificates(certDir, "localhost");
      signOtherCertificate(certDir, altName);

      expect(await chainError(certDir, "other.crt")).toBe(
        "permitted subtree violation",
      );
    },
  );

  describe("with a cert.conf that adds names", () => {
    beforeEach(() => {
      fs.appendFileSync(
        path.join(certDir, "cert.conf"),
        "\nDNS.2 = graph.example.com\nIP.1 = 10.0.0.5\nIP.2 = ::1\n",
      );
    });

    it("makes a root CA that vouches for the server certificate's names, and a server certificate it accepts", async () => {
      generateCertificates(certDir, "localhost");

      expect(
        extensionLines(
          describeCertificate(certDir, "rootCA.crt"),
          "X509v3 Name Constraints: critical",
        ),
      ).toStrictEqual([
        "Permitted:",
        "DNS:localhost:*",
        "DNS:graph.example.com",
        "IP:10.0.0.5/255.255.255.255",
        "IP:0:0:0:0:0:0:0:1/FFFF:FFFF:FFFF:FFFF:FFFF:FFFF:FFFF:FFFF",
        "email:.invalid",
        "URI:.invalid",
      ]);
      expect(await chainError(certDir, "server.crt")).toBeUndefined();
    });

    it.for(["DNS:example.com", "IP:10.0.0.6", "IP:::2"])(
      "makes a root CA that a certificate for %s can't chain to",
      async altName => {
        generateCertificates(certDir, "localhost");
        signOtherCertificate(certDir, altName);

        expect(await chainError(certDir, "other.crt")).toBe(
          "permitted subtree violation",
        );
      },
    );
  });

  describe("with a cert.conf that gives the server certificate only an IPv4 address", () => {
    beforeEach(() => {
      fs.writeFileSync(
        path.join(certDir, "cert.conf"),
        "basicConstraints = CA:FALSE\nsubjectAltName = IP:10.0.0.5\n\n[alt_names]\nDNS.1 = \n",
      );
    });

    it("makes a root CA that vouches for no DNS name, and a server certificate it accepts", async () => {
      generateCertificates(certDir, "localhost");

      expect(
        extensionLines(
          describeCertificate(certDir, "rootCA.crt"),
          "X509v3 Name Constraints: critical",
        ),
      ).toStrictEqual([
        "Permitted:",
        "IP:10.0.0.5/255.255.255.255",
        "DNS:.invalid",
        "email:.invalid",
        "URI:.invalid",
      ]);
      expect(await chainError(certDir, "server.crt")).toBeUndefined();
    });

    it.for(["DNS:example.com", "IP:::1"])(
      "makes a root CA that a certificate for %s can't chain to",
      async altName => {
        generateCertificates(certDir, "localhost");
        signOtherCertificate(certDir, altName);

        expect(await chainError(certDir, "other.crt")).toBe(
          "permitted subtree violation",
        );
      },
    );
  });

  it.for([
    ["email.1 = someone@example.com", "email:someone@example.com"],
    ["DNS.2 = graph/example.com", "DNS:graph/example.com"],
  ])(
    "throws naming cert.conf, writing no certificate files, when it names %s",
    ([line, name]) => {
      fs.appendFileSync(path.join(certDir, "cert.conf"), `\n${line}\n`);

      expect(() => generateCertificates(certDir, "localhost")).toThrow(
        new CertificateError(
          `${path.join(certDir, "cert.conf")} gives the server certificate the name ${name}, which the self-signed certificate can't hold. Name only DNS names of letters, digits, ".", "-", "_", ":", and "*", and IP addresses, in it.`,
        ),
      );
      expect(fs.readdirSync(certDir).sort()).toStrictEqual([
        "cert.conf",
        "csr.conf",
      ]);
    },
  );

  it("throws naming csr.conf, writing no certificate files, when it gives the server certificate an email address", () => {
    const csrConfig = path.join(certDir, "csr.conf");
    fs.writeFileSync(
      csrConfig,
      fs
        .readFileSync(csrConfig, "utf-8")
        .replace(
          "CN = Graph Explorer",
          "CN = Graph Explorer\nemailAddress = someone@example.com",
        ),
    );

    expect(() => generateCertificates(certDir, "localhost")).toThrow(
      new CertificateError(
        `${csrConfig} gives the server certificate the email address someone@example.com, which the self-signed certificate can't hold. Remove emailAddress from it.`,
      ),
    );
    expect(fs.readdirSync(certDir).sort()).toStrictEqual([
      "cert.conf",
      "csr.conf",
    ]);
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

  it("throws naming openssl and the folder, writing no certificate files, when openssl isn't on PATH", () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-empty-path-"));
    vi.stubEnv("PATH", emptyDir);

    try {
      expect(() => generateCertificates(certDir, "localhost")).toThrow(
        new CertificateError(
          `openssl isn't installed or isn't on PATH, so the self-signed certificate can't be generated. Install openssl, or put server.key server.crt in ${certDir} and leave HOST unset.`,
        ),
      );
      expect(fs.readdirSync(certDir).sort()).toStrictEqual(
        [...templates].sort(),
      );
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }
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

  it("leaves files startup won't reuse when it stops after moving rootCA.crt", () => {
    generateCertificates(certDir, "localhost");
    const rootKey = path.join(certDir, "rootCA.key");
    const rename = fs.renameSync;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (to === rootKey) {
        throw Object.assign(new Error("no space left on device"), {
          code: "ENOSPC",
        });
      }
      rename(from, to);
    });
    expect(() => generateCertificates(certDir, "localhost")).toThrow(
      "no space left on device",
    );
    vi.restoreAllMocks();
    const generate = vi.fn(generateCertificates);

    expect(() =>
      prepareCertificates({
        certDir,
        host: "localhost",
        generate,
        readCertificate: readCertificateSummary,
        logger: { info: () => undefined, warn: () => undefined },
      }),
    ).toThrow(
      new CertificateError(
        `${path.join(certDir, "rootCA.crt")} and ${path.join(certDir, "server.crt")} both name Graph Explorer's root CA, but the root CA in rootCA.crt didn't sign server.crt, so startup can't tell whether Graph Explorer generated them. Remove ${certificateFiles.join(" ")} from ${certDir} so a new self-signed certificate is generated for HOST localhost.`,
      ),
    );
    expect(generate).not.toHaveBeenCalled();
  });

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
