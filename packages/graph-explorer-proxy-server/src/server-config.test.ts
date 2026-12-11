import path from "path";
import { describe, expect, it, vi } from "vite-plus/test";

import { type EnvironmentValues, loadServerSettings } from "./env.ts";
import { clientRoot, proxyServerRoot } from "./paths.ts";
import {
  buildBaseUrl,
  logStartupWarnings,
  resolveServerConfig,
} from "./server-config.ts";
import { createStartupSources, createTestEnvironment } from "./testing.ts";

const expectedKeyPath = path.join(proxyServerRoot, "cert-info/server.key");
const expectedCertPath = path.join(proxyServerRoot, "cert-info/server.crt");
const expectedStaticFilesPath = path.join(clientRoot, "dist");

describe("resolveServerConfig", () => {
  it("returns certificate paths relative to proxyServerRoot", () => {
    const config = resolveServerConfig(createTestEnvironment());

    expect(config.certificateKeyFilePath).toBe(expectedKeyPath);
    expect(config.certificateFilePath).toBe(expectedCertPath);
  });

  it("returns static file paths", () => {
    const config = resolveServerConfig(createTestEnvironment());

    expect(config.staticFilesVirtualPath).toBe("/explorer");
    expect(config.staticFilesPath).toBe(expectedStaticFilesPath);
  });

  describe("port", () => {
    function resolvePort(overrides: Partial<EnvironmentValues>) {
      const { port, startupWarnings } = resolveServerConfig(
        createTestEnvironment(overrides),
      );
      return { port, startupWarnings };
    }

    it("defaults to 80 for HTTP with no warnings", () => {
      expect(resolvePort({})).toStrictEqual({ port: 80, startupWarnings: [] });
    });

    it("defaults to 443 for HTTPS with no warnings", () => {
      expect(
        resolvePort({ PROXY_SERVER_HTTPS_CONNECTION: true }),
      ).toStrictEqual({ port: 443, startupWarnings: [] });
    });

    it("uses PROXY_SERVER_PORT for HTTP", () => {
      expect(resolvePort({ PROXY_SERVER_PORT: 9250 })).toStrictEqual({
        port: 9250,
        startupWarnings: [],
      });
    });

    it("uses PROXY_SERVER_PORT for HTTPS", () => {
      expect(
        resolvePort({
          PROXY_SERVER_HTTPS_CONNECTION: true,
          PROXY_SERVER_PORT: 9250,
        }),
      ).toStrictEqual({ port: 9250, startupWarnings: [] });
    });

    it("stays quiet when PROXY_SERVER_HTTP_PORT matches PROXY_SERVER_PORT with HTTPS off", () => {
      expect(
        resolvePort({ PROXY_SERVER_PORT: 9250, PROXY_SERVER_HTTP_PORT: 9250 }),
      ).toStrictEqual({ port: 9250, startupWarnings: [] });
    });

    it("stays quiet when PROXY_SERVER_HTTPS_PORT matches PROXY_SERVER_PORT with HTTPS on", () => {
      expect(
        resolvePort({
          PROXY_SERVER_HTTPS_CONNECTION: true,
          PROXY_SERVER_PORT: 9250,
          PROXY_SERVER_HTTPS_PORT: 9250,
        }),
      ).toStrictEqual({ port: 9250, startupWarnings: [] });
    });

    it("prefers PROXY_SERVER_PORT and warns the old variable is ignored when they differ", () => {
      expect(
        resolvePort({ PROXY_SERVER_PORT: 9250, PROXY_SERVER_HTTP_PORT: 8080 }),
      ).toStrictEqual({
        port: 9250,
        startupWarnings: [
          "PROXY_SERVER_HTTP_PORT (8080) is ignored because PROXY_SERVER_PORT (9250) is set. PROXY_SERVER_HTTP_PORT is deprecated, remove it.",
        ],
      });
    });

    it("prefers PROXY_SERVER_PORT and warns about each old variable", () => {
      expect(
        resolvePort({
          PROXY_SERVER_HTTPS_CONNECTION: true,
          PROXY_SERVER_PORT: 9250,
          PROXY_SERVER_HTTP_PORT: 8080,
          PROXY_SERVER_HTTPS_PORT: 8443,
        }),
      ).toStrictEqual({
        port: 9250,
        startupWarnings: [
          "PROXY_SERVER_HTTPS_PORT (8443) is ignored because PROXY_SERVER_PORT (9250) is set. PROXY_SERVER_HTTPS_PORT is deprecated, remove it.",
          "PROXY_SERVER_HTTP_PORT has no effect while HTTPS is on. Remove it.",
        ],
      });
    });

    it("warns the HTTP variable has no effect while HTTPS is on, with or without PROXY_SERVER_PORT", () => {
      const warning =
        "PROXY_SERVER_HTTP_PORT has no effect while HTTPS is on. Remove it.";
      expect(
        resolvePort({
          PROXY_SERVER_HTTPS_CONNECTION: true,
          PROXY_SERVER_HTTP_PORT: 8080,
        }),
      ).toStrictEqual({ port: 443, startupWarnings: [warning] });
      expect(
        resolvePort({
          PROXY_SERVER_HTTPS_CONNECTION: true,
          PROXY_SERVER_PORT: 9250,
          PROXY_SERVER_HTTP_PORT: 8080,
        }),
      ).toStrictEqual({ port: 9250, startupWarnings: [warning] });
    });

    it("warns the HTTPS variable has no effect while HTTPS is off, with or without PROXY_SERVER_PORT", () => {
      const warning =
        "PROXY_SERVER_HTTPS_PORT has no effect while HTTPS is off. Remove it.";
      expect(resolvePort({ PROXY_SERVER_HTTPS_PORT: 8443 })).toStrictEqual({
        port: 80,
        startupWarnings: [warning],
      });
      expect(
        resolvePort({ PROXY_SERVER_PORT: 9250, PROXY_SERVER_HTTPS_PORT: 8443 }),
      ).toStrictEqual({ port: 9250, startupWarnings: [warning] });
    });

    it("still warns the inactive protocol's variable has no effect when it matches PROXY_SERVER_PORT", () => {
      expect(
        resolvePort({ PROXY_SERVER_PORT: 9250, PROXY_SERVER_HTTPS_PORT: 9250 }),
      ).toStrictEqual({
        port: 9250,
        startupWarnings: [
          "PROXY_SERVER_HTTPS_PORT has no effect while HTTPS is off. Remove it.",
        ],
      });
      expect(
        resolvePort({
          PROXY_SERVER_HTTPS_CONNECTION: true,
          PROXY_SERVER_PORT: 9250,
          PROXY_SERVER_HTTP_PORT: 9250,
        }),
      ).toStrictEqual({
        port: 9250,
        startupWarnings: [
          "PROXY_SERVER_HTTP_PORT has no effect while HTTPS is on. Remove it.",
        ],
      });
    });

    it("builds the base URL from PROXY_SERVER_PORT", () => {
      const config = resolveServerConfig(
        createTestEnvironment({ HOST: "my-host", PROXY_SERVER_PORT: 9250 }),
      );

      expect(config.baseUrl).toBe("http://my-host:9250");
    });
  });

  it("names the setting the port came from, or none for the default", () => {
    expect(
      resolveServerConfig(createTestEnvironment({ PROXY_SERVER_PORT: 8080 }))
        .portSetting,
    ).toBe("PROXY_SERVER_PORT");
    expect(
      resolveServerConfig(
        createTestEnvironment({
          PROXY_SERVER_HTTPS_CONNECTION: false,
          PROXY_SERVER_HTTP_PORT: 8081,
        }),
      ).portSetting,
    ).toBe("PROXY_SERVER_HTTP_PORT");
    const fromDefault = resolveServerConfig(
      createTestEnvironment({ PROXY_SERVER_HTTPS_CONNECTION: true }),
    );
    expect(fromDefault.portSetting).toBeUndefined();
    expect(fromDefault.port).toBe(443);
  });

  it("passes through the listen address from env", () => {
    const config = resolveServerConfig(
      createTestEnvironment({ PROXY_SERVER_LISTEN_ADDRESS: "192.0.2.10" }),
    );

    expect(config.listenAddress).toBe("192.0.2.10");
  });

  /**
   * PROXY_SERVER_HTTP_PORT and PROXY_SERVER_HTTPS_PORT predate
   * PROXY_SERVER_PORT. Deployments, lifecycle scripts, and mounted `.env`
   * files still set them, and they must keep choosing the port, with a
   * deprecation warning, until a release removes them.
   *
   * These tests parse raw strings as the server does at startup, so they pin
   * what the old variables accept as well as the port they pick. Do not
   * delete them, or tighten the old variables' schema, without a release
   * that removes the variables.
   */
  describe("backward compatibility: deprecated PROXY_SERVER_HTTP_PORT / PROXY_SERVER_HTTPS_PORT", () => {
    function startWith(env: Record<string, string>) {
      const { port, startupWarnings, baseUrl } = resolveServerConfig(
        loadServerSettings(
          createStartupSources({ environment: { HOST: "my-host", ...env } }),
          { useImageDefaults: false },
        ).values,
      );
      return { port, startupWarnings, baseUrl };
    }

    const httpDeprecated =
      "PROXY_SERVER_HTTP_PORT is deprecated. Use PROXY_SERVER_PORT instead.";
    const httpsDeprecated =
      "PROXY_SERVER_HTTPS_PORT is deprecated. Use PROXY_SERVER_PORT instead.";

    it("PROXY_SERVER_HTTP_PORT sets the HTTP port", () => {
      expect(startWith({ PROXY_SERVER_HTTP_PORT: "8080" })).toStrictEqual({
        port: 8080,
        startupWarnings: [httpDeprecated],
        baseUrl: "http://my-host:8080",
      });
    });

    it("PROXY_SERVER_HTTPS_PORT sets the HTTPS port", () => {
      expect(
        startWith({
          PROXY_SERVER_HTTPS_CONNECTION: "true",
          PROXY_SERVER_HTTPS_PORT: "8443",
        }),
      ).toStrictEqual({
        port: 8443,
        startupWarnings: [httpsDeprecated],
        baseUrl: "https://my-host:8443",
      });
    });

    it("each protocol reads only its own variable", () => {
      expect(
        startWith({
          PROXY_SERVER_HTTPS_CONNECTION: "true",
          PROXY_SERVER_HTTP_PORT: "8080",
          PROXY_SERVER_HTTPS_PORT: "8443",
        }).port,
      ).toBe(8443);
      expect(
        startWith({
          PROXY_SERVER_HTTP_PORT: "8080",
          PROXY_SERVER_HTTPS_PORT: "8443",
        }).port,
      ).toBe(8080);
    });

    it("the old variable of the listener that isn't running warns it has no effect", () => {
      expect(startWith({ PROXY_SERVER_HTTPS_PORT: "8443" })).toStrictEqual({
        port: 80,
        startupWarnings: [
          "PROXY_SERVER_HTTPS_PORT has no effect while HTTPS is off. Remove it.",
        ],
        baseUrl: "http://my-host",
      });
      expect(
        startWith({
          PROXY_SERVER_HTTPS_CONNECTION: "true",
          PROXY_SERVER_HTTP_PORT: "8080",
        }),
      ).toStrictEqual({
        port: 443,
        startupWarnings: [
          "PROXY_SERVER_HTTP_PORT has no effect while HTTPS is on. Remove it.",
        ],
        baseUrl: "https://my-host",
      });
    });

    // Port 0 asks the operating system for any free port. PROXY_SERVER_PORT
    // rejects these values, and the old variables keep accepting them.
    it.for(["", "0"])(
      "PROXY_SERVER_HTTP_PORT=%j still selects port 0",
      value => {
        expect(startWith({ PROXY_SERVER_HTTP_PORT: value })).toStrictEqual({
          port: 0,
          startupWarnings: [httpDeprecated],
          baseUrl: "http://my-host:0",
        });
      },
    );

    it.for(["", "0"])(
      "PROXY_SERVER_HTTPS_PORT=%j still selects port 0",
      value => {
        expect(
          startWith({
            PROXY_SERVER_HTTPS_CONNECTION: "true",
            PROXY_SERVER_HTTPS_PORT: value,
          }),
        ).toStrictEqual({
          port: 0,
          startupWarnings: [httpsDeprecated],
          baseUrl: "https://my-host:0",
        });
      },
    );

    it.for(["", "0"])(
      "PROXY_SERVER_HTTPS_PORT=%j still warns it has no effect while HTTPS is off",
      value => {
        expect(startWith({ PROXY_SERVER_HTTPS_PORT: value })).toStrictEqual({
          port: 80,
          startupWarnings: [
            "PROXY_SERVER_HTTPS_PORT has no effect while HTTPS is off. Remove it.",
          ],
          baseUrl: "http://my-host",
        });
      },
    );
  });

  it("sets useHttps to false when PROXY_SERVER_HTTPS_CONNECTION is false", () => {
    const config = resolveServerConfig(
      createTestEnvironment({ PROXY_SERVER_HTTPS_CONNECTION: false }),
    );

    expect(config.useHttps).toBe(false);
  });

  it("sets useHttps to true when PROXY_SERVER_HTTPS_CONNECTION is true", () => {
    const config = resolveServerConfig(
      createTestEnvironment({ PROXY_SERVER_HTTPS_CONNECTION: true }),
    );

    expect(config.useHttps).toBe(true);
  });

  it("checks the host for HOST over HTTP on a loopback listen address", () => {
    const config = resolveServerConfig(
      createTestEnvironment({ HOST: "graph.example.test" }),
    );

    expect(config.hostCheck).toStrictEqual({
      allowedHost: "graph.example.test",
    });
  });

  it("still checks the host when HOST is unset, allowing no extra name", () => {
    const config = resolveServerConfig(
      createTestEnvironment({ HOST: undefined }),
    );

    expect(config.hostCheck).toStrictEqual({ allowedHost: undefined });
    expect(config.baseUrl).toBe("http://localhost");
  });

  it("skips the host check on a non-loopback listen address", () => {
    const config = resolveServerConfig(
      createTestEnvironment({
        HOST: "graph.example.test",
        PROXY_SERVER_LISTEN_ADDRESS: "::",
      }),
    );

    expect(config.hostCheck).toBeUndefined();
  });
});

describe("buildBaseUrl", () => {
  it("returns http URL with custom port", () => {
    expect(buildBaseUrl(false, "localhost", 8080)).toBe(
      "http://localhost:8080",
    );
  });

  it("omits port 80 for http", () => {
    expect(buildBaseUrl(false, "localhost", 80)).toBe("http://localhost");
  });

  it("returns https URL with custom port", () => {
    expect(buildBaseUrl(true, "localhost", 8443)).toBe(
      "https://localhost:8443",
    );
  });

  it("omits port 443 for https", () => {
    expect(buildBaseUrl(true, "localhost", 443)).toBe("https://localhost");
  });

  it("keeps port 443 for http", () => {
    expect(buildBaseUrl(false, "localhost", 443)).toBe("http://localhost:443");
  });

  it("keeps port 80 for https", () => {
    expect(buildBaseUrl(true, "localhost", 80)).toBe("https://localhost:80");
  });
});

describe("logStartupWarnings", () => {
  it("logs each warning once, in order", () => {
    const logger = { warn: vi.fn() };

    logStartupWarnings(["first", "second"], logger);

    expect(logger.warn.mock.calls).toStrictEqual([["first"], ["second"]]);
  });

  it("logs nothing without warnings", () => {
    const logger = { warn: vi.fn() };

    logStartupWarnings([], logger);

    expect(logger.warn).not.toHaveBeenCalled();
  });
});
