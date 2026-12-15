import { describe, expect, it } from "vite-plus/test";

import type { StartupSources } from "./startup-settings.ts";

import { ignoredNotebookWarnings, loadServerSettings } from "./env.ts";
import { StartupError } from "./startup-error.ts";
import { catchError, createStartupSources } from "./testing.ts";

/** The server settings the sources make, outside the Docker image unless `useImageDefaults` says otherwise. */
function load(
  sources: Partial<StartupSources> = {},
  { useImageDefaults = false }: { useImageDefaults?: boolean } = {},
) {
  return loadServerSettings(createStartupSources(sources), { useImageDefaults })
    .values;
}

function fromEnvironment(environment: Record<string, string>) {
  return load({ environment });
}

/** The message startup stops with for one setting it can't use, set in `place`. */
function refusal(problem: string, place = "the environment") {
  return `Graph Explorer can't start, because it can't use these settings:\n- ${problem} It's set in ${place}.`;
}

/** Entries with an `@` in the path. */
const atEntriesWithPath = [
  "https://ops\\x@db.example.com",
  "https://ops/x@db.example.com",
  "https://admin:p@ss/word@db.example.com",
];
/** Entries with an `@` in the query or fragment. */
const atEntriesWithQueryOrFragment = [
  "https://ops:4321?x@db.example.com",
  "https://ops#x@db.example.com",
  "https://admin:p@ss?x@db.example.com",
];
const atEntries = [...atEntriesWithPath, ...atEntriesWithQueryOrFragment];

function atEntryProblem(setting: string) {
  return `${setting} has an entry with an @. An origin is a scheme, host, and port only, so remove the user info, path, query, or fragment that holds the @.`;
}

function refusalOf(environment: Record<string, string>) {
  const error = catchError(() => fromEnvironment(environment));
  expect(error).toBeInstanceOf(StartupError);
  return error.message;
}

function conflictMessage(place: string) {
  return `Graph Explorer can't start, because NEPTUNE_NOTEBOOK and PROXY_SERVER_HTTPS_CONNECTION are both true. The Neptune Notebook preset serves Graph Explorer over HTTP and doesn't generate TLS certificates. PROXY_SERVER_HTTPS_CONNECTION is set in ${place}. Set it to false or remove it to run under the notebook preset, or set NEPTUNE_NOTEBOOK to false to run with TLS.`;
}

describe("loadServerSettings", () => {
  it("returns the defaults when no source sets anything", () => {
    expect(load()).toStrictEqual({
      HOST: undefined,
      PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1",
      NEPTUNE_NOTEBOOK: false,
      PROXY_SERVER_HTTPS_CONNECTION: false,
      // The port defaults depend on HTTPS, so resolveServerConfig applies them.
      PROXY_SERVER_PORT: undefined,
      PROXY_SERVER_HTTPS_PORT: undefined,
      PROXY_SERVER_HTTP_PORT: undefined,
      LOG_LEVEL: "info",
      LOG_STYLE: "default",
      PROXY_SERVER_CORS_ORIGIN: undefined,
      PROXY_SERVER_ALLOWED_DB_ORIGINS: undefined,
    });
  });

  it("turns HTTPS on with the image defaults", () => {
    expect(
      load({}, { useImageDefaults: true }).PROXY_SERVER_HTTPS_CONNECTION,
    ).toBe(true);
  });

  it("listens on every interface with the image defaults", () => {
    expect(
      load({}, { useImageDefaults: true }).PROXY_SERVER_LISTEN_ADDRESS,
    ).toBe("::");
  });

  it.for([
    [
      "the environment",
      { environment: { PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1" } },
    ],
    [
      ".env.local",
      { dotEnvLocal: { PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1" } },
    ],
    [".env", { dotEnv: { PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1" } }],
  ] as const)(
    "takes PROXY_SERVER_LISTEN_ADDRESS from %s over the image defaults",
    ([, sources]) => {
      expect(
        load(sources, { useImageDefaults: true }).PROXY_SERVER_LISTEN_ADDRESS,
      ).toBe("127.0.0.1");
    },
  );

  describe("PROXY_SERVER_HTTPS_CONNECTION precedence", () => {
    it.for([
      [
        "the environment",
        {
          environment: { PROXY_SERVER_HTTPS_CONNECTION: "false" },
          dotEnvLocal: { PROXY_SERVER_HTTPS_CONNECTION: "true" },
          configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
          dotEnv: { PROXY_SERVER_HTTPS_CONNECTION: "true" },
        },
      ],
      [
        ".env.local",
        {
          dotEnvLocal: { PROXY_SERVER_HTTPS_CONNECTION: "false" },
          configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
          dotEnv: { PROXY_SERVER_HTTPS_CONNECTION: "true" },
        },
      ],
      [
        "config.json",
        {
          configJson: { PROXY_SERVER_HTTPS_CONNECTION: false },
          dotEnv: { PROXY_SERVER_HTTPS_CONNECTION: "true" },
        },
      ],
      [".env", { dotEnv: { PROXY_SERVER_HTTPS_CONNECTION: "false" } }],
    ] as const)(
      "takes the value in %s over the sources below it and the image default",
      ([, sources]) => {
        expect(
          load(sources, { useImageDefaults: true })
            .PROXY_SERVER_HTTPS_CONNECTION,
        ).toBe(false);
      },
    );

    it("counts an empty value in the environment as unset, so config.json applies", () => {
      expect(
        load(
          {
            environment: { PROXY_SERVER_HTTPS_CONNECTION: "" },
            configJson: { PROXY_SERVER_HTTPS_CONNECTION: false },
          },
          { useImageDefaults: true },
        ).PROXY_SERVER_HTTPS_CONNECTION,
      ).toBe(false);
    });

    it("counts an empty value in the environment as unset, so the image default applies", () => {
      expect(
        load(
          { environment: { PROXY_SERVER_HTTPS_CONNECTION: "" } },
          { useImageDefaults: true },
        ).PROXY_SERVER_HTTPS_CONNECTION,
      ).toBe(true);
    });

    it("reads the value in any letter case", () => {
      expect(
        fromEnvironment({ PROXY_SERVER_HTTPS_CONNECTION: "TRUE" })
          .PROXY_SERVER_HTTPS_CONNECTION,
      ).toBe(true);
      expect(
        fromEnvironment({ PROXY_SERVER_HTTPS_CONNECTION: "False" })
          .PROXY_SERVER_HTTPS_CONNECTION,
      ).toBe(false);
    });
  });

  it("reads NEPTUNE_NOTEBOOK from the environment only", () => {
    const fileValues = { NEPTUNE_NOTEBOOK: "true" };

    const settings = load({ dotEnvLocal: fileValues, dotEnv: fileValues });

    expect(settings.NEPTUNE_NOTEBOOK).toBe(false);
    expect(settings.LOG_STYLE).toBe("default");
  });

  it("reads HOST from every source, the environment first, then .env.local, config.json, and .env", () => {
    expect(load({ dotEnv: { HOST: "dotenv.example.com" } }).HOST).toBe(
      "dotenv.example.com",
    );
    expect(
      load({
        configJson: { HOST: "config.example.com" },
        dotEnv: { HOST: "dotenv.example.com" },
      }).HOST,
    ).toBe("config.example.com");
    expect(
      load({
        dotEnvLocal: { HOST: "local.example.com" },
        configJson: { HOST: "config.example.com" },
      }).HOST,
    ).toBe("local.example.com");
    expect(
      load({
        environment: { HOST: "env.example.com" },
        dotEnvLocal: { HOST: "local.example.com" },
        configJson: { HOST: "config.example.com" },
        dotEnv: { HOST: "dotenv.example.com" },
      }).HOST,
    ).toBe("env.example.com");
  });

  it("leaves HOST unset when no source sets it, or when it's empty", () => {
    expect(load({}).HOST).toBeUndefined();
    expect(load({ environment: { HOST: "" } }).HOST).toBeUndefined();
  });

  it("reads HOST from the environment", () => {
    expect(fromEnvironment({ HOST: "my-server" }).HOST).toBe("my-server");
  });

  describe("the Neptune Notebook preset", () => {
    // `-e NEPTUNE_NOTEBOOK=` arrives set but empty.
    it.for(["", "false", "TRUE", "True", "1", "yes", "on", " true"])(
      "doesn't apply for NEPTUNE_NOTEBOOK=%j",
      value => {
        const settings = load(
          { environment: { NEPTUNE_NOTEBOOK: value } },
          { useImageDefaults: true },
        );

        expect(settings.NEPTUNE_NOTEBOOK).toBe(false);
        expect(settings.PROXY_SERVER_HTTPS_CONNECTION).toBe(true);
        expect(settings.PROXY_SERVER_PORT).toBeUndefined();
        expect(settings.LOG_STYLE).toBe("default");
      },
    );

    it("serves HTTP on port 9250 with CloudWatch logs, even with the image defaults", () => {
      const settings = load(
        { environment: { NEPTUNE_NOTEBOOK: "true" } },
        { useImageDefaults: true },
      );

      expect(settings.NEPTUNE_NOTEBOOK).toBe(true);
      expect(settings.PROXY_SERVER_HTTPS_CONNECTION).toBe(false);
      expect(settings.PROXY_SERVER_PORT).toBe(9250);
      expect(settings.PROXY_SERVER_HTTP_PORT).toBeUndefined();
      expect(settings.LOG_STYLE).toBe("cloudwatch");
    });

    it("keeps a LOG_STYLE that .env sets", () => {
      expect(
        load({
          environment: { NEPTUNE_NOTEBOOK: "true" },
          dotEnv: { LOG_STYLE: "default" },
        }).LOG_STYLE,
      ).toBe("default");
    });

    it("keeps a PROXY_SERVER_PORT that .env sets", () => {
      expect(
        load({
          environment: { NEPTUNE_NOTEBOOK: "true" },
          dotEnv: { PROXY_SERVER_PORT: "8081" },
        }).PROXY_SERVER_PORT,
      ).toBe(8081);
    });

    const notebook = { NEPTUNE_NOTEBOOK: "true" };
    const httpPort = { PROXY_SERVER_HTTP_PORT: "8080" };

    it.for([
      ["the environment", { environment: { ...notebook, ...httpPort } }],
      [".env.local", { environment: notebook, dotEnvLocal: httpPort }],
      [".env", { environment: notebook, dotEnv: httpPort }],
    ] as const)(
      "leaves the port to a PROXY_SERVER_HTTP_PORT in %s",
      ([, sources]) => {
        const settings = load(sources);

        expect(settings.PROXY_SERVER_PORT).toBeUndefined();
        expect(settings.PROXY_SERVER_HTTP_PORT).toBe(8080);
      },
    );

    it("starts with HTTPS false from a source", () => {
      const settings = fromEnvironment({
        NEPTUNE_NOTEBOOK: "true",
        PROXY_SERVER_HTTPS_CONNECTION: "false",
      });

      expect(settings.NEPTUNE_NOTEBOOK).toBe(true);
      expect(settings.PROXY_SERVER_HTTPS_CONNECTION).toBe(false);
    });

    it.for([
      [
        "the environment",
        { environment: { ...notebook, PROXY_SERVER_HTTPS_CONNECTION: "true" } },
      ],
      [
        "the environment",
        { environment: { ...notebook, PROXY_SERVER_HTTPS_CONNECTION: "TRUE" } },
      ],
      [
        ".env.local",
        {
          environment: notebook,
          dotEnvLocal: { PROXY_SERVER_HTTPS_CONNECTION: "true" },
        },
      ],
      [
        "config.json",
        {
          environment: notebook,
          configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
        },
      ],
      [
        ".env",
        {
          environment: notebook,
          dotEnv: { PROXY_SERVER_HTTPS_CONNECTION: "true" },
        },
      ],
    ] as const)(
      "stops startup when HTTPS is true in %s, naming it",
      ([place, sources]) => {
        const error = catchError(() => load(sources));

        expect(error).toBeInstanceOf(StartupError);
        expect(error.message).toBe(conflictMessage(place));
      },
    );
  });

  it("allows HTTPS without the preset", () => {
    const settings = fromEnvironment({
      NEPTUNE_NOTEBOOK: "false",
      PROXY_SERVER_HTTPS_CONNECTION: "true",
    });

    expect(settings.NEPTUNE_NOTEBOOK).toBe(false);
    expect(settings.PROXY_SERVER_HTTPS_CONNECTION).toBe(true);
  });

  it("parses provided values", () => {
    const settings = fromEnvironment({
      HOST: "my-server",
      PROXY_SERVER_HTTP_PORT: "8080",
      LOG_LEVEL: "error",
    });

    expect(settings.HOST).toBe("my-server");
    expect(settings.PROXY_SERVER_HTTP_PORT).toBe(8080);
    expect(settings.LOG_LEVEL).toBe("error");
  });

  it("overrides all defaults", () => {
    const settings = fromEnvironment({
      HOST: "my-server.example.com",
      PROXY_SERVER_LISTEN_ADDRESS: "192.0.2.10",
      PROXY_SERVER_HTTPS_CONNECTION: "true",
      PROXY_SERVER_HTTPS_PORT: "8443",
      PROXY_SERVER_HTTP_PORT: "8080",
      LOG_LEVEL: "error",
      LOG_STYLE: "cloudwatch",
    });

    expect(settings.HOST).toBe("my-server.example.com");
    expect(settings.PROXY_SERVER_LISTEN_ADDRESS).toBe("192.0.2.10");
    expect(settings.PROXY_SERVER_HTTPS_CONNECTION).toBe(true);
    expect(settings.PROXY_SERVER_HTTPS_PORT).toBe(8443);
    expect(settings.PROXY_SERVER_HTTP_PORT).toBe(8080);
    expect(settings.LOG_LEVEL).toBe("error");
    expect(settings.LOG_STYLE).toBe("cloudwatch");
  });

  it("reads every server setting from .env", () => {
    const settings = load({
      dotEnv: {
        PROXY_SERVER_LISTEN_ADDRESS: "::",
        PROXY_SERVER_HTTPS_CONNECTION: "false",
        PROXY_SERVER_PORT: "8443",
        PROXY_SERVER_HTTPS_PORT: "9443",
        PROXY_SERVER_HTTP_PORT: "9080",
        LOG_LEVEL: "debug",
        LOG_STYLE: "cloudwatch",
        PROXY_SERVER_CORS_ORIGIN: "https://app.example.com",
        PROXY_SERVER_ALLOWED_DB_ORIGINS: "https://db.example.com:8182",
      },
    });

    expect(settings).toStrictEqual({
      HOST: undefined,
      NEPTUNE_NOTEBOOK: false,
      PROXY_SERVER_LISTEN_ADDRESS: "::",
      PROXY_SERVER_HTTPS_CONNECTION: false,
      PROXY_SERVER_PORT: 8443,
      PROXY_SERVER_HTTPS_PORT: 9443,
      PROXY_SERVER_HTTP_PORT: 9080,
      LOG_LEVEL: "debug",
      LOG_STYLE: "cloudwatch",
      PROXY_SERVER_CORS_ORIGIN: ["https://app.example.com"],
      PROXY_SERVER_ALLOWED_DB_ORIGINS: new Set(["https://db.example.com:8182"]),
    });
  });

  it("coerces port strings to numbers", () => {
    const settings = fromEnvironment({
      PROXY_SERVER_HTTP_PORT: "3000",
      PROXY_SERVER_HTTPS_PORT: "3443",
    });

    expect(settings.PROXY_SERVER_HTTP_PORT).toBe(3000);
    expect(settings.PROXY_SERVER_HTTPS_PORT).toBe(3443);
  });

  it("parses PROXY_SERVER_PORT", () => {
    expect(
      fromEnvironment({ PROXY_SERVER_PORT: "9250" }).PROXY_SERVER_PORT,
    ).toBe(9250);
  });

  it("ignores unknown variables", () => {
    const settings = fromEnvironment({
      HOST: "my-server",
      SOME_OTHER_VAR: "ignored",
    });

    expect(settings.HOST).toBe("my-server");
    expect(settings).not.toHaveProperty("SOME_OTHER_VAR");
  });

  describe("values it can't use", () => {
    it("stops on an invalid PROXY_SERVER_HTTPS_CONNECTION", () => {
      expect(refusalOf({ PROXY_SERVER_HTTPS_CONNECTION: "yes" })).toBe(
        refusal(
          'PROXY_SERVER_HTTPS_CONNECTION must be "true" or "false", in any letter case.',
        ),
      );
    });

    // "tcp://…" is the value a Kubernetes Service named proxy-server injects.
    it.for(["", "abc", "0", "65536", "80.5", "-1", "tcp://10.43.0.5:80"])(
      "stops on PROXY_SERVER_PORT=%j",
      value => {
        expect(refusalOf({ PROXY_SERVER_PORT: value })).toBe(
          refusal("PROXY_SERVER_PORT must be a port number from 1 to 65535."),
        );
      },
    );

    it.for(["PROXY_SERVER_HTTPS_PORT", "PROXY_SERVER_HTTP_PORT"])(
      "stops on a %s that isn't a number",
      name => {
        expect(refusalOf({ [name]: "abc" })).toBe(
          refusal(`${name} must be a number.`),
        );
      },
    );

    it("stops on an invalid LOG_LEVEL", () => {
      expect(refusalOf({ LOG_LEVEL: "verbose" })).toBe(
        refusal(
          'LOG_LEVEL must be "fatal", "error", "warn", "info", "debug", "trace", or "silent".',
        ),
      );
    });

    it("stops on an invalid LOG_STYLE", () => {
      expect(refusalOf({ LOG_STYLE: "json" })).toBe(
        refusal('LOG_STYLE must be "cloudwatch" or "default".'),
      );
    });

    it.for([
      "my-app.example.com",
      "*",
      "https://example.com,",
      "ftp://files.example.com",
      "http:app.example.com",
    ])("stops on PROXY_SERVER_CORS_ORIGIN=%j", value => {
      expect(refusalOf({ PROXY_SERVER_CORS_ORIGIN: value })).toBe(
        refusal(
          "PROXY_SERVER_CORS_ORIGIN must be HTTP or HTTPS URLs separated by commas, such as https://example.com.",
        ),
      );
    });
  });

  describe("PROXY_SERVER_CORS_ORIGIN", () => {
    it("parses one origin", () => {
      expect(
        fromEnvironment({
          PROXY_SERVER_CORS_ORIGIN: "https://my-app.example.com",
        }).PROXY_SERVER_CORS_ORIGIN,
      ).toStrictEqual(["https://my-app.example.com"]);
    });

    it.for([
      "http://localhost:5173",
      "http://127.0.0.1:8080",
      "http://[::1]:3000",
    ])("accepts the localhost or IP address origin %s", value => {
      expect(
        fromEnvironment({ PROXY_SERVER_CORS_ORIGIN: value })
          .PROXY_SERVER_CORS_ORIGIN,
      ).toStrictEqual([value]);
    });

    it("parses comma-separated origins", () => {
      expect(
        fromEnvironment({
          PROXY_SERVER_CORS_ORIGIN:
            "https://app-a.example.com,https://app-b.example.com",
        }).PROXY_SERVER_CORS_ORIGIN,
      ).toStrictEqual([
        "https://app-a.example.com",
        "https://app-b.example.com",
      ]);
    });

    it("trims whitespace around comma-separated origins", () => {
      expect(
        fromEnvironment({
          PROXY_SERVER_CORS_ORIGIN:
            "https://app-a.example.com , https://app-b.example.com",
        }).PROXY_SERVER_CORS_ORIGIN,
      ).toStrictEqual([
        "https://app-a.example.com",
        "https://app-b.example.com",
      ]);
    });

    it("is undefined when not provided", () => {
      expect(fromEnvironment({}).PROXY_SERVER_CORS_ORIGIN).toBeUndefined();
    });

    it("treats an empty value as unset", () => {
      expect(
        fromEnvironment({ PROXY_SERVER_CORS_ORIGIN: "" })
          .PROXY_SERVER_CORS_ORIGIN,
      ).toBeUndefined();
    });

    it("strips a trailing slash", () => {
      expect(
        fromEnvironment({
          PROXY_SERVER_CORS_ORIGIN: "https://my-app.example.com/",
        }).PROXY_SERVER_CORS_ORIGIN,
      ).toStrictEqual(["https://my-app.example.com"]);
    });

    it("strips a path", () => {
      expect(
        fromEnvironment({
          PROXY_SERVER_CORS_ORIGIN: "https://my-app.example.com/app",
        }).PROXY_SERVER_CORS_ORIGIN,
      ).toStrictEqual(["https://my-app.example.com"]);
    });

    it.for(["https://user:pass@app.example", "https://user@app.example"])(
      "stops on the entry %s, which holds an @",
      value => {
        expect(refusalOf({ PROXY_SERVER_CORS_ORIGIN: value })).toBe(
          refusal(atEntryProblem("PROXY_SERVER_CORS_ORIGIN")),
        );
      },
    );

    it.for(atEntries)(
      "stops on %j, an entry with an @ after the scheme",
      value => {
        expect(refusalOf({ PROXY_SERVER_CORS_ORIGIN: value })).toBe(
          refusal(atEntryProblem("PROXY_SERVER_CORS_ORIGIN")),
        );
      },
    );

    it("names .env when the entry with an @ is set there", () => {
      const error = catchError(() =>
        load({
          dotEnv: {
            PROXY_SERVER_CORS_ORIGIN: "https://ops:4321?x@db.example.com",
          },
        }),
      );

      expect(error).toBeInstanceOf(StartupError);
      expect(error.message).toBe(
        refusal(atEntryProblem("PROXY_SERVER_CORS_ORIGIN"), ".env"),
      );
    });
  });

  describe("PROXY_SERVER_LISTEN_ADDRESS", () => {
    it.for(["127.0.0.1", "0.0.0.0", "192.0.2.10", "::", "::1", "2001:db8::10"])(
      "accepts the IP literal %s",
      address => {
        expect(
          fromEnvironment({ PROXY_SERVER_LISTEN_ADDRESS: address })
            .PROXY_SERVER_LISTEN_ADDRESS,
        ).toBe(address);
      },
    );

    it.for([
      "",
      "localhost",
      "graph-explorer.example.com",
      "[::1]",
      "127.0.0.1:8080",
    ])("stops on %j, naming the setting", value => {
      expect(refusalOf({ PROXY_SERVER_LISTEN_ADDRESS: value })).toBe(
        refusal(
          "PROXY_SERVER_LISTEN_ADDRESS must be an IP address such as 127.0.0.1 or ::. An empty value and a hostname are not accepted. Remove the setting to use the default.",
        ),
      );
    });
  });

  describe("PROXY_SERVER_ALLOWED_DB_ORIGINS", () => {
    it("is undefined when not provided", () => {
      expect(
        fromEnvironment({}).PROXY_SERVER_ALLOWED_DB_ORIGINS,
      ).toBeUndefined();
    });

    it("treats an empty value as unset", () => {
      expect(
        fromEnvironment({ PROXY_SERVER_ALLOWED_DB_ORIGINS: "" })
          .PROXY_SERVER_ALLOWED_DB_ORIGINS,
      ).toBeUndefined();
    });

    it("parses one origin into a Set", () => {
      expect(
        fromEnvironment({
          PROXY_SERVER_ALLOWED_DB_ORIGINS: "https://neptune:8182",
        }).PROXY_SERVER_ALLOWED_DB_ORIGINS,
      ).toStrictEqual(new Set(["https://neptune:8182"]));
    });

    it("parses comma-separated origins into a Set", () => {
      expect(
        fromEnvironment({
          PROXY_SERVER_ALLOWED_DB_ORIGINS:
            "https://neptune:8182,https://other-db:8182",
        }).PROXY_SERVER_ALLOWED_DB_ORIGINS,
      ).toStrictEqual(
        new Set(["https://neptune:8182", "https://other-db:8182"]),
      );
    });

    it("trims whitespace around values", () => {
      expect(
        fromEnvironment({
          PROXY_SERVER_ALLOWED_DB_ORIGINS:
            " https://neptune:8182 , https://other:8182 ",
        }).PROXY_SERVER_ALLOWED_DB_ORIGINS,
      ).toStrictEqual(new Set(["https://neptune:8182", "https://other:8182"]));
    });

    it("accepts a trailing slash as no path", () => {
      expect(
        fromEnvironment({
          PROXY_SERVER_ALLOWED_DB_ORIGINS: "https://neptune:8182/",
        }).PROXY_SERVER_ALLOWED_DB_ORIGINS,
      ).toStrictEqual(new Set(["https://neptune:8182"]));
    });

    it("normalizes case to lowercase", () => {
      expect(
        fromEnvironment({
          PROXY_SERVER_ALLOWED_DB_ORIGINS: "HTTPS://Neptune:8182",
        }).PROXY_SERVER_ALLOWED_DB_ORIGINS,
      ).toStrictEqual(new Set(["https://neptune:8182"]));
    });

    it("deduplicates entries", () => {
      expect(
        fromEnvironment({
          PROXY_SERVER_ALLOWED_DB_ORIGINS:
            "https://neptune:8182,https://neptune:8182",
        }).PROXY_SERVER_ALLOWED_DB_ORIGINS,
      ).toStrictEqual(new Set(["https://neptune:8182"]));
    });

    it.for([
      "not-a-url",
      "https://neptune:8182,",
      "ftp://files.example.com",
      "http:neptune:8182",
    ])("stops on %j", value => {
      expect(refusalOf({ PROXY_SERVER_ALLOWED_DB_ORIGINS: value })).toBe(
        refusal(
          "PROXY_SERVER_ALLOWED_DB_ORIGINS must be HTTP or HTTPS URLs separated by commas, such as https://neptune:8182.",
        ),
      );
    });

    it("stops on a value with a path", () => {
      expect(
        refusalOf({
          PROXY_SERVER_ALLOWED_DB_ORIGINS: "https://neptune:8182/some/path",
        }),
      ).toBe(
        refusal(
          "PROXY_SERVER_ALLOWED_DB_ORIGINS must be origins only, such as https://neptune:8182, without a path.",
        ),
      );
    });

    it.for(["https://user:pass@app.example", "https://user@app.example"])(
      "stops on the entry %s, which holds an @",
      value => {
        expect(refusalOf({ PROXY_SERVER_ALLOWED_DB_ORIGINS: value })).toBe(
          refusal(atEntryProblem("PROXY_SERVER_ALLOWED_DB_ORIGINS")),
        );
      },
    );

    it.for(atEntriesWithQueryOrFragment)(
      "stops on %j, an entry with an @ in the query or fragment",
      value => {
        expect(refusalOf({ PROXY_SERVER_ALLOWED_DB_ORIGINS: value })).toBe(
          refusal(atEntryProblem("PROXY_SERVER_ALLOWED_DB_ORIGINS")),
        );
      },
    );

    it.for([...atEntriesWithPath, "https://neptune:8182/a@b"])(
      "stops on %j as an entry with a path",
      value => {
        expect(refusalOf({ PROXY_SERVER_ALLOWED_DB_ORIGINS: value })).toBe(
          refusal(
            "PROXY_SERVER_ALLOWED_DB_ORIGINS must be origins only, such as https://neptune:8182, without a path.",
          ),
        );
      },
    );

    it("names .env when the entry with an @ is set there", () => {
      const error = catchError(() =>
        load({
          dotEnv: {
            PROXY_SERVER_ALLOWED_DB_ORIGINS:
              "https://ops:4321?x@db.example.com",
          },
        }),
      );

      expect(error).toBeInstanceOf(StartupError);
      expect(error.message).toBe(
        refusal(atEntryProblem("PROXY_SERVER_ALLOWED_DB_ORIGINS"), ".env"),
      );
    });
  });
});

describe("ignoredNotebookWarnings", () => {
  it("warns about a NEPTUNE_NOTEBOOK in .env.local or .env", () => {
    expect(
      ignoredNotebookWarnings(
        createStartupSources({
          dotEnvLocal: { NEPTUNE_NOTEBOOK: "true" },
          dotEnv: { NEPTUNE_NOTEBOOK: "true" },
        }),
      ),
    ).toStrictEqual([
      "NEPTUNE_NOTEBOOK in .env.local is ignored. Set NEPTUNE_NOTEBOOK in the environment instead, such as --env NEPTUNE_NOTEBOOK=true with docker run.",
      "NEPTUNE_NOTEBOOK in .env is ignored. Set NEPTUNE_NOTEBOOK in the environment instead, such as --env NEPTUNE_NOTEBOOK=true with docker run.",
    ]);
  });

  it("gives no warning when NEPTUNE_NOTEBOOK is only in the environment", () => {
    expect(
      ignoredNotebookWarnings(
        createStartupSources({ environment: { NEPTUNE_NOTEBOOK: "true" } }),
      ),
    ).toStrictEqual([]);
  });

  it("gives no warning for NEPTUNE_NOTEBOOK=true in .env when the environment sets it too", () => {
    expect(
      ignoredNotebookWarnings(
        createStartupSources({
          environment: { NEPTUNE_NOTEBOOK: "true" },
          dotEnv: { NEPTUNE_NOTEBOOK: "true" },
        }),
      ),
    ).toStrictEqual([]);
  });

  it("warns about NEPTUNE_NOTEBOOK=true in .env when the environment sets it to false", () => {
    expect(
      ignoredNotebookWarnings(
        createStartupSources({
          environment: { NEPTUNE_NOTEBOOK: "false" },
          dotEnv: { NEPTUNE_NOTEBOOK: "true" },
        }),
      ),
    ).toStrictEqual([
      "NEPTUNE_NOTEBOOK in .env is ignored. Set NEPTUNE_NOTEBOOK in the environment instead, such as --env NEPTUNE_NOTEBOOK=true with docker run.",
    ]);
  });

  it.for(["false", "TRUE", ""])(
    "gives no warning for NEPTUNE_NOTEBOOK=%s in .env, which would change nothing",
    value => {
      expect(
        ignoredNotebookWarnings(
          createStartupSources({ dotEnv: { NEPTUNE_NOTEBOOK: value } }),
        ),
      ).toStrictEqual([]);
    },
  );
});

describe("setting origins", () => {
  function originsOf(
    sources: Partial<StartupSources> = {},
    { useImageDefaults = false }: { useImageDefaults?: boolean } = {},
  ) {
    return loadServerSettings(createStartupSources(sources), {
      useImageDefaults,
    }).origins;
  }

  it("marks every setting unset when no source sets anything", () => {
    expect(originsOf()).toStrictEqual({
      NEPTUNE_NOTEBOOK: "unset",
      HOST: "unset",
      PROXY_SERVER_LISTEN_ADDRESS: "unset",
      PROXY_SERVER_HTTPS_CONNECTION: "unset",
      PROXY_SERVER_PORT: "unset",
      PROXY_SERVER_HTTPS_PORT: "unset",
      PROXY_SERVER_HTTP_PORT: "unset",
      LOG_LEVEL: "unset",
      LOG_STYLE: "unset",
      PROXY_SERVER_CORS_ORIGIN: "unset",
      PROXY_SERVER_ALLOWED_DB_ORIGINS: "unset",
    });
  });

  it("takes HTTPS and the listen address from the image defaults in the image", () => {
    const origins = originsOf({}, { useImageDefaults: true });

    expect({
      PROXY_SERVER_LISTEN_ADDRESS: origins.PROXY_SERVER_LISTEN_ADDRESS,
      PROXY_SERVER_HTTPS_CONNECTION: origins.PROXY_SERVER_HTTPS_CONNECTION,
    }).toStrictEqual({
      PROXY_SERVER_LISTEN_ADDRESS: "image defaults",
      PROXY_SERVER_HTTPS_CONNECTION: "image defaults",
    });
  });

  it("takes the listen address from .env over the image defaults", () => {
    expect(
      originsOf(
        { dotEnv: { PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1" } },
        { useImageDefaults: true },
      ).PROXY_SERVER_LISTEN_ADDRESS,
    ).toBe(".env");
  });

  it("takes HTTPS, the port, and the log style from the notebook preset", () => {
    const origins = originsOf({ environment: { NEPTUNE_NOTEBOOK: "true" } });

    expect({
      NEPTUNE_NOTEBOOK: origins.NEPTUNE_NOTEBOOK,
      PROXY_SERVER_HTTPS_CONNECTION: origins.PROXY_SERVER_HTTPS_CONNECTION,
      PROXY_SERVER_PORT: origins.PROXY_SERVER_PORT,
      LOG_STYLE: origins.LOG_STYLE,
    }).toStrictEqual({
      NEPTUNE_NOTEBOOK: "environment",
      PROXY_SERVER_HTTPS_CONNECTION: "notebook preset",
      PROXY_SERVER_PORT: "notebook preset",
      LOG_STYLE: "notebook preset",
    });
  });

  it("takes the port and the log style from the environment over the notebook preset", () => {
    const origins = originsOf({
      environment: {
        NEPTUNE_NOTEBOOK: "true",
        PROXY_SERVER_PORT: "9000",
        LOG_STYLE: "default",
      },
    });

    expect({
      PROXY_SERVER_PORT: origins.PROXY_SERVER_PORT,
      LOG_STYLE: origins.LOG_STYLE,
    }).toStrictEqual({
      PROXY_SERVER_PORT: "environment",
      LOG_STYLE: "environment",
    });
  });

  it("leaves the port unset under the notebook preset when PROXY_SERVER_HTTP_PORT is set", () => {
    const origins = originsOf({
      environment: { NEPTUNE_NOTEBOOK: "true", PROXY_SERVER_HTTP_PORT: "8080" },
    });

    expect({
      PROXY_SERVER_PORT: origins.PROXY_SERVER_PORT,
      PROXY_SERVER_HTTP_PORT: origins.PROXY_SERVER_HTTP_PORT,
    }).toStrictEqual({
      PROXY_SERVER_PORT: "unset",
      PROXY_SERVER_HTTP_PORT: "environment",
    });
  });

  it("takes HOST from the environment", () => {
    expect(originsOf({ environment: { HOST: "graph.example.com" } }).HOST).toBe(
      "environment",
    );
  });

  it("takes HOST from .env when only .env sets it", () => {
    expect(originsOf({ dotEnv: { HOST: "graph.example.com" } }).HOST).toBe(
      ".env",
    );
  });

  it("names .env for a setting only .env sets", () => {
    expect(originsOf({ dotEnv: { LOG_LEVEL: "debug" } }).LOG_LEVEL).toBe(
      ".env",
    );
  });

  it("names config.json over the image defaults", () => {
    expect(
      originsOf(
        { configJson: { PROXY_SERVER_HTTPS_CONNECTION: false } },
        { useImageDefaults: true },
      ).PROXY_SERVER_HTTPS_CONNECTION,
    ).toBe("config.json");
  });
});
