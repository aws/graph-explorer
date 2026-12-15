import { describe, expect, it } from "vite-plus/test";

import { isAllowedHost, resolveHostCheck } from "./host-check.ts";
import { createTestEnvironment } from "./testing.ts";

const allowedHost = "graph.example.test";

describe("isAllowedHost", () => {
  it.each(["localhost", "localhost:8080"])("allows localhost: %s", host => {
    expect(isAllowedHost(host, allowedHost)).toBe(true);
  });

  it.each(["graph.localhost", "app.graph.localhost:8080"])(
    "allows .localhost names: %s",
    host => {
      expect(isAllowedHost(host, allowedHost)).toBe(true);
    },
  );

  it.each(["127.0.0.1", "192.0.2.10:8080"])(
    "allows IPv4 literals: %s",
    host => {
      expect(isAllowedHost(host, allowedHost)).toBe(true);
    },
  );

  it.each(["[::1]", "[::1]:8080", "[2001:db8::1]:80"])(
    "allows bracketed IPv6 literals: %s",
    host => {
      expect(isAllowedHost(host, allowedHost)).toBe(true);
    },
  );

  it.each(["graph.example.test", "graph.example.test:8080"])(
    "allows the HOST name with and without a port: %s",
    host => {
      expect(isAllowedHost(host, allowedHost)).toBe(true);
    },
  );

  it.each([
    ["LOCALHOST:8080", allowedHost],
    ["Graph.Example.Test", allowedHost],
    ["graph.example.test", "GRAPH.example.test"],
  ])("compares case-insensitively: %s against %s", (host, allowed) => {
    expect(isAllowedHost(host, allowed)).toBe(true);
  });

  it.each(["other.example.test", "other.example.test:8080"])(
    "refuses another hostname: %s",
    host => {
      expect(isAllowedHost(host, allowedHost)).toBe(false);
    },
  );

  it.each(["localhost.example.test", "notlocalhost"])(
    "refuses names that only contain localhost: %s",
    host => {
      expect(isAllowedHost(host, allowedHost)).toBe(false);
    },
  );

  it.each([undefined, ""])("refuses a missing or empty Host: %s", host => {
    expect(isAllowedHost(host, allowedHost)).toBe(false);
  });

  it.each(["[::1", "[127.0.0.1]"])(
    "refuses a malformed bracketed host: %s",
    host => {
      expect(isAllowedHost(host, allowedHost)).toBe(false);
    },
  );

  it("refuses a bare port", () => {
    expect(isAllowedHost(":8080", undefined)).toBe(false);
  });

  it("allows only localhost, .localhost names, and IP addresses when HOST is unset", () => {
    expect(isAllowedHost("localhost:8080", undefined)).toBe(true);
    expect(isAllowedHost("graph.localhost", undefined)).toBe(true);
    expect(isAllowedHost("127.0.0.1", undefined)).toBe(true);
    expect(isAllowedHost("graph.example.test", undefined)).toBe(false);
  });
});

describe("resolveHostCheck", () => {
  it("checks the host with no extra name when HOST is unset", () => {
    expect(
      resolveHostCheck(createTestEnvironment({ HOST: undefined })),
    ).toStrictEqual({ allowedHost: undefined });
  });

  it.each([
    "127.0.0.1",
    "127.0.0.2",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "0:0:0:0:0:0:0:1",
    "::1%lo0",
  ])("checks for HOST over HTTP on %s", address => {
    const env = createTestEnvironment({
      HOST: allowedHost,
      PROXY_SERVER_LISTEN_ADDRESS: address,
    });

    expect(resolveHostCheck(env)).toStrictEqual({ allowedHost });
  });

  it("skips the check when HTTPS is on", () => {
    const env = createTestEnvironment({
      HOST: allowedHost,
      PROXY_SERVER_HTTPS_CONNECTION: true,
    });

    expect(resolveHostCheck(env)).toBeUndefined();
  });

  it("skips the check under the Neptune Notebook preset", () => {
    const env = createTestEnvironment({
      HOST: allowedHost,
      NEPTUNE_NOTEBOOK: true,
    });

    expect(resolveHostCheck(env)).toBeUndefined();
  });

  it.each(["::", "0.0.0.0", "192.0.2.10", "::ffff:192.0.2.10"])(
    "skips the check on the non-loopback listen address %s",
    address => {
      const env = createTestEnvironment({
        HOST: allowedHost,
        PROXY_SERVER_LISTEN_ADDRESS: address,
      });

      expect(resolveHostCheck(env)).toBeUndefined();
    },
  );
});
