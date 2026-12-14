import { describe, expect, it } from "vite-plus/test";

import type { StartupSources } from "./startup-settings.ts";

import { parseConfigJson } from "./config-json.ts";
import {
  type DefaultConnectionSettings,
  loadDefaultConnection,
  resolveDefaultConnection,
} from "./default-connection.ts";
import { StartupError } from "./startup-error.ts";
import {
  catchError,
  createStartupSources,
  defaultConnectionUrlOf,
} from "./testing.ts";

type Row = {
  name: string;
  settings: Partial<DefaultConnectionSettings>;
  /** The Default Connection the text parses to, or `undefined` when no connection is configured. */
  expected: Record<string, unknown> | undefined;
};

const dbUrl = "https://db:8182";
const db = defaultConnectionUrlOf(dbUrl);

const rowGroups: Record<string, Row[]> = {
  "Default Connection rendering": [
    {
      name: "creates a Default Connection when GRAPH_CONNECTION_URL is set",
      settings: {
        GRAPH_CONNECTION_URL: db,
        GRAPH_TYPE: "gremlin",
        IAM: false,
        AWS_REGION: "eu-west-1",
      },
      expected: {
        GRAPH_EXP_CONNECTION_URL: dbUrl,
        GRAPH_EXP_GRAPH_TYPE: "gremlin",
        GRAPH_EXP_SERVICE_TYPE: "neptune-db",
        GRAPH_EXP_IAM: false,
        GRAPH_EXP_AWS_REGION: "eu-west-1",
        GRAPH_EXP_USING_PROXY_SERVER: true,
      },
    },
    {
      name: "creates no Default Connection without GRAPH_CONNECTION_URL",
      settings: { GRAPH_TYPE: "gremlin" },
      expected: undefined,
    },
    {
      name: "defaults SERVICE_TYPE to neptune-db and IAM to false",
      settings: { GRAPH_CONNECTION_URL: db },
      expected: {
        GRAPH_EXP_CONNECTION_URL: dbUrl,
        GRAPH_EXP_SERVICE_TYPE: "neptune-db",
        GRAPH_EXP_IAM: false,
        GRAPH_EXP_AWS_REGION: "",
        GRAPH_EXP_USING_PROXY_SERVER: true,
      },
    },
    {
      name: "contains exactly the expected values when all values are provided",
      settings: {
        GRAPH_CONNECTION_URL: db,
        SERVICE_TYPE: "neptune-db",
        GRAPH_TYPE: "gremlin",
        IAM: true,
        AWS_REGION: "us-east-1",
      },
      expected: {
        GRAPH_EXP_CONNECTION_URL: dbUrl,
        GRAPH_EXP_GRAPH_TYPE: "gremlin",
        GRAPH_EXP_SERVICE_TYPE: "neptune-db",
        GRAPH_EXP_IAM: true,
        GRAPH_EXP_AWS_REGION: "us-east-1",
        GRAPH_EXP_USING_PROXY_SERVER: true,
      },
    },
  ],

  /**
   * BACKWARD COMPATIBILITY — LEGACY DEPLOYMENT INPUT
   *
   * Older deployments, and the SageMaker lifecycle script still in use today,
   * set `PUBLIC_OR_PROXY_ENDPOINT` and `USING_PROXY_SERVER` instead of the
   * current `GRAPH_CONNECTION_URL`. The Default Connection must keep
   * resolving those variables into `GRAPH_EXP_CONNECTION_URL` and
   * `GRAPH_EXP_USING_PROXY_SERVER`, whether they arrive alone, together with
   * the current variable, or via `config.json`, and must never carry
   * `PUBLIC_OR_PROXY_ENDPOINT` into the Default Connection. A connection that
   * resolves to direct stays a direct connection.
   *
   * DO NOT delete or weaken these tests without confirming that no deployment
   * still in the wild sets these legacy environment variables instead of
   * `GRAPH_CONNECTION_URL`.
   */
  "backward compatibility: legacy PUBLIC_OR_PROXY_ENDPOINT / USING_PROXY_SERVER resolution":
    [
      {
        name: "resolves to GRAPH_CONNECTION_URL when USING_PROXY_SERVER=true",
        settings: {
          USING_PROXY_SERVER: true,
          GRAPH_CONNECTION_URL: defaultConnectionUrlOf("https://proxied:8182"),
          PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf(
            "https://ignored:9250",
          ),
        },
        expected: {
          GRAPH_EXP_CONNECTION_URL: "https://proxied:8182",
          GRAPH_EXP_SERVICE_TYPE: "neptune-db",
          GRAPH_EXP_IAM: false,
          GRAPH_EXP_AWS_REGION: "",
          GRAPH_EXP_USING_PROXY_SERVER: true,
        },
      },
      {
        // The variables install-graph-explorer-lc.sh passes to `docker run`.
        name: "resolves to a proxied IAM GRAPH_CONNECTION_URL for the SageMaker lifecycle script's environment",
        settings: {
          PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf(
            "https://notebook.sagemaker.aws/proxy/9250",
          ),
          GRAPH_CONNECTION_URL: defaultConnectionUrlOf(
            "https://neptune-cluster:8182",
          ),
          USING_PROXY_SERVER: true,
          IAM: true,
          AWS_REGION: "us-west-2",
          SERVICE_TYPE: "neptune-db",
        },
        expected: {
          GRAPH_EXP_CONNECTION_URL: "https://neptune-cluster:8182",
          GRAPH_EXP_SERVICE_TYPE: "neptune-db",
          GRAPH_EXP_IAM: true,
          GRAPH_EXP_AWS_REGION: "us-west-2",
          GRAPH_EXP_USING_PROXY_SERVER: true,
        },
      },
      {
        name: "resolves to a direct PUBLIC_OR_PROXY_ENDPOINT when USING_PROXY_SERVER=false and GRAPH_CONNECTION_URL is unset",
        settings: {
          USING_PROXY_SERVER: false,
          PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf(
            "https://public:9250",
          ),
        },
        expected: {
          GRAPH_EXP_CONNECTION_URL: "https://public:9250",
          GRAPH_EXP_USING_PROXY_SERVER: false,
        },
      },
      {
        name: "resolves to a direct GRAPH_CONNECTION_URL when USING_PROXY_SERVER=false and PUBLIC_OR_PROXY_ENDPOINT is unset",
        settings: { USING_PROXY_SERVER: false, GRAPH_CONNECTION_URL: db },
        expected: {
          GRAPH_EXP_CONNECTION_URL: dbUrl,
          GRAPH_EXP_USING_PROXY_SERVER: false,
        },
      },
      {
        name: "resolves to a direct PUBLIC_OR_PROXY_ENDPOINT when USING_PROXY_SERVER=false and both URLs are set",
        settings: {
          USING_PROXY_SERVER: false,
          PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf(
            "https://public:9250",
          ),
          GRAPH_CONNECTION_URL: db,
          IAM: true,
          AWS_REGION: "us-east-1",
          SERVICE_TYPE: "neptune-db",
        },
        expected: {
          GRAPH_EXP_CONNECTION_URL: "https://public:9250",
          GRAPH_EXP_USING_PROXY_SERVER: false,
        },
      },
      {
        name: "keeps the openCypher query language on a direct neptune-graph connection",
        settings: {
          USING_PROXY_SERVER: false,
          PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf(
            "https://public:9250",
          ),
          SERVICE_TYPE: "neptune-graph",
        },
        expected: {
          GRAPH_EXP_CONNECTION_URL: "https://public:9250",
          GRAPH_EXP_GRAPH_TYPE: "openCypher",
          GRAPH_EXP_USING_PROXY_SERVER: false,
        },
      },
      {
        name: "resolves to a proxied GRAPH_CONNECTION_URL when USING_PROXY_SERVER is unset and only GRAPH_CONNECTION_URL is set",
        settings: { GRAPH_CONNECTION_URL: db },
        expected: {
          GRAPH_EXP_CONNECTION_URL: dbUrl,
          GRAPH_EXP_SERVICE_TYPE: "neptune-db",
          GRAPH_EXP_IAM: false,
          GRAPH_EXP_AWS_REGION: "",
          GRAPH_EXP_USING_PROXY_SERVER: true,
        },
      },
      {
        // Earlier versions treated an unset USING_PROXY_SERVER as false, so a
        // deployment that sets both URLs keeps its direct Default Connection.
        name: "resolves to a direct PUBLIC_OR_PROXY_ENDPOINT when USING_PROXY_SERVER is unset and both URLs are set",
        settings: {
          GRAPH_CONNECTION_URL: db,
          PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf(
            "https://public:9250",
          ),
        },
        expected: {
          GRAPH_EXP_CONNECTION_URL: "https://public:9250",
          GRAPH_EXP_USING_PROXY_SERVER: false,
        },
      },
      {
        name: "resolves to a direct PUBLIC_OR_PROXY_ENDPOINT when both USING_PROXY_SERVER and GRAPH_CONNECTION_URL are unset",
        settings: {
          PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf(
            "https://public:9250",
          ),
        },
        expected: {
          GRAPH_EXP_CONNECTION_URL: "https://public:9250",
          GRAPH_EXP_USING_PROXY_SERVER: false,
        },
      },
      {
        name: "creates no Default Connection when USING_PROXY_SERVER=true and GRAPH_CONNECTION_URL is unset",
        settings: {
          USING_PROXY_SERVER: true,
          PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf(
            "https://public:9250",
          ),
        },
        expected: undefined,
      },
      {
        name: "resolves to a direct PUBLIC_OR_PROXY_ENDPOINT, without IAM, for config.json's boolean USING_PROXY_SERVER false",
        settings: {
          GRAPH_CONNECTION_URL: db,
          PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf(
            "https://public:8182",
          ),
          USING_PROXY_SERVER: false,
          IAM: true,
        },
        expected: {
          GRAPH_EXP_CONNECTION_URL: "https://public:8182",
          GRAPH_EXP_USING_PROXY_SERVER: false,
        },
      },
      {
        name: "resolves to a proxied, signed GRAPH_CONNECTION_URL for config.json's boolean USING_PROXY_SERVER true",
        settings: {
          GRAPH_CONNECTION_URL: db,
          PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf(
            "https://public:8182",
          ),
          USING_PROXY_SERVER: true,
          IAM: true,
        },
        expected: {
          GRAPH_EXP_CONNECTION_URL: dbUrl,
          GRAPH_EXP_SERVICE_TYPE: "neptune-db",
          GRAPH_EXP_IAM: true,
          GRAPH_EXP_AWS_REGION: "",
          GRAPH_EXP_USING_PROXY_SERVER: true,
        },
      },
    ],

  "SERVICE_TYPE=neptune-graph auto-sets openCypher": [
    {
      name: "sets GRAPH_TYPE to openCypher when SERVICE_TYPE is neptune-graph",
      settings: { GRAPH_CONNECTION_URL: db, SERVICE_TYPE: "neptune-graph" },
      expected: {
        GRAPH_EXP_CONNECTION_URL: dbUrl,
        GRAPH_EXP_GRAPH_TYPE: "openCypher",
        GRAPH_EXP_SERVICE_TYPE: "neptune-graph",
        GRAPH_EXP_IAM: false,
        GRAPH_EXP_AWS_REGION: "",
        GRAPH_EXP_USING_PROXY_SERVER: true,
      },
    },
    {
      name: "does not set GRAPH_TYPE when SERVICE_TYPE is neptune-db and no GRAPH_TYPE is given",
      settings: { GRAPH_CONNECTION_URL: db, SERVICE_TYPE: "neptune-db" },
      expected: {
        GRAPH_EXP_CONNECTION_URL: dbUrl,
        GRAPH_EXP_SERVICE_TYPE: "neptune-db",
        GRAPH_EXP_IAM: false,
        GRAPH_EXP_AWS_REGION: "",
        GRAPH_EXP_USING_PROXY_SERVER: true,
      },
    },
    {
      name: "takes an explicit GRAPH_TYPE over the neptune-graph auto-detection",
      settings: {
        GRAPH_CONNECTION_URL: db,
        SERVICE_TYPE: "neptune-graph",
        GRAPH_TYPE: "sparql",
      },
      expected: {
        GRAPH_EXP_CONNECTION_URL: dbUrl,
        GRAPH_EXP_GRAPH_TYPE: "sparql",
        GRAPH_EXP_SERVICE_TYPE: "neptune-graph",
        GRAPH_EXP_IAM: false,
        GRAPH_EXP_AWS_REGION: "",
        GRAPH_EXP_USING_PROXY_SERVER: true,
      },
    },
  ],

  "default values for optional fields": [
    "http://blazegraph:9999/blazegraph/namespace/kb",
    "http://blazegraph:9999/blazegraph/namespace/kb/",
  ].map((url): Row => ({
    name: `preserves ${url.endsWith("/") ? "a trailing slash" : "the path"} in GRAPH_CONNECTION_URL`,
    settings: { GRAPH_CONNECTION_URL: defaultConnectionUrlOf(url) },
    expected: {
      GRAPH_EXP_CONNECTION_URL: url,
      GRAPH_EXP_SERVICE_TYPE: "neptune-db",
      GRAPH_EXP_IAM: false,
      GRAPH_EXP_AWS_REGION: "",
      GRAPH_EXP_USING_PROXY_SERVER: true,
    },
  })),

  // #2291: the shell never wrote these two settings.
  "fetch timeout and node expansion limit": [
    {
      name: "carries both as numbers on a proxied connection",
      settings: {
        GRAPH_CONNECTION_URL: db,
        GRAPH_EXP_FETCH_REQUEST_TIMEOUT: 60000,
        GRAPH_EXP_NODE_EXPANSION_LIMIT: 500,
      },
      expected: {
        GRAPH_EXP_CONNECTION_URL: dbUrl,
        GRAPH_EXP_SERVICE_TYPE: "neptune-db",
        GRAPH_EXP_IAM: false,
        GRAPH_EXP_AWS_REGION: "",
        GRAPH_EXP_USING_PROXY_SERVER: true,
        GRAPH_EXP_FETCH_REQUEST_TIMEOUT: 60000,
        GRAPH_EXP_NODE_EXPANSION_LIMIT: 500,
      },
    },
    {
      name: "carries both as numbers on a direct connection",
      settings: {
        PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf("https://public:9250"),
        GRAPH_EXP_FETCH_REQUEST_TIMEOUT: 60000,
        GRAPH_EXP_NODE_EXPANSION_LIMIT: 500,
      },
      expected: {
        GRAPH_EXP_CONNECTION_URL: "https://public:9250",
        GRAPH_EXP_USING_PROXY_SERVER: false,
        GRAPH_EXP_FETCH_REQUEST_TIMEOUT: 60000,
        GRAPH_EXP_NODE_EXPANSION_LIMIT: 500,
      },
    },
  ],
};

/** The resolved Default Connection's fields, rendered as JSON and parsed, or `undefined` without a connection. */
function renderParsed(settings: Partial<DefaultConnectionSettings>): unknown {
  const resolved = resolveDefaultConnection(settings);
  return resolved.kind === "connection"
    ? JSON.parse(JSON.stringify(resolved.fields))
    : undefined;
}

describe("resolveDefaultConnection", () => {
  describe.for(Object.entries(rowGroups))("%s", ([_group, groupRows]) => {
    it.for(groupRows.map(row => [row.name, row] as const))(
      "%s",
      ([_name, { settings, expected }]) => {
        expect(renderParsed(settings)).toStrictEqual(expected);
      },
    );
  });

  it("renders IAM text that isn't a flag as a string", () => {
    expect(
      renderParsed({ GRAPH_CONNECTION_URL: db, IAM: "yes" }),
    ).toMatchObject({ GRAPH_EXP_IAM: "yes" });
  });

  it("drops service type, IAM, and region from a direct connection", () => {
    expect(
      renderParsed({
        USING_PROXY_SERVER: false,
        GRAPH_CONNECTION_URL: db,
        SERVICE_TYPE: "neptune-graph",
        GRAPH_TYPE: "gremlin",
        IAM: true,
        AWS_REGION: "us-east-1",
      }),
    ).toStrictEqual({
      GRAPH_EXP_CONNECTION_URL: dbUrl,
      GRAPH_EXP_GRAPH_TYPE: "gremlin",
      GRAPH_EXP_USING_PROXY_SERVER: false,
    });
  });

  // Earlier versions wrote the legacy names to defaultConnection.json for no
  // reason. The browser reads only the GRAPH_EXP_ names.
  it("never includes the legacy variable names", () => {
    expect(
      renderParsed({
        USING_PROXY_SERVER: true,
        GRAPH_CONNECTION_URL: defaultConnectionUrlOf("https://proxied:8182"),
        PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf("https://public:9250"),
      }),
    ).not.toHaveProperty("GRAPH_EXP_PUBLIC_OR_PROXY_ENDPOINT");
  });
});

/** The Default Connection the sources make together, parsed. */
function loadParsed(given: Partial<StartupSources>): unknown {
  const loaded = loadDefaultConnection(
    createStartupSources(given),
  ).defaultConnection;
  if (loaded.kind !== "connection") {
    throw new Error(`Expected a connection, but got ${loaded.kind}`);
  }
  return JSON.parse(JSON.stringify(loaded.fields));
}

const proxied = {
  GRAPH_EXP_SERVICE_TYPE: "neptune-db",
  GRAPH_EXP_IAM: false,
  GRAPH_EXP_AWS_REGION: "",
  GRAPH_EXP_USING_PROXY_SERVER: true,
};

describe("loadDefaultConnection", () => {
  it("takes GRAPH_CONNECTION_URL from the environment over config.json", () => {
    expect(
      loadParsed({
        environment: { GRAPH_CONNECTION_URL: "https://from-environment:8182" },
        configJson: {
          GRAPH_CONNECTION_URL: defaultConnectionUrlOf(
            "https://from-config-json:8182",
          ),
        },
      }),
    ).toStrictEqual({
      GRAPH_EXP_CONNECTION_URL: "https://from-environment:8182",
      ...proxied,
    });
  });

  it("keeps GRAPH_CONNECTION_URL direct when config.json gives USING_PROXY_SERVER false", () => {
    expect(
      loadParsed({
        configJson: { GRAPH_CONNECTION_URL: db, USING_PROXY_SERVER: false },
      }),
    ).toStrictEqual({
      GRAPH_EXP_CONNECTION_URL: dbUrl,
      GRAPH_EXP_USING_PROXY_SERVER: false,
    });
  });

  it("takes GRAPH_CONNECTION_URL from config.json over .env", () => {
    expect(
      loadParsed({
        configJson: {
          GRAPH_CONNECTION_URL: defaultConnectionUrlOf(
            "https://from-config-json:8182",
          ),
        },
        dotEnv: { GRAPH_CONNECTION_URL: "https://from-env:8182" },
      }),
    ).toStrictEqual({
      GRAPH_EXP_CONNECTION_URL: "https://from-config-json:8182",
      ...proxied,
    });
  });

  it("takes GRAPH_CONNECTION_URL from .env.local over config.json", () => {
    expect(
      loadParsed({
        dotEnvLocal: { GRAPH_CONNECTION_URL: "https://from-env-local:8182" },
        configJson: {
          GRAPH_CONNECTION_URL: defaultConnectionUrlOf(
            "https://from-config-json:8182",
          ),
        },
      }),
    ).toStrictEqual({
      GRAPH_EXP_CONNECTION_URL: "https://from-env-local:8182",
      ...proxied,
    });
  });

  it.for(["http://localhost:8182", "https://10.0.0.5:8182"])(
    "accepts the GRAPH_CONNECTION_URL %s",
    url => {
      expect(
        loadParsed({ dotEnvLocal: { GRAPH_CONNECTION_URL: url } }),
      ).toStrictEqual({ GRAPH_EXP_CONNECTION_URL: url, ...proxied });
    },
  );

  it("takes GRAPH_CONNECTION_URL from config.json when the environment's is empty", () => {
    expect(
      loadParsed({
        environment: { GRAPH_CONNECTION_URL: "" },
        configJson: {
          GRAPH_CONNECTION_URL: defaultConnectionUrlOf(
            "https://from-config-json:8182",
          ),
        },
      }),
    ).toStrictEqual({
      GRAPH_EXP_CONNECTION_URL: "https://from-config-json:8182",
      ...proxied,
    });
  });

  it("connects directly to a PUBLIC_OR_PROXY_ENDPOINT in .env under an environment GRAPH_CONNECTION_URL", () => {
    expect(
      loadParsed({
        environment: { GRAPH_CONNECTION_URL: "https://from-environment:8182" },
        dotEnv: { PUBLIC_OR_PROXY_ENDPOINT: "https://public:9250" },
      }),
    ).toStrictEqual({
      GRAPH_EXP_CONNECTION_URL: "https://public:9250",
      GRAPH_EXP_USING_PROXY_SERVER: false,
    });
  });

  it("signs a proxied environment GRAPH_CONNECTION_URL with config.json's IAM", () => {
    expect(
      loadParsed({
        environment: { GRAPH_CONNECTION_URL: "https://from-environment:8182" },
        configJson: { IAM: true },
      }),
    ).toStrictEqual({
      GRAPH_EXP_CONNECTION_URL: "https://from-environment:8182",
      ...proxied,
      GRAPH_EXP_IAM: true,
    });
  });

  it.for([
    ["true", true],
    ["false", false],
    ["TRUE", true],
    ["False", false],
    [" true", true],
    ["true\n", true],
  ] as const)("reads IAM=%j as the flag %j", ([text, flag]) => {
    expect(
      loadParsed({
        environment: { GRAPH_CONNECTION_URL: "https://db:8182", IAM: text },
      }),
    ).toMatchObject({ GRAPH_EXP_IAM: flag });
  });

  it("passes IAM text that isn't true or false through as given", () => {
    expect(
      loadParsed({
        environment: { GRAPH_CONNECTION_URL: "https://db:8182", IAM: " yes" },
      }),
    ).toMatchObject({ GRAPH_EXP_IAM: " yes" });
  });

  it.for([
    ["TRUE", true],
    ["yes", false],
  ] as const)(
    "reads USING_PROXY_SERVER=%s as proxied: %j",
    ([text, isProxied]) => {
      expect(
        loadParsed({
          environment: {
            GRAPH_CONNECTION_URL: "https://db:8182",
            USING_PROXY_SERVER: text,
          },
        }),
      ).toMatchObject({ GRAPH_EXP_USING_PROXY_SERVER: isProxied });
    },
  );

  it("reads a GRAPH_EXP_FETCH_REQUEST_TIMEOUT of 24 hours", () => {
    expect(
      loadParsed({
        environment: {
          GRAPH_CONNECTION_URL: "https://db:8182",
          GRAPH_EXP_FETCH_REQUEST_TIMEOUT: "86400000",
        },
      }),
    ).toMatchObject({ GRAPH_EXP_FETCH_REQUEST_TIMEOUT: 86400000 });
  });

  it.for(["86400001", "0", "-5", "1.5", " 60000"])(
    "stops for a GRAPH_EXP_FETCH_REQUEST_TIMEOUT of %j, naming where it is set",
    text => {
      const error = catchError(() =>
        loadDefaultConnection(
          createStartupSources({
            environment: { GRAPH_CONNECTION_URL: "https://db:8182" },
            dotEnvLocal: { GRAPH_EXP_FETCH_REQUEST_TIMEOUT: text },
          }),
        ),
      );

      expect(error).toBeInstanceOf(StartupError);
      expect(error.message).toBe(
        "Graph Explorer can't start, because it can't use these settings:\n- GRAPH_EXP_FETCH_REQUEST_TIMEOUT must be a whole number of milliseconds from 1 to 86400000 (24 hours). It's set in .env.local.",
      );
    },
  );

  describe("without a URL", () => {
    it("leaves the Default Connection to the configuration folder, warning that it ignores a value it can't use", () => {
      const loaded = loadDefaultConnection(
        createStartupSources({
          environment: { GRAPH_EXP_NODE_EXPANSION_LIMIT: "0" },
        }),
      );

      expect(loaded.defaultConnection).toStrictEqual({
        kind: "not-configured",
      });
      expect(loaded.warnings).toStrictEqual([
        "Graph Explorer ignores GRAPH_EXP_NODE_EXPANSION_LIMIT, set in the environment, because no source sets GRAPH_CONNECTION_URL or PUBLIC_OR_PROXY_ENDPOINT. Fix or remove it, since it stops startup once one is set: GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0.",
      ]);
    });

    it("warns once for each value it can't use, naming where each is set", () => {
      expect(
        loadDefaultConnection(
          createStartupSources({
            environment: { GRAPH_EXP_NODE_EXPANSION_LIMIT: "0" },
            dotEnv: { GRAPH_EXP_FETCH_REQUEST_TIMEOUT: "0" },
          }),
        ).warnings,
      ).toStrictEqual([
        "Graph Explorer ignores GRAPH_EXP_FETCH_REQUEST_TIMEOUT, set in .env, because no source sets GRAPH_CONNECTION_URL or PUBLIC_OR_PROXY_ENDPOINT. Fix or remove it, since it stops startup once one is set: GRAPH_EXP_FETCH_REQUEST_TIMEOUT must be a whole number of milliseconds from 1 to 86400000 (24 hours).",
        "Graph Explorer ignores GRAPH_EXP_NODE_EXPANSION_LIMIT, set in the environment, because no source sets GRAPH_CONNECTION_URL or PUBLIC_OR_PROXY_ENDPOINT. Fix or remove it, since it stops startup once one is set: GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0.",
      ]);
    });

    it("warns about nothing for values it can use", () => {
      expect(
        loadDefaultConnection(
          createStartupSources({
            environment: { GRAPH_EXP_NODE_EXPANSION_LIMIT: "500" },
          }),
        ).warnings,
      ).toStrictEqual([]);
    });
  });

  it.for<Record<string, string>>([
    { GRAPH_CONNECTION_URL: dbUrl },
    { PUBLIC_OR_PROXY_ENDPOINT: "https://public:9250" },
  ])("stops for a value it can't use once a source names a URL: %o", url => {
    const error = catchError(() =>
      loadDefaultConnection(
        createStartupSources({
          environment: { ...url, GRAPH_EXP_NODE_EXPANSION_LIMIT: "0" },
        }),
      ),
    );

    expect(error).toBeInstanceOf(StartupError);
    expect(error.message).toBe(
      "Graph Explorer can't start, because it can't use these settings:\n- GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0. It's set in the environment.",
    );
  });

  describe.each(["GRAPH_CONNECTION_URL", "PUBLIC_OR_PROXY_ENDPOINT"])(
    "a %s with an @ outside user info",
    key => {
      it.for([
        "https://db.example.com:8182/a%40b",
        "https://db.example.com:8182?q=a%40b",
        "https://db.example.com:8182/a@b/sparql?x=a@b#c@d",
        "https://ops:4321?x@db.example.com",
        "https://ops/x@db.example.com",
      ])("connects to %j from .env.local unchanged", value => {
        expect(loadParsed({ dotEnvLocal: { [key]: value } })).toMatchObject({
          GRAPH_EXP_CONNECTION_URL: value,
        });
      });
    },
  );

  describe.each(["GRAPH_CONNECTION_URL", "PUBLIC_OR_PROXY_ENDPOINT"])(
    "a %s it can't use",
    key => {
      /** The message startup stops with for the setting holding user info, set in `place`. */
      function urlRefusal(place: string) {
        return `Graph Explorer can't start, because it can't use these settings:\n- ${key} must be a URL without user info, such as https://example.com:8182. Remove the user info before the host. It's set in ${place}.`;
      }

      function refusalOf(sources: Partial<StartupSources>) {
        const error = catchError(() =>
          loadDefaultConnection(createStartupSources(sources)),
        );
        expect(error).toBeInstanceOf(StartupError);
        return error.message;
      }

      it.for([
        "https://ops:4321@db.example.com:8182",
        "https://ops@db.example.com:8182",
        "https://:4321@db.example.com:8182",
      ])(
        "stops on %j in .env.local, naming the setting and its source",
        value => {
          expect(refusalOf({ dotEnvLocal: { [key]: value } })).toBe(
            urlRefusal(".env.local"),
          );
        },
      );

      it.for([
        "not a url",
        "ops@db.example.com",
        "localhost:8182",
        "javascript:alert(1)",
        "file:///etc/hosts",
        "ftp://db.example.com",
        "http:db.example.com",
      ])(
        "stops on %j in .env.local, saying it must be an HTTP or HTTPS URL",
        value => {
          expect(refusalOf({ dotEnvLocal: { [key]: value } })).toBe(
            `Graph Explorer can't start, because it can't use these settings:\n- ${key} must be an HTTP or HTTPS URL, such as https://example.com:8182. It's set in .env.local.`,
          );
        },
      );

      it("stops on a URL with a backslash, which WHATWG URL reads as /", () => {
        expect(
          refusalOf({
            dotEnvLocal: {
              [key]: "https://other.example.com\\@db.example.com",
            },
          }),
        ).toBe(
          `Graph Explorer can't start, because it can't use these settings:\n- ${key} must be a URL without a backslash, such as https://example.com:8182. Replace each backslash with /, or write it as %5C. It's set in .env.local.`,
        );
      });

      it("stops on a URL with user info in the environment, naming the environment", () => {
        expect(
          refusalOf({
            environment: { [key]: "https://ops:4321@db.example.com:8182" },
          }),
        ).toBe(urlRefusal("the environment"));
      });

      it("stops on a URL with user info in .env, naming .env", () => {
        expect(
          refusalOf({
            dotEnv: { [key]: "https://ops:4321@db.example.com:8182" },
          }),
        ).toBe(urlRefusal(".env"));
      });
    },
  );

  it.for<{
    name: string;
    settings: Record<string, string>;
    ignored: string;
    url: string;
    problem: string;
  }>([
    {
      name: "PUBLIC_OR_PROXY_ENDPOINT under a proxied connection",
      settings: {
        USING_PROXY_SERVER: "true",
        GRAPH_CONNECTION_URL: "https://db.example.com:8182",
        PUBLIC_OR_PROXY_ENDPOINT: "https://ops:4321@public.example.com",
      },
      ignored: "PUBLIC_OR_PROXY_ENDPOINT",
      url: "https://db.example.com:8182",
      problem:
        "PUBLIC_OR_PROXY_ENDPOINT must be a URL without user info, such as https://example.com:8182. Remove the user info before the host.",
    },
    {
      name: "GRAPH_CONNECTION_URL under a direct connection to PUBLIC_OR_PROXY_ENDPOINT",
      settings: {
        GRAPH_CONNECTION_URL: "localhost:8182",
        PUBLIC_OR_PROXY_ENDPOINT: "https://public.example.com",
      },
      ignored: "GRAPH_CONNECTION_URL",
      url: "https://public.example.com",
      problem:
        "GRAPH_CONNECTION_URL must be an HTTP or HTTPS URL, such as https://example.com:8182.",
    },
  ])(
    "warns about and ignores an unusable $name, which the connection doesn't use",
    ({ settings, ignored, url, problem }) => {
      const loaded = loadDefaultConnection(
        createStartupSources({ dotEnvLocal: settings }),
      );

      expect(loaded.warnings).toStrictEqual([
        `Graph Explorer ignores ${ignored}, set in .env.local, because the Default Connection doesn't use it. Fix or remove it, since it stops startup once it's used: ${problem}`,
      ]);
      expect(loaded.defaultConnection.kind).toBe("connection");
      expect(loadParsed({ dotEnvLocal: settings })).toMatchObject({
        GRAPH_EXP_CONNECTION_URL: url,
      });
    },
  );

  it("warns about an unusable config.json PUBLIC_OR_PROXY_ENDPOINT that a proxied connection doesn't use", () => {
    const loaded = loadDefaultConnection(
      createStartupSources({
        environment: { USING_PROXY_SERVER: "true" },
        configJson: parseConfigJson(
          JSON.stringify({
            GRAPH_CONNECTION_URL: "https://db.example.com:8182",
            PUBLIC_OR_PROXY_ENDPOINT: "javascript:alert(1)",
          }),
          "config.json",
        ),
      }),
    );

    expect(loaded.warnings).toStrictEqual([
      "Graph Explorer ignores PUBLIC_OR_PROXY_ENDPOINT, set in config.json, because the Default Connection doesn't use it. Fix or remove it, since it stops startup once it's used: PUBLIC_OR_PROXY_ENDPOINT must be an HTTP or HTTPS URL, such as https://example.com:8182.",
    ]);
    expect(loaded.defaultConnection.kind).toBe("connection");
  });

  it("ignores an unusable config.json GRAPH_CONNECTION_URL under an environment one, without a warning", () => {
    const sources: Partial<StartupSources> = {
      environment: { GRAPH_CONNECTION_URL: "https://db.example.com:8182" },
      configJson: parseConfigJson(
        JSON.stringify({
          GRAPH_CONNECTION_URL: "https://ops:4321@db.example.com",
        }),
        "config.json",
      ),
    };

    expect(
      loadDefaultConnection(createStartupSources(sources)).warnings,
    ).toStrictEqual([]);
    expect(loadParsed(sources)).toStrictEqual({
      GRAPH_EXP_CONNECTION_URL: "https://db.example.com:8182",
      ...proxied,
    });
  });

  it("warns about a config.json PUBLIC_OR_PROXY_ENDPOINT that isn't text and that a proxied connection doesn't use", () => {
    expect(
      loadDefaultConnection(
        createStartupSources({
          environment: {
            USING_PROXY_SERVER: "true",
            GRAPH_CONNECTION_URL: "https://db.example.com:8182",
          },
          configJson: parseConfigJson(
            JSON.stringify({ PUBLIC_OR_PROXY_ENDPOINT: 8182 }),
            "config.json",
          ),
        }),
      ).warnings,
    ).toStrictEqual([
      "Graph Explorer ignores PUBLIC_OR_PROXY_ENDPOINT, set in config.json, because the Default Connection doesn't use it. Fix or remove it, since it stops startup once it's used: PUBLIC_OR_PROXY_ENDPOINT must be an HTTP or HTTPS URL, such as https://example.com:8182.",
    ]);
  });

  it("stops on an unusable config.json GRAPH_CONNECTION_URL that the connection uses, naming config.json", () => {
    const error = catchError(() =>
      loadDefaultConnection(
        createStartupSources({
          configJson: parseConfigJson(
            JSON.stringify({ GRAPH_CONNECTION_URL: "localhost:8182" }),
            "config.json",
          ),
        }),
      ),
    );

    expect(error).toBeInstanceOf(StartupError);
    expect(error.message).toBe(
      "Graph Explorer can't start, because it can't use these settings:\n- GRAPH_CONNECTION_URL must be an HTTP or HTTPS URL, such as https://example.com:8182. It's set in config.json.",
    );
  });

  it("warns about an unusable URL without a connection, and still says why there's none", () => {
    expect(
      loadDefaultConnection(
        createStartupSources({
          dotEnvLocal: {
            USING_PROXY_SERVER: "true",
            PUBLIC_OR_PROXY_ENDPOINT: "localhost:8182",
          },
        }),
      ),
    ).toMatchObject({
      defaultConnection: { kind: "no-connection" },
      warnings: [
        "Graph Explorer ignores PUBLIC_OR_PROXY_ENDPOINT, set in .env.local, because the Default Connection doesn't use it. Fix or remove it, since it stops startup once it's used: PUBLIC_OR_PROXY_ENDPOINT must be an HTTP or HTTPS URL, such as https://example.com:8182.",
        "There's no Default Connection, because USING_PROXY_SERVER, set in .env.local, is true but GRAPH_CONNECTION_URL isn't set. Set GRAPH_CONNECTION_URL, or set USING_PROXY_SERVER to false to connect directly to PUBLIC_OR_PROXY_ENDPOINT.",
      ],
    });
  });

  it("leaves the Default Connection to the configuration folder when no source names a URL", () => {
    expect(
      loadDefaultConnection(
        createStartupSources({
          environment: { AWS_REGION: "us-east-1" },
          configJson: { IAM: true },
        }),
      ).defaultConnection,
    ).toStrictEqual({ kind: "not-configured" });
  });

  it("makes no Default Connection when a source names a URL that the settings together don't connect to", () => {
    expect(
      loadDefaultConnection(
        createStartupSources({
          environment: { USING_PROXY_SERVER: "true" },
          configJson: {
            PUBLIC_OR_PROXY_ENDPOINT: defaultConnectionUrlOf(
              "https://public:9250",
            ),
          },
        }),
      ).defaultConnection,
    ).toStrictEqual({ kind: "no-connection" });
  });
});
