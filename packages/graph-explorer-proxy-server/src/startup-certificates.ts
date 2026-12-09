import type { EnvironmentValues } from "./env.ts";

import {
  generateCertificates,
  prepareCertificates,
  readCertificateSummary,
} from "./certificates.ts";

/**
 * Makes sure `certDir` holds the certificate the server serves when HTTPS is on, reusing or generating one for `host`, and logs that it skipped the step when HTTPS is off. Throws a `CertificateError` when it can't.
 */
export function setUpCertificates({
  env,
  host,
  certDir,
  logger,
}: {
  env: Pick<
    EnvironmentValues,
    "NEPTUNE_NOTEBOOK" | "PROXY_SERVER_HTTPS_CONNECTION"
  >;
  host: string | undefined;
  certDir: string;
  logger: { info(message: string): void; warn(message: string): void };
}): void {
  if (!env.PROXY_SERVER_HTTPS_CONNECTION) {
    logger.info(
      env.NEPTUNE_NOTEBOOK
        ? "Neptune Notebook preset enabled. Skipping self-signed certificate generation."
        : "SSL disabled. Skipping self-signed certificate generation.",
    );
    return;
  }

  if (!host) {
    logger.info("No HOST environment variable specified.");
  }

  prepareCertificates({
    certDir,
    host,
    generate: generateCertificates,
    readCertificate: readCertificateSummary,
    logger,
  });
}
