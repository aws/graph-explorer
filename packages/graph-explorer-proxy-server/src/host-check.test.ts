import { describe, expect, it } from "vite-plus/test";

import { isAllowedHost, resolveAllowedHost } from "./host-check.ts";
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

  it("refuses a bare port when HOST is empty", () => {
    expect(isAllowedHost(":8080", "")).toBe(false);
  });
});

describe("resolveAllowedHost", () => {
  it("returns the default localhost when HOST is left unset", () => {
    expect(resolveAllowedHost(createTestEnvironment({}))).toBe("localhost");
  });

  it.each([
    "127.0.0.1",
    "127.0.0.2",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "0:0:0:0:0:0:0:1",
    "::1%lo0",
  ])("returns HOST over HTTP on %s", address => {
    const env = createTestEnvironment({
      HOST: allowedHost,
      PROXY_SERVER_LISTEN_ADDRESS: address,
    });

    expect(resolveAllowedHost(env)).toBe(allowedHost);
  });

  it("returns undefined when HTTPS is on", () => {
    const env = createTestEnvironment({
      HOST: allowedHost,
      PROXY_SERVER_HTTPS_CONNECTION: true,
    });

    expect(resolveAllowedHost(env)).toBeUndefined();
  });

  it("returns undefined under the Neptune Notebook preset", () => {
    const env = createTestEnvironment({
      HOST: allowedHost,
      NEPTUNE_NOTEBOOK: true,
    });

    expect(resolveAllowedHost(env)).toBeUndefined();
  });

  it.each(["::", "0.0.0.0", "192.0.2.10", "::ffff:192.0.2.10"])(
    "returns undefined on the non-loopback listen address %s",
    address => {
      const env = createTestEnvironment({
        HOST: allowedHost,
        PROXY_SERVER_LISTEN_ADDRESS: address,
      });

      expect(resolveAllowedHost(env)).toBeUndefined();
    },
  );
});
