import type { EnvironmentValues } from "./env.ts";

import {
  generateCertificates,
  prepareCertificates,
  readCertificateSummary,
} from "./certificates.ts";

/**
 * Makes sure `certDir` holds the certificate the server serves when HTTPS is on, reusing or generating one for `HOST`, and logs that it skipped the step when HTTPS is off. Throws a `CertificateError` when it can't.
 */
export function setUpCertificates({
  env,
  certDir,
  logger,
}: {
  env: Pick<
    EnvironmentValues,
    "HOST" | "NEPTUNE_NOTEBOOK" | "PROXY_SERVER_HTTPS_CONNECTION"
  >;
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

  const host = env.HOST;
  if (!host) {
    logger.info("HOST isn't set, so no self-signed certificate is generated.");
  }

  prepareCertificates({
    certDir,
    host,
    generate: generateCertificates,
    readCertificate: readCertificateSummary,
    logger,
  });
}
