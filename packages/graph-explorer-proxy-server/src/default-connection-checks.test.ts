import { describe, expect, it } from "vite-plus/test";

import {
  type DefaultConnectionSettings,
  loadDefaultConnection,
  resolveDefaultConnection,
} from "./default-connection.ts";
import { createStartupSources, defaultConnectionUrlOf } from "./testing.ts";

const db = defaultConnectionUrlOf("https://db:8182");

describe("Default Connection setting origins", () => {
  it("names each setting's source, and unset for the rest", () => {
    const { origins } = loadDefaultConnection(
      createStartupSources({
        configJson: {
          GRAPH_CONNECTION_URL: defaultConnectionUrlOf(
            "https://from-config-json:8182",
          ),
        },
        dotEnvLocal: { AWS_REGION: "us-west-2" },
      }),
    );

    expect(origins).toStrictEqual({
      PUBLIC_OR_PROXY_ENDPOINT: "unset",
      GRAPH_TYPE: "unset",
      SERVICE_TYPE: "unset",
      USING_PROXY_SERVER: "unset",
      IAM: "unset",
      GRAPH_CONNECTION_URL: "config.json",
      AWS_REGION: ".env.local",
      GRAPH_EXP_FETCH_REQUEST_TIMEOUT: "unset",
      GRAPH_EXP_NODE_EXPANSION_LIMIT: "unset",
    });
  });
});

describe("resolved Default Connection", () => {
  it("fills in a proxied connection's defaults and names GRAPH_CONNECTION_URL", () => {
    const { defaultConnection: connection } = loadDefaultConnection(
      createStartupSources({ environment: { GRAPH_CONNECTION_URL: db } }),
    );

    expect(connection).toMatchObject({
      kind: "connection",
      urlSetting: "GRAPH_CONNECTION_URL",
      fields: {
        GRAPH_EXP_SERVICE_TYPE: "neptune-db",
        GRAPH_EXP_IAM: false,
        GRAPH_EXP_USING_PROXY_SERVER: true,
      },
    });
  });

  it("names PUBLIC_OR_PROXY_ENDPOINT for a direct connection, with no service type", () => {
    const { defaultConnection: connection } = loadDefaultConnection(
      createStartupSources({
        environment: {
          PUBLIC_OR_PROXY_ENDPOINT: "https://public:9250",
          GRAPH_CONNECTION_URL: db,
        },
      }),
    );

    expect(connection).toMatchObject({
      kind: "connection",
      urlSetting: "PUBLIC_OR_PROXY_ENDPOINT",
      fields: { GRAPH_EXP_SERVICE_TYPE: undefined },
    });
  });
});

describe("the query language's setting", () => {
  it.for<[Partial<DefaultConnectionSettings>, string | undefined]>([
    [{ GRAPH_TYPE: "gremlin", SERVICE_TYPE: "neptune-graph" }, "GRAPH_TYPE"],
    [{ SERVICE_TYPE: "neptune-graph" }, "SERVICE_TYPE"],
    [{ SERVICE_TYPE: "neptune-db" }, undefined],
  ])("for %j is %s", ([settings, expected]) => {
    expect(
      resolveDefaultConnection({ GRAPH_CONNECTION_URL: db, ...settings }),
    ).toMatchObject({ kind: "connection", graphTypeSetting: expected });
  });
});

describe("loadDefaultConnection warnings", () => {
  it("says why there's no Default Connection and how to make one", () => {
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
      ).warnings,
    ).toStrictEqual([
      "There's no Default Connection, because USING_PROXY_SERVER, set in the environment, is true but GRAPH_CONNECTION_URL isn't set. Set GRAPH_CONNECTION_URL, or set USING_PROXY_SERVER to false to connect directly to PUBLIC_OR_PROXY_ENDPOINT.",
    ]);
  });

  it("warns about nothing when the settings make a connection", () => {
    expect(
      loadDefaultConnection(
        createStartupSources({ environment: { GRAPH_CONNECTION_URL: db } }),
      ).warnings,
    ).toStrictEqual([]);
  });

  it("says browsers ignore the Default Connection for IAM text that isn't true or false, naming where it's set, without the text", () => {
    const { warnings } = loadDefaultConnection(
      createStartupSources({
        environment: { GRAPH_CONNECTION_URL: db },
        dotEnvLocal: { IAM: "maybe" },
      }),
    );

    expect(warnings).toStrictEqual([
      "IAM, set in .env.local, must be true or false, so browsers ignore the Default Connection. Set IAM to true or false.",
    ]);
  });

  it.for([
    ["GRAPH_CONNECTION_URL", "http://db:8182"],
    ["PUBLIC_OR_PROXY_ENDPOINT", "https://public:9250"],
  ])(
    "says browsers ignore the Default Connection for a GRAPH_TYPE they don't know, with a %s, naming where it's set, without the text",
    ([setting, url]) => {
      const { warnings } = loadDefaultConnection(
        createStartupSources({
          environment: { [setting]: url },
          dotEnv: { GRAPH_TYPE: "cypher-ish" },
        }),
      );

      expect(warnings).toStrictEqual([
        "GRAPH_TYPE, set in .env, must be gremlin, openCypher, or sparql, so browsers ignore the Default Connection.",
      ]);
    },
  );

  it("says the proxy refuses every query when IAM signing meets a URL that isn't https://, naming where the URL is set", () => {
    const { warnings } = loadDefaultConnection(
      createStartupSources({
        dotEnvLocal: { GRAPH_CONNECTION_URL: "http://db:8182" },
        environment: { IAM: "true", AWS_REGION: "us-east-1" },
      }),
    );

    expect(warnings).toStrictEqual([
      "IAM signing needs an https:// GRAPH_CONNECTION_URL, set in .env.local, so the proxy refuses every query. Change it to https://, or set IAM to false.",
    ]);
  });

  it("warns about nothing for a URL that isn't https:// when IAM is false", () => {
    expect(
      loadDefaultConnection(
        createStartupSources({
          environment: {
            GRAPH_CONNECTION_URL: "http://db:8182",
            IAM: "false",
            AWS_REGION: "us-east-1",
          },
        }),
      ).warnings,
    ).toStrictEqual([]);
  });

  it.for(["https://db:8182", "http://db:8182"])(
    "says the proxy can't sign queries when IAM is true and AWS_REGION isn't set, with %s",
    url => {
      expect(
        loadDefaultConnection(
          createStartupSources({
            environment: { GRAPH_CONNECTION_URL: url },
            dotEnv: { IAM: "true" },
          }),
        ).warnings,
      ).toStrictEqual([
        "IAM, set in .env, is true but AWS_REGION isn't set, so the proxy can't sign queries for the database. Set AWS_REGION to the database's region, such as us-east-1.",
      ]);
    },
  );

  it("reads an empty AWS_REGION as unset when IAM is true", () => {
    expect(
      loadDefaultConnection(
        createStartupSources({
          environment: { GRAPH_CONNECTION_URL: db, IAM: "true" },
          dotEnvLocal: { AWS_REGION: "" },
        }),
      ).warnings,
    ).toStrictEqual([
      "IAM, set in the environment, is true but AWS_REGION isn't set, so the proxy can't sign queries for the database. Set AWS_REGION to the database's region, such as us-east-1.",
    ]);
  });

  it.for(["  ", "Virginia", "us-east-1 db"])(
    "says the proxy can't sign queries when IAM is true and AWS_REGION is %j, naming where it's set, without the text",
    region => {
      expect(
        loadDefaultConnection(
          createStartupSources({
            environment: { GRAPH_CONNECTION_URL: db, IAM: "true" },
            dotEnvLocal: { AWS_REGION: region },
          }),
        ).warnings,
      ).toStrictEqual([
        "IAM, set in the environment, is true but AWS_REGION, set in .env.local, isn't a region name, so the proxy can't sign queries for the database. Set AWS_REGION to the database's region, such as us-east-1.",
      ]);
    },
  );

  it.for([" us-east-1 ", "eusc-de-east-1"])(
    "warns about nothing when IAM is true with the region name %j and an https:// URL",
    region => {
      expect(
        loadDefaultConnection(
          createStartupSources({
            environment: {
              GRAPH_CONNECTION_URL: db,
              IAM: "true",
              AWS_REGION: region,
            },
          }),
        ).warnings,
      ).toStrictEqual([]);
    },
  );

  it("warns about nothing for a region a direct connection ignores", () => {
    expect(
      loadDefaultConnection(
        createStartupSources({
          environment: { PUBLIC_OR_PROXY_ENDPOINT: db, IAM: "true" },
        }),
      ).warnings,
    ).toStrictEqual([]);
  });

  it("warns about nothing for IAM text that a direct connection ignores", () => {
    expect(
      loadDefaultConnection(
        createStartupSources({
          environment: { PUBLIC_OR_PROXY_ENDPOINT: db, IAM: "maybe" },
        }),
      ).warnings,
    ).toStrictEqual([]);
  });

  it("warns about nothing when no source names a URL", () => {
    expect(
      loadDefaultConnection(createStartupSources({})).warnings,
    ).toStrictEqual([]);
  });
});

describe("Default Connection checks", () => {
  function checksOf(settings: Partial<DefaultConnectionSettings>) {
    const connection = resolveDefaultConnection({
      GRAPH_CONNECTION_URL: db,
      ...settings,
    });
    if (connection.kind !== "connection") {
      throw new Error(`Expected a connection, but got ${connection.kind}`);
    }
    return connection.checks;
  }

  it.for<[string | undefined, boolean]>([
    ["gremlin", true],
    ["openCypher", true],
    ["Gremlin", false],
    [undefined, true],
  ])("knows the query language %j: %s", ([graphType, known]) => {
    expect(checksOf({ GRAPH_TYPE: graphType }).knownQueryLanguage).toBe(known);
  });

  it.for<[string | undefined, boolean]>([
    ["neptune-graph", true],
    ["neptune-other", false],
    [undefined, true],
  ])("knows the service %j: %s", ([serviceType, known]) => {
    expect(checksOf({ SERVICE_TYPE: serviceType }).knownService).toBe(known);
  });

  it.for<[Partial<DefaultConnectionSettings>, string]>([
    [{}, "off"],
    [{ IAM: false, AWS_REGION: "us-east-1" }, "off"],
    [{ IAM: "maybe", AWS_REGION: "us-east-1" }, "not-a-flag"],
    [{ IAM: true }, "no-region"],
    [{ IAM: true, AWS_REGION: " " }, "no-region"],
    [{ IAM: true, AWS_REGION: "us-east-1" }, "on"],
    [
      {
        IAM: true,
        AWS_REGION: "us-east-1",
        GRAPH_CONNECTION_URL: defaultConnectionUrlOf("http://db:8182"),
      },
      "refused",
    ],
  ])("makes IAM signing for %j %s", ([settings, iamSigning]) => {
    expect(checksOf(settings).iamSigning).toBe(iamSigning);
  });

  it("makes no IAM signing for a direct connection", () => {
    expect(
      checksOf({
        USING_PROXY_SERVER: false,
        IAM: true,
        AWS_REGION: "us-east-1",
      }).iamSigning,
    ).toBeUndefined();
  });

  it.for<[string | undefined, unknown]>([
    ["us-east-1", { kind: "name", name: "us-east-1" }],
    ["us-gov-west-1", { kind: "name", name: "us-gov-west-1" }],
    [" eu-west-2 ", { kind: "name", name: "eu-west-2" }],
    ["US-EAST-1", { kind: "other" }],
    ["us-east-1; fake-secret", { kind: "other" }],
    ["  ", { kind: "unset" }],
    [undefined, { kind: "unset" }],
  ])("reads AWS_REGION %j as %j", ([region, expected]) => {
    expect(checksOf({ AWS_REGION: region }).region).toStrictEqual(expected);
  });

  it("lists the settings a direct connection drops", () => {
    expect(
      checksOf({
        USING_PROXY_SERVER: false,
        SERVICE_TYPE: "neptune-db",
        IAM: false,
        AWS_REGION: "us-east-1",
      }).ignoredForDirect,
    ).toStrictEqual(["SERVICE_TYPE", "IAM", "AWS_REGION"]);
  });

  it("leaves out a SERVICE_TYPE that picks a direct connection's query language", () => {
    expect(
      checksOf({ USING_PROXY_SERVER: false, SERVICE_TYPE: "neptune-graph" })
        .ignoredForDirect,
    ).toStrictEqual([]);
  });

  it("lists none for a proxied connection", () => {
    expect(
      checksOf({
        SERVICE_TYPE: "neptune-db",
        IAM: true,
        AWS_REGION: "us-east-1",
      }).ignoredForDirect,
    ).toStrictEqual([]);
  });
});
