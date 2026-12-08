import { describe, expect, it } from "vite-plus/test";

import { decodeTextSettings, settingKeys } from "./env.ts";
import { resolveStartupConfig, StartupError } from "./startup-config.ts";
import { catchError } from "./testing.ts";

/** The settings the server runs with when the environment holds `environment` and nothing else sets any. */
function parseEnvironment(environment: Record<string, string | undefined>) {
  return resolveStartupConfig({
    processEnv: environment,
    dotEnv: undefined,
    dotEnvLocal: undefined,
    configJson: undefined,
    imageDefaults: false,
  }).env;
}

/** The text logged for an environment that fails to parse. */
function parseFailure(environment: Record<string, string>) {
  const error = catchError(() => parseEnvironment(environment));
  expect(error).toBeInstanceOf(StartupError);
  return error.message;
}

describe("settings from the environment", () => {
  it("returns defaults when env is empty", () => {
    const result = parseEnvironment({});

    expect(result.HOST).toBe("localhost");
    expect(result.PROXY_SERVER_LISTEN_ADDRESS).toBe("127.0.0.1");
    expect(result.NEPTUNE_NOTEBOOK).toBe(false);
    expect(result.PROXY_SERVER_HTTPS_CONNECTION).toBe(false);
    // The port defaults depend on HTTPS, so resolveServerConfig applies them.
    expect(result.PROXY_SERVER_PORT).toBeUndefined();
    expect(result.PROXY_SERVER_HTTPS_PORT).toBeUndefined();
    expect(result.PROXY_SERVER_HTTP_PORT).toBeUndefined();
    expect(result.LOG_LEVEL).toBe("info");
    expect(result.LOG_STYLE).toBe("default");
  });

  // The startup configuration applies the notebook preset only on an exact
  // `true`, as the shell scripts did. The server has to agree, or it would
  // refuse a server that has always run with HTTPS.
  describe("NEPTUNE_NOTEBOOK matches the exact-match rule", () => {
    it("is true only for the exact string true", () => {
      expect(
        parseEnvironment({ NEPTUNE_NOTEBOOK: "true" }).NEPTUNE_NOTEBOOK,
      ).toBe(true);
    });

    it("is false when unset", () => {
      expect(parseEnvironment({}).NEPTUNE_NOTEBOOK).toBe(false);
    });

    // `-e NEPTUNE_NOTEBOOK=` arrives set but empty.
    it.each(["", "false", "TRUE", "True", "1", "yes", "on", " true"])(
      "is false for %j without failing the parse",
      value => {
        expect(
          parseEnvironment({ NEPTUNE_NOTEBOOK: value }).NEPTUNE_NOTEBOOK,
        ).toBe(false);
      },
    );
  });

  describe("NEPTUNE_NOTEBOOK conflicts with an explicit HTTPS request", () => {
    const conflictMessage =
      "NEPTUNE_NOTEBOOK and PROXY_SERVER_HTTPS_CONNECTION are both true. " +
      "The Neptune Notebook preset serves Graph Explorer over HTTP and does " +
      "not generate TLS certificates, so this combination cannot start. " +
      "To run under the notebook preset, set PROXY_SERVER_HTTPS_CONNECTION to " +
      "false, or remove it, where it is set to true: an -e flag, .env.local, " +
      "or config.json. An -e flag overrides the other two. To run with TLS, " +
      "set NEPTUNE_NOTEBOOK to false, or remove it, where it is set to true: " +
      "an -e flag or config.json. An -e flag overrides config.json. See " +
      "https://aws.github.io/graph-explorer/references/configuration/#precedence";

    // Failing the parse stops the server before it looks for certificates, so
    // the operator sees the conflict rather than a missing-certificate error.
    it("fails the parse at PROXY_SERVER_HTTPS_CONNECTION with the conflict", () => {
      const output = parseFailure({
        NEPTUNE_NOTEBOOK: "true",
        PROXY_SERVER_HTTPS_CONNECTION: "true",
      });

      expect(output).toContain(
        `✖ ${conflictMessage}\n  → at PROXY_SERVER_HTTPS_CONNECTION (environment)`,
      );
    });

    it("fails the parse for HTTPS in any case", () => {
      const output = parseFailure({
        NEPTUNE_NOTEBOOK: "true",
        PROXY_SERVER_HTTPS_CONNECTION: "TRUE",
      });

      expect(output).toContain(conflictMessage);
    });

    it("allows the notebook preset on its own", () => {
      const result = parseEnvironment({
        NEPTUNE_NOTEBOOK: "true",
        PROXY_SERVER_HTTPS_CONNECTION: "false",
      });

      expect(result.NEPTUNE_NOTEBOOK).toBe(true);
      expect(result.PROXY_SERVER_HTTPS_CONNECTION).toBe(false);
    });

    it("allows HTTPS on its own", () => {
      const result = parseEnvironment({
        NEPTUNE_NOTEBOOK: "false",
        PROXY_SERVER_HTTPS_CONNECTION: "true",
      });

      expect(result.NEPTUNE_NOTEBOOK).toBe(false);
      expect(result.PROXY_SERVER_HTTPS_CONNECTION).toBe(true);
    });
  });

  it("parses provided values", () => {
    const result = parseEnvironment({
      HOST: "my-server",
      PROXY_SERVER_HTTP_PORT: "8080",
      LOG_LEVEL: "error",
    });

    expect(result.HOST).toBe("my-server");
    expect(result.PROXY_SERVER_HTTP_PORT).toBe(8080);
    expect(result.LOG_LEVEL).toBe("error");
  });

  it("overrides all defaults", () => {
    const result = parseEnvironment({
      HOST: "my-server.example.com",
      PROXY_SERVER_LISTEN_ADDRESS: "192.0.2.10",
      PROXY_SERVER_HTTPS_CONNECTION: "true",
      PROXY_SERVER_HTTPS_PORT: "8443",
      PROXY_SERVER_HTTP_PORT: "8080",
      LOG_LEVEL: "error",
      LOG_STYLE: "cloudwatch",
    });

    expect(result.HOST).toBe("my-server.example.com");
    expect(result.PROXY_SERVER_LISTEN_ADDRESS).toBe("192.0.2.10");
    expect(result.PROXY_SERVER_HTTPS_CONNECTION).toBe(true);
    expect(result.PROXY_SERVER_HTTPS_PORT).toBe(8443);
    expect(result.PROXY_SERVER_HTTP_PORT).toBe(8080);
    expect(result.LOG_LEVEL).toBe("error");
    expect(result.LOG_STYLE).toBe("cloudwatch");
  });

  it("handles boolean values case-insensitively", () => {
    expect(
      parseEnvironment({ PROXY_SERVER_HTTPS_CONNECTION: "TRUE" })
        .PROXY_SERVER_HTTPS_CONNECTION,
    ).toBe(true);

    expect(
      parseEnvironment({ PROXY_SERVER_HTTPS_CONNECTION: "False" })
        .PROXY_SERVER_HTTPS_CONNECTION,
    ).toBe(false);
  });

  it("coerces port strings to numbers", () => {
    const result = parseEnvironment({
      PROXY_SERVER_HTTP_PORT: "3000",
      PROXY_SERVER_HTTPS_PORT: "3443",
    });

    expect(result.PROXY_SERVER_HTTP_PORT).toBe(3000);
    expect(result.PROXY_SERVER_HTTPS_PORT).toBe(3443);
  });

  it("parses PROXY_SERVER_PORT", () => {
    expect(
      parseEnvironment({ PROXY_SERVER_PORT: "9250" }).PROXY_SERVER_PORT,
    ).toBe(9250);
  });

  describe("validation failures", () => {
    it("fails on invalid PROXY_SERVER_HTTPS_CONNECTION", () => {
      expect(parseFailure({ PROXY_SERVER_HTTPS_CONNECTION: "yes" })).toContain(
        'Must be "true" or "false"',
      );
    });

    // The image default is true, so a value read from the empty text would show.
    it("treats an empty PROXY_SERVER_HTTPS_CONNECTION as unset", () => {
      expect(
        resolveStartupConfig({
          processEnv: { PROXY_SERVER_HTTPS_CONNECTION: "" },
          dotEnv: undefined,
          dotEnvLocal: undefined,
          configJson: undefined,
          imageDefaults: true,
        }).env.PROXY_SERVER_HTTPS_CONNECTION,
      ).toBe(true);
    });

    // "tcp://…" is the value a Kubernetes Service named proxy-server injects.
    it.for(["", "abc", "0", "65536", "80.5", "-1", "tcp://10.43.0.5:80"])(
      "fails on PROXY_SERVER_PORT=%j",
      value => {
        const output = parseFailure({ PROXY_SERVER_PORT: value });

        expect(output).toContain("Must be a port number from 1 to 65535");
        expect(output).toContain("PROXY_SERVER_PORT");
      },
    );

    it("fails on invalid LOG_LEVEL", () => {
      expect(parseFailure({ LOG_LEVEL: "verbose" })).toContain("LOG_LEVEL");
    });

    it("fails on invalid LOG_STYLE", () => {
      expect(parseFailure({ LOG_STYLE: "json" })).toContain("LOG_STYLE");
    });

    it("fails when PROXY_SERVER_CORS_ORIGIN is missing the scheme", () => {
      expect(
        parseFailure({ PROXY_SERVER_CORS_ORIGIN: "my-app.example.com" }),
      ).toContain("Must be an HTTP or HTTPS URL");
    });

    it("fails when PROXY_SERVER_CORS_ORIGIN is a wildcard", () => {
      expect(parseFailure({ PROXY_SERVER_CORS_ORIGIN: "*" })).toContain(
        "PROXY_SERVER_CORS_ORIGIN",
      );
    });

    it("fails when PROXY_SERVER_CORS_ORIGIN has a trailing comma", () => {
      expect(
        parseFailure({ PROXY_SERVER_CORS_ORIGIN: "https://example.com," }),
      ).toContain("PROXY_SERVER_CORS_ORIGIN");
    });

    it("formats the error details on validation failure", () => {
      expect(parseFailure({ LOG_LEVEL: "verbose" })).toMatch(
        /^Failed to parse environment values\n.*LOG_LEVEL/s,
      );
    });
  });

  it("ignores unknown env vars", () => {
    const result = parseEnvironment({
      HOST: "my-server",
      SOME_OTHER_VAR: "ignored",
    });

    expect(result.HOST).toBe("my-server");
    expect(result).not.toHaveProperty("SOME_OTHER_VAR");
  });

  it("parses PROXY_SERVER_CORS_ORIGIN when provided", () => {
    const result = parseEnvironment({
      PROXY_SERVER_CORS_ORIGIN: "https://my-app.example.com",
    });

    expect(result.PROXY_SERVER_CORS_ORIGIN).toStrictEqual([
      "https://my-app.example.com",
    ]);
  });

  it("parses comma-separated PROXY_SERVER_CORS_ORIGIN values", () => {
    const result = parseEnvironment({
      PROXY_SERVER_CORS_ORIGIN:
        "https://app-a.example.com,https://app-b.example.com",
    });

    expect(result.PROXY_SERVER_CORS_ORIGIN).toStrictEqual([
      "https://app-a.example.com",
      "https://app-b.example.com",
    ]);
  });

  it("trims whitespace around comma-separated PROXY_SERVER_CORS_ORIGIN values", () => {
    const result = parseEnvironment({
      PROXY_SERVER_CORS_ORIGIN:
        "https://app-a.example.com , https://app-b.example.com",
    });

    expect(result.PROXY_SERVER_CORS_ORIGIN).toStrictEqual([
      "https://app-a.example.com",
      "https://app-b.example.com",
    ]);
  });

  it("defaults PROXY_SERVER_CORS_ORIGIN to undefined when not provided", () => {
    const result = parseEnvironment({});

    expect(result.PROXY_SERVER_CORS_ORIGIN).toBeUndefined();
  });

  it("treats empty PROXY_SERVER_CORS_ORIGIN as unset", () => {
    const result = parseEnvironment({
      PROXY_SERVER_CORS_ORIGIN: "",
    });

    expect(result.PROXY_SERVER_CORS_ORIGIN).toBeUndefined();
  });

  it("strips trailing slash from PROXY_SERVER_CORS_ORIGIN", () => {
    const result = parseEnvironment({
      PROXY_SERVER_CORS_ORIGIN: "https://my-app.example.com/",
    });

    expect(result.PROXY_SERVER_CORS_ORIGIN).toStrictEqual([
      "https://my-app.example.com",
    ]);
  });

  it("strips path from PROXY_SERVER_CORS_ORIGIN", () => {
    const result = parseEnvironment({
      PROXY_SERVER_CORS_ORIGIN: "https://my-app.example.com/app",
    });

    expect(result.PROXY_SERVER_CORS_ORIGIN).toStrictEqual([
      "https://my-app.example.com",
    ]);
  });

  describe("PROXY_SERVER_LISTEN_ADDRESS", () => {
    it.each([
      "127.0.0.1",
      "0.0.0.0",
      "192.0.2.10",
      "::",
      "::1",
      "2001:db8::10",
    ])("accepts the IP literal %s", address => {
      expect(
        parseEnvironment({ PROXY_SERVER_LISTEN_ADDRESS: address })
          .PROXY_SERVER_LISTEN_ADDRESS,
      ).toBe(address);
    });
  });

  describe("PROXY_SERVER_LISTEN_ADDRESS validation failures", () => {
    it.each([
      "",
      "localhost",
      "graph-explorer.example.com",
      "[::1]",
      "127.0.0.1:8080",
    ])("fails naming the variable for %j", value => {
      const output = parseFailure({ PROXY_SERVER_LISTEN_ADDRESS: value });

      expect(output).toContain("→ at PROXY_SERVER_LISTEN_ADDRESS");
      expect(output).toContain(
        "Must be an IP address such as 127.0.0.1 or ::. An empty value and a hostname are not accepted. Remove the variable to use the default.",
      );
    });
  });

  describe("PROXY_SERVER_ALLOWED_DB_ORIGINS", () => {
    it("defaults to undefined when not provided", () => {
      const result = parseEnvironment({});
      expect(result.PROXY_SERVER_ALLOWED_DB_ORIGINS).toBeUndefined();
    });

    it("treats empty string as unset", () => {
      const result = parseEnvironment({
        PROXY_SERVER_ALLOWED_DB_ORIGINS: "",
      });
      expect(result.PROXY_SERVER_ALLOWED_DB_ORIGINS).toBeUndefined();
    });

    it("parses a single origin into a Set", () => {
      const result = parseEnvironment({
        PROXY_SERVER_ALLOWED_DB_ORIGINS: "https://neptune:8182",
      });
      expect(result.PROXY_SERVER_ALLOWED_DB_ORIGINS).toEqual(
        new Set(["https://neptune:8182"]),
      );
    });

    it("parses comma-separated origins into a Set", () => {
      const result = parseEnvironment({
        PROXY_SERVER_ALLOWED_DB_ORIGINS:
          "https://neptune:8182,https://other-db:8182",
      });
      expect(result.PROXY_SERVER_ALLOWED_DB_ORIGINS).toEqual(
        new Set(["https://neptune:8182", "https://other-db:8182"]),
      );
    });

    it("trims whitespace around values", () => {
      const result = parseEnvironment({
        PROXY_SERVER_ALLOWED_DB_ORIGINS:
          " https://neptune:8182 , https://other:8182 ",
      });
      expect(result.PROXY_SERVER_ALLOWED_DB_ORIGINS).toEqual(
        new Set(["https://neptune:8182", "https://other:8182"]),
      );
    });

    it("accepts a trailing slash (treated as no path)", () => {
      const result = parseEnvironment({
        PROXY_SERVER_ALLOWED_DB_ORIGINS: "https://neptune:8182/",
      });
      expect(result.PROXY_SERVER_ALLOWED_DB_ORIGINS).toEqual(
        new Set(["https://neptune:8182"]),
      );
    });

    it("normalizes case to lowercase", () => {
      const result = parseEnvironment({
        PROXY_SERVER_ALLOWED_DB_ORIGINS: "HTTPS://Neptune:8182",
      });
      expect(result.PROXY_SERVER_ALLOWED_DB_ORIGINS).toEqual(
        new Set(["https://neptune:8182"]),
      );
    });

    it("deduplicates entries", () => {
      const result = parseEnvironment({
        PROXY_SERVER_ALLOWED_DB_ORIGINS:
          "https://neptune:8182,https://neptune:8182",
      });
      expect(result.PROXY_SERVER_ALLOWED_DB_ORIGINS).toEqual(
        new Set(["https://neptune:8182"]),
      );
      expect(result.PROXY_SERVER_ALLOWED_DB_ORIGINS!.size).toBe(1);
    });
  });

  describe("PROXY_SERVER_ALLOWED_DB_ORIGINS validation failures", () => {
    it("fails when value is not a valid URL", () => {
      expect(
        parseFailure({ PROXY_SERVER_ALLOWED_DB_ORIGINS: "not-a-url" }),
      ).toContain("PROXY_SERVER_ALLOWED_DB_ORIGINS");
    });

    it("fails when value has a trailing comma", () => {
      expect(
        parseFailure({
          PROXY_SERVER_ALLOWED_DB_ORIGINS: "https://neptune:8182,",
        }),
      ).toContain("PROXY_SERVER_ALLOWED_DB_ORIGINS");
    });

    it("fails when value contains a path", () => {
      expect(
        parseFailure({
          PROXY_SERVER_ALLOWED_DB_ORIGINS: "https://neptune:8182/some/path",
        }),
      ).toContain("origin only");
    });
  });
});

describe("decodeTextSettings", () => {
  /**
   * BACKWARD COMPATIBILITY: USING_PROXY_SERVER TEXT FROM THE ENVIRONMENT
   *
   * Older deployments, and the SageMaker lifecycle script still in use today,
   * set `USING_PROXY_SERVER` in the environment. Its text has always been read
   * without regard to case, and any value other than "true" has meant a direct
   * connection, so the Default Connection must keep resolving it that way.
   *
   * DO NOT delete or weaken these tests without confirming that no deployment
   * still in the wild sets this legacy environment variable.
   */
  describe("backward compatibility: USING_PROXY_SERVER text from the environment", () => {
    it.for(["true", "True", "TRUE"])(
      "decodes USING_PROXY_SERVER=%s to true",
      value => {
        expect(
          decodeTextSettings({ USING_PROXY_SERVER: value }, settingKeys).values
            .USING_PROXY_SERVER,
        ).toBe(true);
      },
    );

    // Only a case-insensitive "true" means proxied. Any other value is set, so
    // it doesn't fall back to inferring from the URLs, and resolves as direct.
    it.for(["false", "yes", "1", "on", "null"])(
      "decodes USING_PROXY_SERVER=%s to false",
      value => {
        expect(
          decodeTextSettings({ USING_PROXY_SERVER: value }, settingKeys).values
            .USING_PROXY_SERVER,
        ).toBe(false);
      },
    );
  });

  it("keeps an IAM of True as it is", () => {
    expect(decodeTextSettings({ IAM: "True" }, settingKeys).values.IAM).toBe(
      "True",
    );
  });

  it("holds a value its setting can't take, reports it at its key, and decodes the rest", () => {
    const decoded = decodeTextSettings(
      { LOG_LEVEL: "verbose", LOG_STYLE: "cloudwatch" },
      settingKeys,
    );

    expect(decoded.held).toStrictEqual(["LOG_LEVEL", "LOG_STYLE"]);
    expect(decoded.values).toStrictEqual({ LOG_STYLE: "cloudwatch" });
    expect(decoded.issues).toMatchObject([{ path: ["LOG_LEVEL"] }]);
  });

  it("holds an empty value only for a setting config.json can't hold", () => {
    const decoded = decodeTextSettings(
      { GRAPH_CONNECTION_URL: "", PROXY_SERVER_LISTEN_ADDRESS: "" },
      settingKeys,
    );

    expect(decoded.held).toStrictEqual(["PROXY_SERVER_LISTEN_ADDRESS"]);
    expect(decoded.issues).toMatchObject([
      { path: ["PROXY_SERVER_LISTEN_ADDRESS"] },
    ]);
  });

  it("holds only the keys it is given", () => {
    expect(
      decodeTextSettings({ NEPTUNE_NOTEBOOK: "true", LOG_LEVEL: "debug" }, [
        "LOG_LEVEL",
      ]).held,
    ).toStrictEqual(["LOG_LEVEL"]);
  });
});
