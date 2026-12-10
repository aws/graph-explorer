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
  readCertificateSummary,
} from "./certificates.ts";
import {
  ownCertificateWarning,
  seedTemplates,
  unreadableFiles,
  writeOwnServerFiles,
} from "./testing/certificate-files.ts";

describe.skipIf(process.platform === "win32")(
  "prepareCertificates with certificate files it can't check",
  () => {
    let certDir: string;
    const logger = { info: vi.fn(), warn: vi.fn() };
    const generate = vi.fn(generateCertificates);

    beforeEach(() => {
      certDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-unchecked-test-"));
      seedTemplates(certDir);
      vi.clearAllMocks();
    });

    afterEach(() => {
      fs.chmodSync(certDir, 0o755);
      fs.rmSync(certDir, { recursive: true, force: true });
    });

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

    /** The error for a file generation for other.example.com can't check before replacing it. */
    function uncheckedReplacement(filePath: string, cause: string) {
      return new CertificateError(
        `${filePath} can't be checked (${cause}), so the self-signed certificate for HOST other.example.com can't replace it. Fix its permissions, or remove it.`,
      );
    }

    let lockedDir: string;

    beforeEach(() => {
      lockedDir = fs.mkdtempSync(path.join(os.tmpdir(), "ge-locked-test-"));
    });

    afterEach(() => {
      fs.chmodSync(lockedDir, 0o755);
      fs.rmSync(lockedDir, { recursive: true, force: true });
    });

    /** Replaces `file` in cert-info with a symlink into a folder the test can't enter, so stat fails with EACCES. */
    function makeUncheckable(file: string) {
      fs.writeFileSync(path.join(lockedDir, file), "placeholder");
      fs.rmSync(path.join(certDir, file), { force: true });
      fs.symlinkSync(path.join(lockedDir, file), path.join(certDir, file));
      fs.chmodSync(lockedDir, 0o000);
    }

    it("serves the user's own server.key and server.crt with a host when server.csr can't be checked, warning that HOST isn't used for it", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      writeOwnServerFiles(certDir);
      makeUncheckable("server.csr");

      expect(prepareGenerates("localhost")).toBe(false);

      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
        ownCertificateWarning(certDir, "localhost"),
      );
    });

    it("serves the user's own server.key and server.crt without a host when server.csr can't be checked", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      writeOwnServerFiles(certDir);
      makeUncheckable("server.csr");

      prepare(undefined);

      expect(logger.info).toHaveBeenCalledExactlyOnceWith(
        `Found existing SSL certificate in ${certDir}. Re-using it.`,
      );
    });

    it("stops naming server.key when it can't be checked, before serving the user's own certificate", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      writeOwnServerFiles(certDir);
      makeUncheckable("server.key");

      expect(() => prepare("localhost")).toThrow(
        unreadableFiles([path.join(certDir, "server.key")]),
      );
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it("stops naming server.key when it can't be checked without a host", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      writeOwnServerFiles(certDir);
      makeUncheckable("server.key");

      expect(() => prepare(undefined)).toThrow(
        unreadableFiles([path.join(certDir, "server.key")]),
      );
    });

    it("stops naming server.csr when it can't be checked, before reusing the certificate", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      prepare("localhost");
      makeUncheckable("server.csr");

      expect(() => prepare("localhost")).toThrow(
        unreadableFiles([path.join(certDir, "server.csr")]),
      );
    });

    it("stops naming server.csr when it can't be checked, before generating for another host", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      prepare("localhost");
      makeUncheckable("server.csr");

      const csr = path.join(certDir, "server.csr");
      expect(() => prepare("other.example.com")).toThrow(
        uncheckedReplacement(csr, `EACCES: permission denied, stat '${csr}'`),
      );
    });

    it("stops naming server.crt when it can't be checked, before serving the user's own certificate", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      writeOwnServerFiles(certDir);
      makeUncheckable("server.crt");

      expect(() => prepare("localhost")).toThrow(
        unreadableFiles([path.join(certDir, "server.crt")]),
      );
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it("stops naming rootCA.crt when it can't be checked, before reusing the certificate", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      prepare("localhost");
      makeUncheckable("rootCA.crt");

      expect(() => prepare("localhost")).toThrow(
        unreadableFiles([path.join(certDir, "rootCA.crt")]),
      );
    });

    /** Replaces `file` in cert-info with a symlink to itself, so stat fails with ELOOP. */
    function makeLoop(file: string) {
      fs.rmSync(path.join(certDir, file), { force: true });
      fs.symlinkSync(file, path.join(certDir, file));
    }

    it("serves the user's own server.key and server.crt when server.csr is a symlink loop", () => {
      writeOwnServerFiles(certDir);
      makeLoop("server.csr");

      expect(prepareGenerates("localhost")).toBe(false);

      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
        ownCertificateWarning(certDir, "localhost"),
      );
    });

    it("stops naming server.key when it is a symlink loop", () => {
      writeOwnServerFiles(certDir);
      makeLoop("server.key");

      expect(() => prepare(undefined)).toThrow(
        unreadableFiles([path.join(certDir, "server.key")]),
      );
    });

    it("stops naming server.crt when it is a symlink loop, before judging whose certificate it is", () => {
      writeOwnServerFiles(certDir);
      makeLoop("server.crt");

      expect(() => prepare("localhost")).toThrow(
        unreadableFiles([path.join(certDir, "server.crt")]),
      );
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it("stops naming server.csr when it is a symlink loop, before generating for another host", () => {
      prepare("localhost");
      makeLoop("server.csr");

      const csr = path.join(certDir, "server.csr");
      expect(() => prepare("other.example.com")).toThrow(
        uncheckedReplacement(
          csr,
          `ELOOP: too many symbolic links encountered, stat '${csr}'`,
        ),
      );
    });

    /** The error for a cert-info folder the server can't look inside. */
    function unsearchableFolder() {
      return new CertificateError(
        `The certificate folder ${certDir} can't be read. Fix its permissions so the server can open it.`,
      );
    }

    it("stops naming the folder when cert-info can't be opened, with a host", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      writeOwnServerFiles(certDir);
      fs.chmodSync(certDir, 0o000);

      expect(() => prepare("localhost")).toThrow(unsearchableFolder());
    });

    it("stops naming the folder when cert-info can't be opened, without a host", ({
      skip,
    }) => {
      // Root ignores file permissions, so chmod can't make anything unreadable.
      skip(process.getuid?.() === 0);
      writeOwnServerFiles(certDir);
      fs.chmodSync(certDir, 0o000);

      expect(() => prepare(undefined)).toThrow(unsearchableFolder());
    });
  },
);
