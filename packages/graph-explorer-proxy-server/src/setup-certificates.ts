/** The certificate step docker-entrypoint.sh runs: makes sure `CERT_DIR` holds a certificate, reusing or generating one for `HOST`. */
import {
  CertificateError,
  generateCertificates,
  prepareCertificates,
  readCertificateSummary,
} from "./certificates.ts";

function log(message: string) {
  process.stdout.write(`${message}\n`);
}

function logError(message: string) {
  process.stderr.write(`${message}\n`);
}

const certDir = process.env.CERT_DIR;
const host = process.env.HOST;

if (!certDir) {
  logError("CERT_DIR is required");
  process.exit(1);
}
if (!host) {
  log("No HOST environment variable specified.");
}

try {
  prepareCertificates({
    certDir,
    host,
    generate: generateCertificates,
    readCertificate: readCertificateSummary,
    logger: { info: log, warn: logError },
  });
} catch (error) {
  if (!(error instanceof CertificateError)) {
    throw error;
  }
  logError(error.message);
  process.exit(1);
}
