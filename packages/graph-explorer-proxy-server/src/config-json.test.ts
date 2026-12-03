import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import {
  type ConfigJson,
  ConfigJsonError,
  parseConfigJson,
  readConfigJson,
} from "./config-json.ts";

const filePath = "/graph-explorer/config.json";

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function catchError(run: () => unknown) {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error("Expected an error to be thrown");
}

type Fixture = {
  name: string;
  text: string;
  values: ConfigJson["values"];
};

/** Texts of a config.json, with the settings the parser reads from them. */
const fixtures: Fixture[] = [
  {
    name: "the example in the configuration docs",
    text: `{
  "GRAPH_CONNECTION_URL": "https://my-cluster.us-west-2.neptune.amazonaws.com:8182",
  "IAM": true,
  "SERVICE_TYPE": "neptune-db",
  "AWS_REGION": "us-west-2",
  "GRAPH_TYPE": "gremlin",
  "PROXY_SERVER_HTTPS_CONNECTION": true,
  "GRAPH_EXP_FETCH_REQUEST_TIMEOUT": 240000,
  "GRAPH_EXP_NODE_EXPANSION_LIMIT": 500
}`,
    values: {
      GRAPH_CONNECTION_URL:
        "https://my-cluster.us-west-2.neptune.amazonaws.com:8182",
      IAM: "true",
      SERVICE_TYPE: "neptune-db",
      AWS_REGION: "us-west-2",
      GRAPH_TYPE: "gremlin",
      PROXY_SERVER_HTTPS_CONNECTION: "true",
    },
  },
  {
    name: "every shell setting as JSON.stringify writes it",
    text: JSON.stringify({
      PUBLIC_OR_PROXY_ENDPOINT: "https://public:8182",
      GRAPH_TYPE: "sparql",
      SERVICE_TYPE: "neptune-graph",
      USING_PROXY_SERVER: false,
      IAM: false,
      GRAPH_CONNECTION_URL: "https://db:8182",
      AWS_REGION: "eu-west-1",
      PROXY_SERVER_HTTPS_CONNECTION: false,
      GRAPH_EXP_HTTPS_CONNECTION: false,
      NEPTUNE_NOTEBOOK: true,
    }),
    values: {
      PUBLIC_OR_PROXY_ENDPOINT: "https://public:8182",
      GRAPH_TYPE: "sparql",
      SERVICE_TYPE: "neptune-graph",
      USING_PROXY_SERVER: "false",
      IAM: "false",
      GRAPH_CONNECTION_URL: "https://db:8182",
      AWS_REGION: "eu-west-1",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      GRAPH_EXP_HTTPS_CONNECTION: "false",
      NEPTUNE_NOTEBOOK: "true",
    },
  },
  {
    name: "a null scalar and a numeric scalar",
    text: '{"IAM": null, "USING_PROXY_SERVER": 0}',
    values: { IAM: "null", USING_PROXY_SERVER: "0" },
  },
  {
    name: "scalars written as strings",
    text: '{"PROXY_SERVER_HTTPS_CONNECTION": "True", "NEPTUNE_NOTEBOOK": "TRUE", "IAM": " true "}',
    values: {
      PROXY_SERVER_HTTPS_CONNECTION: "True",
      NEPTUNE_NOTEBOOK: "TRUE",
      IAM: "true",
    },
  },
  {
    name: "text settings that are null, numbers, or booleans",
    text: '{"GRAPH_TYPE": null, "AWS_REGION": 5, "SERVICE_TYPE": true}',
    values: {},
  },
  {
    name: "CRLF line endings",
    text: '{\r\n  "GRAPH_CONNECTION_URL": "https://db:8182",\r\n  "AWS_REGION": "us-west-2",\r\n  "IAM": true\r\n}\r\n',
    values: {
      GRAPH_CONNECTION_URL: "https://db:8182",
      AWS_REGION: "us-west-2",
      IAM: "true",
    },
  },
  {
    name: "a UTF-8 byte-order mark",
    text: '\uFEFF{"GRAPH_TYPE": "gremlin", "IAM": true}',
    values: { GRAPH_TYPE: "gremlin", IAM: "true" },
  },
  {
    name: "spaces after the colon",
    text: '{"GRAPH_TYPE":    "sparql", "IAM":   true}',
    values: { GRAPH_TYPE: "sparql", IAM: "true" },
  },
  {
    name: "a URL whose slashes look like a comment",
    text: '{"GRAPH_CONNECTION_URL": "https://db:8182//path"}',
    values: { GRAPH_CONNECTION_URL: "https://db:8182//path" },
  },
  {
    name: "an empty object",
    text: "{}",
    values: {},
  },
  {
    name: "an empty string for a text setting",
    text: '{"GRAPH_TYPE": ""}',
    values: {},
  },
];

describe("parseConfigJson", () => {
  /**
   * BACKWARD COMPATIBILITY: config.json FILES EARLIER VERSIONS READ
   *
   * Through v3.3.0, process-environment.sh read config.json by searching its
   * text for each setting, so a file with CRLF line endings, a byte-order
   * mark, or flags written as strings, numbers, or null started the
   * container. Each fixture is a valid JSON file of one such shape, with the
   * settings that script took from it.
   *
   * Do not delete or weaken these without confirming that no deployment
   * mounts a config.json of these shapes while upgrades from 3.3.0 or earlier
   * are supported.
   */
  describe("backward compatibility: config.json files earlier versions read", () => {
    it.for(fixtures.map(fixture => [fixture.name, fixture] as const))(
      "reads %s",
      ([_name, { text, values }]) => {
        expect(parseConfigJson(text, filePath)).toStrictEqual({
          values,
          warnings: [],
        });
      },
    );
  });

  it.for([
    ["a boolean", "true"],
    ["a string", '"a"'],
    ["null", "null"],
    ["an array", '[{"IAM": true}]'],
  ])("throws for JSON that is %s", ([_kind, text]) => {
    expect(() => parseConfigJson(text, filePath)).toThrow(
      new ConfigJsonError(`${filePath} must hold a JSON object of settings.`),
    );
  });

  it("reads the settings beside a number too large for a double", () => {
    expect(
      parseConfigJson(
        '{"GRAPH_EXP_FETCH_REQUEST_TIMEOUT": 1e999, "IAM": true}',
        filePath,
      ),
    ).toStrictEqual({ values: { IAM: "true" }, warnings: [] });
  });

  it("ignores settings it doesn't know", () => {
    expect(
      parseConfigJson('{"SOMETHING_ELSE": "x", "IAM": true}', filePath).values,
    ).toStrictEqual({ IAM: "true" });
  });

  it("takes the last value of a key set more than once, without a warning", () => {
    expect(
      parseConfigJson(
        `{
  "PROXY_SERVER_HTTPS_CONNECTION": false,
  "GRAPH_TYPE": "gremlin",
  "PROXY_SERVER_HTTPS_CONNECTION": true
}`,
        filePath,
      ),
    ).toStrictEqual({
      values: { PROXY_SERVER_HTTPS_CONNECTION: "true", GRAPH_TYPE: "gremlin" },
      warnings: [],
    });
  });

  it.for([
    ["an object", '{"IAM": {"enabled": true}}', "IAM", '{"enabled":true}'],
    ["an array", '{"GRAPH_TYPE": ["gremlin"]}', "GRAPH_TYPE", '["gremlin"]'],
  ])(
    "ignores %s with a warning naming the setting",
    ([_kind, text, key, shown]) => {
      const { values, warnings } = parseConfigJson(text, filePath);

      expect(values).toStrictEqual({});
      expect(warnings).toStrictEqual([
        `${filePath}: ${key} can't be ${shown}, so it is ignored.`,
      ]);
    },
  );

  describe("text that isn't JSON", () => {
    /** The error for text `JSON.parse` rejects, whatever Node's message. */
    const notJson = new RegExp(
      `^${escapeRegExp(filePath)} isn't valid JSON, so Graph Explorer can't read its settings: [\\s\\S]+\\. config\\.json must be plain JSON, without comments or trailing commas\\.$`,
    );

    it.for([
      ["text", 'this is not JSON\n"IAM": true\n'],
      ["an unterminated object", '{"GRAPH_TYPE": "gremlin", "IAM": true'],
      ["an unquoted key", "{GRAPH_TYPE: 'gremlin'}"],
      ["a // comment", '{\n  // the cluster\n  "IAM": true\n}'],
      ["a /* */ comment", '{\n  /* the cluster */\n  "IAM": true\n}'],
      ["a trailing comma", '{\n  "GRAPH_TYPE": "gremlin",\n  "IAM": true,\n}'],
      ["an empty file", ""],
      ["a file of whitespace", " \n\t\n"],
      ["a file of only a byte-order mark", "\uFEFF"],
      ["a file of only a comment", '// {\n//   "IAM": true\n// }\n'],
    ])(
      "throws for %s, naming the file, Node's message, and the plain JSON rule",
      ([_kind, text]) => {
        const error = catchError(() => parseConfigJson(text, filePath));

        expect(error).toBeInstanceOf(ConfigJsonError);
        expect(error.message).toMatch(notJson);
      },
    );

    it("passes on Node's message", () => {
      const error = catchError(() => parseConfigJson("{,}", filePath));

      expect(error.message).toContain(
        catchError(() => JSON.parse("{,}")).message,
      );
    });
  });
});

describe("readConfigJson", () => {
  let folder: string;

  beforeAll(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "ge-config-json-"));
  });

  afterAll(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });

  it("returns undefined for a missing file", () => {
    expect(readConfigJson(path.join(folder, "missing.json"))).toBeUndefined();
  });

  it("returns undefined for a directory, as Docker creates at a missing bind source", () => {
    const directory = path.join(folder, "config.json");
    fs.mkdirSync(directory);

    expect(readConfigJson(directory)).toBeUndefined();
  });

  it("throws for a file that isn't JSON", () => {
    const file = path.join(folder, "broken-config.json");
    fs.writeFileSync(file, "not json");

    expect(() => readConfigJson(file)).toThrow(ConfigJsonError);
  });

  it("parses a file", () => {
    const file = path.join(folder, "real-config.json");
    fs.writeFileSync(file, '{"IAM": true}');

    expect(readConfigJson(file)).toStrictEqual({
      values: { IAM: "true" },
      warnings: [],
    });
  });
});
