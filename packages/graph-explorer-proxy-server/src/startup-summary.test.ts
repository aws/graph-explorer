import { describe, expect, it } from "vite-plus/test";

import {
  formatSummary,
  loggableUrl,
  type SummarySource,
} from "./startup-summary.ts";
import { defaultConnectionUrlOf } from "./testing.ts";

describe("loggableUrl", () => {
  it.for([
    ["https://db:8182", "https://db:8182"],
    ["https://db:8182/", "https://db:8182"],
    ["https://db:8182/gremlin", "https://db:8182/gremlin"],
    ["https://db:8182/gremlin?apikey=SECRET", "https://db:8182/gremlin"],
    ["https://db:8182/#access_token=SECRET", "https://db:8182"],
  ])("logs %j as %j", ([url, expected]) => {
    expect(loggableUrl(defaultConnectionUrlOf(url))).toBe(expected);
  });
});

describe("formatSummary", () => {
  function line(label: string, value: string, ...sources: SummarySource[]) {
    return { label, value, sources };
  }

  it("prints the header, then each group's title and lines, with a blank line between groups", () => {
    expect(
      formatSummary([
        {
          title: "Server",
          lines: [
            line("HTTPS", "on", {
              key: "PROXY_SERVER_HTTPS_CONNECTION",
              origin: "image defaults",
              overridesConfigJson: false,
            }),
            line("Log level", "debug", {
              key: "LOG_LEVEL",
              origin: ".env",
              overridesConfigJson: false,
            }),
          ],
          keyLists: [],
        },
        {
          title: "Default Connection",
          lines: [
            line("Service", "neptune-db", {
              key: "SERVICE_TYPE",
              origin: "default",
              overridesConfigJson: false,
            }),
          ],
          keyLists: [],
        },
      ]),
    ).toBe(
      [
        "Startup settings",
        "",
        "Server",
        "  HTTPS: on  (image defaults)",
        "  Log level: debug  (.env, LOG_LEVEL)",
        "",
        "Default Connection",
        "  Service: neptune-db  (default)",
      ].join("\n"),
    );
  });

  function onlyLine(...sources: SummarySource[]) {
    return formatSummary([
      {
        title: "Server",
        lines: [line("Label", "value", ...sources)],
        keyLists: [],
      },
    ])
      .split("\n")
      .at(-1);
  }

  it("shows a default's source word with no key", () => {
    expect(
      onlyLine({
        key: "LOG_STYLE",
        origin: "notebook preset",
        overridesConfigJson: false,
      }),
    ).toBe("  Label: value  (Neptune Notebook preset)");
    expect(
      onlyLine({
        key: "PROXY_SERVER_PORT",
        origin: "HTTPS default",
        overridesConfigJson: false,
      }),
    ).toBe("  Label: value  (HTTPS default)");
  });

  it("puts overrides config.json between the environment and the key", () => {
    expect(
      onlyLine({
        key: "GRAPH_CONNECTION_URL",
        origin: "environment",
        overridesConfigJson: true,
      }),
    ).toBe(
      "  Label: value  (environment, overrides config.json, GRAPH_CONNECTION_URL)",
    );
  });

  it("prints a line no setting sets without a source", () => {
    expect(onlyLine()).toBe("  Label: value");
  });

  it("names a source once for two keys it sets", () => {
    expect(
      onlyLine(
        { key: "IAM", origin: "config.json", overridesConfigJson: false },
        {
          key: "AWS_REGION",
          origin: "config.json",
          overridesConfigJson: false,
        },
      ),
    ).toBe("  Label: value  (config.json, IAM, AWS_REGION)");
  });

  it("says overrides config.json once for two keys that both override it", () => {
    expect(
      onlyLine(
        { key: "IAM", origin: "environment", overridesConfigJson: true },
        { key: "AWS_REGION", origin: "environment", overridesConfigJson: true },
      ),
    ).toBe(
      "  Label: value  (environment, overrides config.json, IAM, AWS_REGION)",
    );
  });

  it("names the source again for a key that doesn't override config.json after one that does", () => {
    expect(
      onlyLine(
        { key: "IAM", origin: "environment", overridesConfigJson: true },
        {
          key: "AWS_REGION",
          origin: "environment",
          overridesConfigJson: false,
        },
      ),
    ).toBe(
      "  Label: value  (environment, overrides config.json, IAM, environment, AWS_REGION)",
    );
  });

  it("names each source before the keys it sets", () => {
    expect(
      onlyLine(
        { key: "IAM", origin: "config.json", overridesConfigJson: false },
        {
          key: "AWS_REGION",
          origin: "environment",
          overridesConfigJson: false,
        },
      ),
    ).toBe("  Label: value  (config.json, IAM, environment, AWS_REGION)");
  });

  it("escapes control characters and Unicode line breaks in a value, so it can't start a new line", () => {
    const summary = formatSummary([
      {
        title: "Server",
        lines: [
          line("Host", "a\n  Log level: trace\r\tb\u0085c\u2028d\u2029", {
            key: "HOST",
            origin: "environment",
            overridesConfigJson: false,
          }),
        ],
        keyLists: [],
      },
    ]);

    expect(summary.split("\n").at(-1)).toBe(
      "  Host: a\\u000a  Log level: trace\\u000d\\u0009b\\u0085c\\u2028d\\u2029  (environment, HOST)",
    );
  });

  it("prints a key list only when it has keys", () => {
    const server = {
      title: "Server",
      lines: [
        line("Log style", "default", {
          key: "LOG_STYLE",
          origin: "default",
          overridesConfigJson: false,
        }),
      ],
    };

    expect(
      formatSummary([
        {
          ...server,
          keyLists: [{ label: "Not set", keys: ["HOST", "LOG_LEVEL"] }],
        },
      ]),
    ).toContain("  Log style: default  (default)\n  Not set: HOST, LOG_LEVEL");
    expect(
      formatSummary([
        { ...server, keyLists: [{ label: "Not set", keys: [] }] },
      ]),
    ).not.toContain("Not set");
  });

  it("prints a group's text under its title", () => {
    expect(formatSummary([{ title: "Default Connection", text: "None" }])).toBe(
      "Startup settings\n\nDefault Connection\n  None",
    );
  });
});
