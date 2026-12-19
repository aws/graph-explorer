// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { z } from "zod";

import type { IriNamespace, RdfPrefix } from "@/utils/rdf";

import { createEdgeType, createVertexType } from "@/core/entities";
import { stubDocumentUrl } from "@/utils/testing";
import { exportConnectionFileText } from "@/utils/testing/exportConnectionFileText";

import exportGoldenFromV332 from "./__fixtures__/connection-file-export-golden-from-v3.3.2.txt?raw";
import exportGoldenLegacyUrlDirect from "./__fixtures__/connection-file-export-golden-legacy-url-direct.txt?raw";
import exportGoldenLegacyUrlProxy from "./__fixtures__/connection-file-export-golden-legacy-url-proxy.txt?raw";
import exportGoldenSchemaTypes from "./__fixtures__/connection-file-export-golden-schema-types.txt?raw";
import exportGoldenWithoutUrl from "./__fixtures__/connection-file-export-golden.txt?raw";
import legacyUrlDirect from "./__fixtures__/connection-file-legacy-url-direct.json?raw";
import legacyUrlProxy from "./__fixtures__/connection-file-legacy-url-proxy.json?raw";
import v332MergedStyles from "./__fixtures__/connection-file-v3.3.2-merged-styles.json?raw";
import { transformLegacyConnection } from "./legacyConnection";
import { parseConnectionFile } from "./parseConnectionFile";
import {
  type ConnectionWithSchema,
  prepareConnectionForExport,
} from "./prepareConnectionForExport";
import { createConnectionId } from "./types";

/**
 * GOLDEN FILES — EXPORTED CONNECTION FILE
 *
 * Each fixture in `__fixtures__/` is an Exported Connection File as a shipped
 * build wrote it (or would accept on import), loaded with `?raw` so the test
 * sees the exact on-disk bytes.
 *
 * The import cases prove a current build still parses every historical shape,
 * including the pre-unified-proxy `url`/`proxyConnection` form and legacy
 * pass-through keys (`__inferred`, `dataType`), and the file `main` wrote
 * between #1773 and #2315 with no `url` (`connection-file-export-golden.txt`).
 * The export cases compare the writer's output byte-for-byte against the
 * `connection-file-export-golden-legacy-url-*.txt` fixtures, so any change to
 * the wire format — values, field order, or whitespace — is caught here rather
 * than shipping silently, including the legacy `url` and `proxyConnection`
 * older versions need. They are `.txt` so the formatter cannot reflow them and
 * mask a real serialization change.
 * `connection-file-export-golden-schema-types.txt` pins the whole export path,
 * from saved connection and schema to file, since schema types stopped
 * carrying the app default style fields.
 * `connection-file-v3.3.2-merged-styles.json` is a file v3.3.2 wrote, each
 * schema type carrying its merged app default and user style fields.
 * `connection-file-export-golden-from-v3.3.2.txt` pins that file's re-export,
 * with each schema type reduced to its schema fields.
 *
 * DO NOT edit a fixture to make a test pass. A fixture is a historical
 * artifact; if a current build can no longer read one, that is a
 * backward-compatibility break to fix in the parser, not in the file. If the
 * export fixture no longer matches, the writer changed — decide whether that
 * change is intended and add a new fixture rather than mutating this one.
 */

vi.mock("file-saver", () => ({ saveAs: vi.fn() }));

/** A connection file's JSON, typing its schema's type lists and passing every other field through. */
const RawSchemaTypesSchema = z.looseObject({
  schema: z.looseObject({
    vertices: z.array(z.unknown()),
    edges: z.array(z.unknown()),
  }),
});

describe("golden Exported Connection Files import on the current build", () => {
  test("legacy url + proxyConnection shape with legacy pass-through keys", () => {
    const parsed = parseConnectionFile(JSON.parse(legacyUrlProxy));

    expect(parsed).not.toBeNull();
    const connection = parsed?.connection as Record<string, unknown>;
    expect(connection.url).toBe("https://proxy.example.com:443");
    expect(connection.graphDbUrl).toBe("https://neptune.example.com:8182");
    expect(connection.proxyConnection).toBe(true);
    expect(connection.awsAuthEnabled).toBe(true);
    expect(connection.awsRegion).toBe("us-west-2");
    expect(connection.serviceType).toBe("neptune-db");

    // Legacy pass-through keys survive parsing untouched.
    const vertex = parsed?.schema.vertices[0] as Record<string, unknown>;
    expect(vertex.color).toBe("#e66412");
    expect((vertex.attributes as Record<string, unknown>[])[0]).toStrictEqual({
      name: "code",
      dataType: "String",
    });
    const prefix = parsed?.schema.prefixes?.[0] as Record<string, unknown>;
    expect(prefix.__inferred).toBe(true);
    expect(prefix.__matches).toStrictEqual([
      "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
    ]);

    // An ISO lastUpdate string is coerced to a Date.
    expect(parsed?.schema.lastUpdate).toBeInstanceOf(Date);
    expect(parsed?.schema.lastUpdate?.toISOString()).toBe(
      "2024-01-01T12:30:00.000Z",
    );
  });

  test("file written without the legacy url between #1773 and #2315", () => {
    const parsed = parseConnectionFile(JSON.parse(exportGoldenWithoutUrl));

    expect(parsed).not.toBeNull();
    const connection = parsed?.connection as Record<string, unknown>;
    expect(connection.url).toBeUndefined();
    expect(connection.graphDbUrl).toBe("https://neptune.example.com:8182");
    expect(connection.proxyConnection).toBe(true);
  });

  test("legacy direct connection with only url and no graphDbUrl", () => {
    const parsed = parseConnectionFile(JSON.parse(legacyUrlDirect));

    expect(parsed).not.toBeNull();
    const connection = parsed?.connection as Record<string, unknown>;
    expect(connection.url).toBe("https://neptune.example.com:8182");
    expect(connection.graphDbUrl).toBeUndefined();
    expect(connection.proxyConnection).toBe(false);
    expect(connection.queryEngine).toBe("sparql");
  });

  test("file written without schema type style fields", () => {
    const parsed = parseConnectionFile(JSON.parse(exportGoldenSchemaTypes));

    expect(parsed).not.toBeNull();
    expect(parsed?.schema.vertices.map(v => v.type)).toEqual([
      "airport",
      "person",
    ]);
    expect(parsed?.schema.vertices[0].attributes).toStrictEqual([
      { name: "code", dataType: "String" },
    ]);
  });

  test("v3.3.2 file with each type's merged style fields", () => {
    const file = RawSchemaTypesSchema.parse(JSON.parse(v332MergedStyles));
    const parsed = parseConnectionFile(file);

    // The merged style fields survive parsing untouched.
    expect(parsed?.schema.vertices).toStrictEqual(file.schema.vertices);
    expect(parsed?.schema.edges).toStrictEqual(file.schema.edges);
  });
});

describe("golden Exported Connection File export is stable", () => {
  beforeEach(() => {
    // The proxied `url` is derived from the page's own path, so pin one
    // behind a reverse-proxy prefix.
    stubDocumentUrl("https://graph-explorer.example.com/proxy/9250/explorer/");
  });

  test("saveConnectionToFile writes the pinned shape for a proxy connection", async () => {
    // A byte-for-byte compare against the captured bytes. The fixture is a
    // `.txt` so the formatter leaves it alone, letting this pin the writer's
    // exact serialization — values, field order, and whitespace.
    expect(await exportConnectionFileText(fixedExportInput())).toBe(
      exportGoldenLegacyUrlProxy,
    );
  });

  test("saveConnectionToFile writes the pinned shape for a direct connection", async () => {
    const input: ConnectionWithSchema = {
      ...fixedExportInput(),
      id: createConnectionId("44444444-4444-4444-8444-444444444444"),
      displayLabel: "Golden Neptune (direct)",
      connection: {
        graphDbUrl: "https://neptune.example.com:8182",
        queryEngine: "sparql",
        proxyConnection: false,
      },
    };

    expect(await exportConnectionFileText(input)).toBe(
      exportGoldenLegacyUrlDirect,
    );
  });

  test("the export writes each schema type with only its schema fields", async () => {
    const savedConnection = {
      id: createConnectionId("77777777-7777-4777-8777-777777777777"),
      displayLabel: "Golden Neptune (schema types)",
      connection: {
        graphDbUrl: "https://neptune.example.com:8182",
        queryEngine: "sparql" as const,
        proxyConnection: true,
      },
    };
    const personAttribute = {
      name: "name",
      dataType: "String",
      displayLabel: "Stale",
    };
    const schema = {
      vertices: [
        {
          type: createVertexType("person"),
          displayLabel: "Stale",
          attributes: [personAttribute],
        },
        {
          type: createVertexType("airport"),
          attributes: [{ name: "code", dataType: "String" }],
        },
      ],
      edges: [
        {
          type: createEdgeType("route"),
          displayLabel: "Stale",
          attributes: [{ name: "dist", dataType: "Int" }],
        },
      ],
      prefixes: [
        {
          prefix: "rdf" as RdfPrefix,
          uri: "http://www.w3.org/1999/02/22-rdf-syntax-ns#" as IriNamespace,
        },
      ],
      lastUpdate: new Date("2024-01-01T12:30:00.000Z"),
      edgeConnections: [
        {
          edgeType: createEdgeType("route"),
          sourceVertexType: createVertexType("airport"),
          targetVertexType: createVertexType("airport"),
          count: 3,
        },
      ],
    };

    expect(
      await exportConnectionFileText(
        prepareConnectionForExport(savedConnection, schema),
      ),
    ).toBe(exportGoldenSchemaTypes);
  });

  test("a v3.3.2 file with merged style fields re-exports with only schema fields", async () => {
    const parsed = parseConnectionFile(JSON.parse(v332MergedStyles));
    if (!parsed) {
      throw new Error("the v3.3.2 fixture did not parse");
    }

    expect(
      await exportConnectionFileText(
        prepareConnectionForExport(
          {
            // Import assigns a new id, so the re-export carries one the file never had.
            id: createConnectionId("99999999-9999-4999-8999-999999999999"),
            displayLabel: parsed.displayLabel,
            connection: transformLegacyConnection(parsed.connection),
          },
          parsed.schema,
        ),
      ),
    ).toBe(exportGoldenFromV332);
  });
});

/**
 * A fully specified, deterministic input for the export golden. Every field is
 * pinned so the serialized output is stable across runs.
 */
function fixedExportInput(): ConnectionWithSchema {
  return {
    id: createConnectionId("33333333-3333-4333-8333-333333333333"),
    displayLabel: "Golden Neptune",
    connection: {
      graphDbUrl: "https://neptune.example.com:8182",
      queryEngine: "gremlin",
      proxyConnection: true,
      awsAuthEnabled: true,
      awsRegion: "us-west-2",
      serviceType: "neptune-db",
    },
    schema: {
      vertices: [
        {
          type: createVertexType("airport"),
          displayLabel: "Airport",
          attributes: [{ name: "code", dataType: "String" }],
        },
      ],
      edges: [
        {
          type: createEdgeType("route"),
          attributes: [{ name: "dist", dataType: "Int" }],
        },
      ],
      prefixes: [
        {
          prefix: "rdf" as RdfPrefix,
          uri: "http://www.w3.org/1999/02/22-rdf-syntax-ns#" as IriNamespace,
        },
      ],
      lastUpdate: new Date("2024-01-01T12:30:00.000Z"),
    },
  };
}
