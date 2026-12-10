import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import {
  ConfigJsonError,
  type ConfigJsonSettings,
  parseConfigJson,
  readConfigJson,
} from "./config-json.ts";
import { StartupError } from "./startup-error.ts";
import { catchError } from "./testing.ts";

const filePath = "/graph-explorer/config.json";

/** The error for text `JSON.parse` rejects in the file at `file`, whatever Node's message. */
function notJson(file: string) {
  return new RegExp(
    `^Graph Explorer can't start, because ${RegExp.escape(file)} isn't valid JSON: [\\s\\S]+\\. config\\.json must be plain JSON, without comments or trailing commas\\.$`,
  );
}

/** The error for `config.json` text whose settings have the `problems`, in order. */
function rejected(...problems: string[]) {
  return new ConfigJsonError(
    `Graph Explorer can't start, because ${filePath} has settings it can't use:${problems.map(problem => `\n- ${problem}`).join("")}`,
  );
}

const flagMessage = (key: string) => `${key} must be true or false.`;
const urlMessage = (key: string) =>
  `${key} must be a URL, such as https://example.com:8182.`;
const timeoutMessage =
  "GRAPH_EXP_FETCH_REQUEST_TIMEOUT must be a whole number of milliseconds from 1 to 86400000 (24 hours), without quotes.";
const expansionLimitMessage =
  "GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0, without quotes.";

type Fixture = {
  name: string;
  text: string;
  settings: ConfigJsonSettings;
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
    settings: {
      GRAPH_CONNECTION_URL:
        "https://my-cluster.us-west-2.neptune.amazonaws.com:8182",
      IAM: true,
      SERVICE_TYPE: "neptune-db",
      AWS_REGION: "us-west-2",
      GRAPH_TYPE: "gremlin",
      PROXY_SERVER_HTTPS_CONNECTION: true,
      GRAPH_EXP_FETCH_REQUEST_TIMEOUT: 240000,
      GRAPH_EXP_NODE_EXPANSION_LIMIT: 500,
    },
  },
  {
    name: "every setting the shell scripts read, except NEPTUNE_NOTEBOOK",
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
    }),
    settings: {
      PUBLIC_OR_PROXY_ENDPOINT: "https://public:8182",
      GRAPH_TYPE: "sparql",
      SERVICE_TYPE: "neptune-graph",
      USING_PROXY_SERVER: false,
      IAM: false,
      GRAPH_CONNECTION_URL: "https://db:8182",
      AWS_REGION: "eu-west-1",
      PROXY_SERVER_HTTPS_CONNECTION: false,
      GRAPH_EXP_HTTPS_CONNECTION: false,
    },
  },
  {
    name: "flags written as the strings true and false",
    text: '{"PROXY_SERVER_HTTPS_CONNECTION": "true", "IAM": "false"}',
    settings: { PROXY_SERVER_HTTPS_CONNECTION: true, IAM: false },
  },
  {
    name: "CRLF line endings",
    text: '{\r\n  "GRAPH_CONNECTION_URL": "https://db:8182",\r\n  "AWS_REGION": "us-west-2",\r\n  "IAM": true\r\n}\r\n',
    settings: {
      GRAPH_CONNECTION_URL: "https://db:8182",
      AWS_REGION: "us-west-2",
      IAM: true,
    },
  },
  {
    name: "a UTF-8 byte-order mark",
    text: '\uFEFF{"GRAPH_TYPE": "gremlin", "IAM": true}',
    settings: { GRAPH_TYPE: "gremlin", IAM: true },
  },
  {
    name: "spaces after the colon",
    text: '{"GRAPH_TYPE":    "sparql", "IAM":   true}',
    settings: { GRAPH_TYPE: "sparql", IAM: true },
  },
  {
    name: "a URL whose slashes look like a comment",
    text: '{"GRAPH_CONNECTION_URL": "https://db:8182//path"}',
    settings: { GRAPH_CONNECTION_URL: "https://db:8182//path" },
  },
  {
    name: "an empty object",
    text: "{}",
    settings: {},
  },
];

describe("parseConfigJson", () => {
  /**
   * BACKWARD COMPATIBILITY: config.json FILES EARLIER VERSIONS READ
   *
   * Through v3.3.0, process-environment.sh read config.json by searching its
   * text for each setting. Each fixture is a file of a shape that earlier
   * versions read and this one still takes, with its settings: CRLF line
   * endings, a byte-order mark, and flags written as the strings "true" and
   * "false".
   *
   * Do not delete or weaken these without confirming that no deployment
   * mounts a config.json of these shapes while upgrades from 3.3.0 or earlier
   * are supported.
   */
  describe("backward compatibility: config.json files earlier versions read", () => {
    it.for(fixtures.map(fixture => [fixture.name, fixture] as const))(
      "reads %s",
      ([_name, { text, settings }]) => {
        expect(parseConfigJson(text, filePath)).toStrictEqual(settings);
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
      new ConfigJsonError(
        `Graph Explorer can't start, because ${filePath} doesn't hold a JSON object of settings.`,
      ),
    );
  });

  it("takes the last value of a key set more than once", () => {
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
      PROXY_SERVER_HTTPS_CONNECTION: true,
      GRAPH_TYPE: "gremlin",
    });
  });

  describe.each([
    "USING_PROXY_SERVER",
    "IAM",
    "PROXY_SERVER_HTTPS_CONNECTION",
    "GRAPH_EXP_HTTPS_CONNECTION",
  ])("the flag %s", key => {
    it.for([
      [true, true],
      [false, false],
      ["TRUE", true],
      ["True", true],
      ["False", false],
    ] as const)("reads %j as %j", ([value, read]) => {
      expect(
        parseConfigJson(JSON.stringify({ [key]: value }), filePath),
      ).toStrictEqual({ [key]: read });
    });

    it.for([" true", "true ", "yes", "", 1, 0, null])("refuses %j", value => {
      expect(() =>
        parseConfigJson(JSON.stringify({ [key]: value }), filePath),
      ).toThrow(rejected(flagMessage(key)));
    });
  });

  describe("NEPTUNE_NOTEBOOK", () => {
    it.for([true, false, "true"])(
      "refuses %j, saying to pass -e instead",
      value => {
        expect(() =>
          parseConfigJson(
            JSON.stringify({ NEPTUNE_NOTEBOOK: value }),
            filePath,
          ),
        ).toThrow(
          rejected(
            "NEPTUNE_NOTEBOOK isn't a config.json setting. Pass -e NEPTUNE_NOTEBOOK=true instead.",
          ),
        );
      },
    );
  });

  describe("HOST", () => {
    it("reads a hostname", () => {
      expect(
        parseConfigJson(
          JSON.stringify({ HOST: "graph.example.com" }),
          filePath,
        ),
      ).toStrictEqual({ HOST: "graph.example.com" });
    });

    it.for(["", 8080, true])("refuses %j", value => {
      expect(() =>
        parseConfigJson(JSON.stringify({ HOST: value }), filePath),
      ).toThrow(
        rejected(
          "HOST must be a hostname that isn't empty, such as graph.example.com, in quotes.",
        ),
      );
    });
  });

  describe("GRAPH_EXP_FETCH_REQUEST_TIMEOUT", () => {
    it.for([1, 240000, 86400000])("reads %j", value => {
      expect(
        parseConfigJson(
          JSON.stringify({ GRAPH_EXP_FETCH_REQUEST_TIMEOUT: value }),
          filePath,
        ),
      ).toStrictEqual({ GRAPH_EXP_FETCH_REQUEST_TIMEOUT: value });
    });

    it.for(["86400001", "0", "-1", "1.5", '"60000"', "1e999", "null"])(
      "refuses %s",
      value => {
        expect(() =>
          parseConfigJson(
            `{"GRAPH_EXP_FETCH_REQUEST_TIMEOUT": ${value}}`,
            filePath,
          ),
        ).toThrow(rejected(timeoutMessage));
      },
    );
  });

  describe("GRAPH_EXP_NODE_EXPANSION_LIMIT", () => {
    it.for([1, 500, 9007199254740991])("reads %j", value => {
      expect(
        parseConfigJson(
          JSON.stringify({ GRAPH_EXP_NODE_EXPANSION_LIMIT: value }),
          filePath,
        ),
      ).toStrictEqual({ GRAPH_EXP_NODE_EXPANSION_LIMIT: value });
    });

    it.for(["0", "-5", "2.5", '"500"', "null"])("refuses %s", value => {
      expect(() =>
        parseConfigJson(
          `{"GRAPH_EXP_NODE_EXPANSION_LIMIT": ${value}}`,
          filePath,
        ),
      ).toThrow(rejected(expansionLimitMessage));
    });
  });

  describe.each(["GRAPH_CONNECTION_URL", "PUBLIC_OR_PROXY_ENDPOINT"])(
    "the URL %s",
    key => {
      it("reads a URL", () => {
        expect(
          parseConfigJson(
            JSON.stringify({ [key]: "https://db.example.com:8182" }),
            filePath,
          ),
        ).toStrictEqual({ [key]: "https://db.example.com:8182" });
      });

      it.for(["not a url", "", null, 8182, true])("refuses %j", value => {
        expect(() =>
          parseConfigJson(JSON.stringify({ [key]: value }), filePath),
        ).toThrow(rejected(urlMessage(key)));
      });
    },
  );

  describe("SERVICE_TYPE", () => {
    it.for(["neptune-db", "neptune-graph"])("reads %j", value => {
      expect(
        parseConfigJson(JSON.stringify({ SERVICE_TYPE: value }), filePath),
      ).toStrictEqual({ SERVICE_TYPE: value });
    });

    it.for(["neptune", "Neptune-DB", "", null])("refuses %j", value => {
      expect(() =>
        parseConfigJson(JSON.stringify({ SERVICE_TYPE: value }), filePath),
      ).toThrow(
        rejected('SERVICE_TYPE must be "neptune-db" or "neptune-graph".'),
      );
    });
  });

  describe("GRAPH_TYPE", () => {
    it.for(["gremlin", "openCypher", "sparql"])("reads %j", value => {
      expect(
        parseConfigJson(JSON.stringify({ GRAPH_TYPE: value }), filePath),
      ).toStrictEqual({ GRAPH_TYPE: value });
    });

    it.for(["opencypher", "cypher", "", null])("refuses %j", value => {
      expect(() =>
        parseConfigJson(JSON.stringify({ GRAPH_TYPE: value }), filePath),
      ).toThrow(
        rejected('GRAPH_TYPE must be "gremlin", "openCypher", or "sparql".'),
      );
    });
  });

  describe("AWS_REGION", () => {
    it("reads a region", () => {
      expect(
        parseConfigJson('{"AWS_REGION": "us-west-2"}', filePath),
      ).toStrictEqual({ AWS_REGION: "us-west-2" });
    });

    it.for(["", null, 5])("refuses %j", value => {
      expect(() =>
        parseConfigJson(JSON.stringify({ AWS_REGION: value }), filePath),
      ).toThrow(rejected("AWS_REGION must be text that isn't empty."));
    });
  });

  it.for([
    ["an object", { enabled: true }],
    ["an array", [true]],
  ])("refuses %s for a setting", ([_kind, value]) => {
    expect(() =>
      parseConfigJson(JSON.stringify({ IAM: value }), filePath),
    ).toThrow(rejected(flagMessage("IAM")));
  });

  it("refuses a key that isn't a setting, naming it", () => {
    expect(() =>
      parseConfigJson('{"SOMETHING_ELSE": "x", "IAM": true}', filePath),
    ).toThrow(
      rejected(
        "SOMETHING_ELSE isn't a config.json setting. Set other settings with -e flags or in .env.",
      ),
    );
  });

  it("lists every problem in one error, settings in the schema's order before unknown keys", () => {
    expect(() =>
      parseConfigJson(
        '{"IAM": null, "GRAPH_TYPE": "cypher", "FOO": 1}',
        filePath,
      ),
    ).toThrow(
      rejected(
        'GRAPH_TYPE must be "gremlin", "openCypher", or "sparql".',
        flagMessage("IAM"),
        "FOO isn't a config.json setting. Set other settings with -e flags or in .env.",
      ),
    );
  });

  describe("text that isn't JSON", () => {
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
        expect(error.message).toMatch(notJson(filePath));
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

  it("throws for a file that isn't JSON, naming the file", () => {
    const file = path.join(folder, "broken-config.json");
    fs.writeFileSync(file, "not json");

    const error = catchError(() => readConfigJson(file));

    expect(error).toBeInstanceOf(ConfigJsonError);
    expect(error).toBeInstanceOf(StartupError);
    expect(error.message).toMatch(notJson(file));
  });

  it("throws for a file it can't read, naming the file and the error code", ({
    skip,
  }) => {
    // Root ignores file permissions, so chmod can't make the file unreadable.
    skip(process.getuid?.() === 0);
    const file = path.join(folder, "unreadable-config.json");
    fs.writeFileSync(file, '{"IAM": true}');
    fs.chmodSync(file, 0o000);

    expect(() => readConfigJson(file)).toThrow(
      new ConfigJsonError(
        `Graph Explorer can't start, because it can't read ${file} (EACCES). Fix the file or remove it.`,
      ),
    );
  });

  it("parses a file", () => {
    const file = path.join(folder, "real-config.json");
    fs.writeFileSync(file, '{"IAM": true}');

    expect(readConfigJson(file)).toStrictEqual({ IAM: true });
  });
});
