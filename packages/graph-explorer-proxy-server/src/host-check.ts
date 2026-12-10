import type { RequestHandler } from "express";

import { isIP } from "net";

import type { EnvironmentValues } from "./env.ts";

import { isLoopbackAddress } from "./blocked-addresses.ts";
import { HttpError } from "./errors.ts";

/** The host check the server runs, with the `HOST` it accepts besides localhost and IP addresses, if any. */
export type HostCheck = { allowedHost: string | undefined };

/**
 * The host check, or `undefined` when the server skips it: over HTTPS, on a
 * non-loopback listen address, and under the Neptune Notebook preset.
 */
export function resolveHostCheck(
  env: EnvironmentValues,
): HostCheck | undefined {
  if (
    env.PROXY_SERVER_HTTPS_CONNECTION ||
    env.NEPTUNE_NOTEBOOK ||
    !isLoopbackAddress(env.PROXY_SERVER_LISTEN_ADDRESS)
  ) {
    return undefined;
  }
  return { allowedHost: env.HOST };
}

/**
 * True when the `Host` header, without its port, is an IP literal,
 * `localhost`, a `.localhost` name, or `allowedHost`, ignoring case. Same
 * rules as Vite's dev server host check, which also runs only without HTTPS.
 */
export function isAllowedHost(
  hostHeader: string | undefined,
  allowedHost: string | undefined,
): boolean {
  if (hostHeader === undefined) {
    return false;
  }
  const host = hostHeader.trim().toLowerCase();
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end > 0 && isIP(host.slice(1, end)) === 6;
  }
  const colon = host.indexOf(":");
  const hostname = colon === -1 ? host : host.slice(0, colon);
  if (hostname === "") {
    return false;
  }
  if (isIP(hostname) === 4) {
    return true;
  }
  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    return true;
  }
  return hostname === allowedHost?.toLowerCase();
}

/** Refuses with a 403 any request whose `Host` fails {@link isAllowedHost}. */
export function hostCheckMiddleware({
  allowedHost,
}: HostCheck): RequestHandler {
  return (request, _response, next) => {
    if (isAllowedHost(request.headers.host, allowedHost)) {
      next();
    } else {
      next(new HttpError(403, refusedHostMessage(allowedHost)));
    }
  };
}

function refusedHostMessage(allowedHost: string | undefined) {
  const names =
    allowedHost === undefined
      ? "localhost, a .localhost name, or an IP address"
      : `localhost, a .localhost name, an IP address, or HOST ("${allowedHost}")`;
  return `This server answers only requests addressed to ${names}. Open Graph Explorer at localhost, or set HOST to the hostname you use, without a port, and restart the server.`;
}
