import { describe, expect, test } from "vite-plus/test";

import { createVertexType, createEdgeType } from "@/core/entities";
import { FileEnvelopeError } from "@/core/fileEnvelope";
import {
  resolveVertexColors,
  resolveVertexStyle,
} from "@/core/StateProvider/graphStyles";

import {
  parseStylingPayload,
  parseStylingPayloadForVersion,
  StylingParseError,
} from "./stylingParser";

/** Parses, asserting failure, and returns the thrown issues for inspection. */
function parseExpectingIssues(rawData: unknown) {
  try {
    parseStylingPayload(rawData);
  } catch (error) {
    if (error instanceof StylingParseError) {
      return error.issues;
    }
    throw error;
  }
  throw new Error("Expected parseStylingPayload to throw");
}

describe("style enum validation", () => {
  const SHAPES = [
    "rectangle",
    "roundrectangle",
    "ellipse",
    "triangle",
    "pentagon",
    "hexagon",
    "heptagon",
    "octagon",
    "star",
    "barrel",
    "diamond",
    "vee",
    "rhomboid",
    "tag",
    "round-rectangle",
    "round-triangle",
    "round-diamond",
    "round-pentagon",
    "round-hexagon",
    "round-heptagon",
    "round-octagon",
    "round-tag",
    "cut-rectangle",
    "concave-hexagon",
  ];
  const LINE_STYLES = ["solid", "dashed", "dotted"];
  const ARROW_STYLES = [
    "triangle",
    "triangle-tee",
    "circle-triangle",
    "triangle-cross",
    "triangle-backcurve",
    "tee",
    "vee",
    "square",
    "circle",
    "diamond",
    "none",
  ];

  test.each(SHAPES)("accepts shape %s", shape => {
    const result = parseStylingPayload({
      vertices: { A: { shape } },
      edges: {},
    });
    expect(result.vertexStyles.get(createVertexType("A"))!.shape).toBe(shape);
  });

  test("drops an unknown shape, listing the valid options", () => {
    const result = parseStylingPayload({
      vertices: { A: { shape: "blob", color: "#000" } },
      edges: {},
    });
    expect(result.droppedFields).toStrictEqual([
      {
        entityType: "vertex",
        typeName: "A",
        field: "shape",
        value: "blob",
        // Zod's default enum message enumerates the accepted values, which is
        // more useful to the user than a generic "not a valid option".
        message: expect.stringContaining("ellipse"),
      },
    ]);
    expect(result.vertexStyles.get(createVertexType("A"))).toStrictEqual({
      type: createVertexType("A"),
      color: "#000",
    });
  });

  test.each(LINE_STYLES)("accepts border line style %s", borderStyle => {
    const result = parseStylingPayload({
      vertices: { A: { borderStyle } },
      edges: {},
    });
    expect(result.vertexStyles.get(createVertexType("A"))!.borderStyle).toBe(
      borderStyle,
    );
  });

  test.each(ARROW_STYLES)("accepts arrow style %s", sourceArrowStyle => {
    const result = parseStylingPayload({
      vertices: {},
      edges: { A: { sourceArrowStyle } },
    });
    expect(result.edgeStyles.get(createEdgeType("A"))!.sourceArrowStyle).toBe(
      sourceArrowStyle,
    );
  });

  test("drops an unknown arrow style", () => {
    const result = parseStylingPayload({
      vertices: {},
      edges: { A: { sourceArrowStyle: "swoosh" } },
    });
    expect(result.droppedFields).toStrictEqual([
      {
        entityType: "edge",
        typeName: "A",
        field: "sourceArrowStyle",
        value: "swoosh",
        message: expect.any(String),
      },
    ]);
    expect(result.edgeStyles.has(createEdgeType("A"))).toBe(false);
  });
});

describe("parseStylingPayload", () => {
  test("throws a general issue for non-object input", () => {
    for (const input of [null, "string", 42, undefined]) {
      const issues = parseExpectingIssues(input);
      expect(issues[0].location).toBe("(file)");
    }
  });

  test("throws when vertices/edges keys are missing", () => {
    expect(parseExpectingIssues({})[0].location).toBe("vertices");
    expect(parseExpectingIssues({ vertices: {} })[0].location).toBe("edges");
    expect(parseExpectingIssues({ edges: {} })[0].location).toBe("vertices");
  });

  test("throws a general issue when vertices is not an object", () => {
    const issues = parseExpectingIssues({ vertices: [], edges: {} });
    expect(issues[0]).toMatchObject({ location: "vertices" });
  });

  test("throws a general issue when edges is not an object", () => {
    const issues = parseExpectingIssues({ vertices: {}, edges: [] });
    expect(issues[0]).toMatchObject({ location: "edges" });
  });

  test("drops a non-object entry and reports it", () => {
    const result = parseStylingPayload({
      vertices: { A: 42 },
      edges: {},
    });
    expect(result.droppedFields).toStrictEqual([
      {
        entityType: "vertex",
        typeName: "A",
        field: "(entry)",
        value: 42,
        // Zod's default type message names both the expected and received types.
        message: expect.stringContaining("received number"),
      },
    ]);
    expect(result.vertexStyles.size).toBe(0);
  });

  test("parses empty vertices and edges", () => {
    const result = parseStylingPayload({ vertices: {}, edges: {} });
    expect(result).toStrictEqual({
      vertexStyles: new Map(),
      edgeStyles: new Map(),
      droppedFields: [],
    });
  });

  test("parses valid vertex entry with all fields", () => {
    const result = parseStylingPayload({
      vertices: {
        Person: {
          color: "#ff0000",
          colorToken: "blue-strong",
          displayLabel: "Human",
          icon: "lucide:user",
          iconImageType: "image/svg+xml",
          displayNameAttribute: "name",
          longDisplayNameAttribute: "fullName",
          shape: "ellipse",
          backgroundOpacity: 0.5,
          borderWidth: 2,
          borderColor: "#000000",
          borderStyle: "dashed",
        },
      },
      edges: {},
    });

    expect(result.vertexStyles.size).toBe(1);
    const personStyle = result.vertexStyles.get(createVertexType("Person"));
    expect(personStyle).toStrictEqual({
      type: createVertexType("Person"),
      color: "#ff0000",
      colorToken: "blue-strong",
      displayLabel: "Human",
      iconUrl: "lucide:user",
      iconImageType: "image/svg+xml",
      displayNameAttribute: "name",
      longDisplayNameAttribute: "fullName",
      shape: "ellipse",
      backgroundOpacity: 0.5,
      borderWidth: 2,
      borderColor: "#000000",
      borderStyle: "dashed",
    });
  });

  test("renames icon field to iconUrl at the storage-model seam", () => {
    const result = parseStylingPayload({
      vertices: { Airport: { icon: "data:image/png;base64,iVBOR" } },
      edges: {},
    });

    const style = result.vertexStyles.get(createVertexType("Airport"));
    expect(style!.iconUrl).toBe("data:image/png;base64,iVBOR");
    expect("icon" in style!).toBe(false);
  });

  test("ignores iconUrl as it is not a file field, preventing allowlist bypass", () => {
    // The file format uses `icon`; `iconUrl` is the internal storage name. A
    // file supplying `iconUrl` directly (e.g. a remote URL to dodge the icon
    // allowlist) is stripped silently and never reaches storage.
    const result = parseStylingPayload({
      vertices: { Airport: { iconUrl: "http://evil.example/x.svg" } },
      edges: {},
    });

    expect(result.vertexStyles.has(createVertexType("Airport"))).toBe(false);
  });

  test("parses valid edge entry with all fields", () => {
    const result = parseStylingPayload({
      vertices: {},
      edges: {
        knows: {
          displayLabel: "Knows",
          displayNameAttribute: "since",
          labelColor: "#333333",
          labelBackgroundOpacity: 0.8,
          labelBorderColor: "#444444",
          labelBorderStyle: "solid",
          labelBorderWidth: 1,
          lineColor: "#555555",
          lineThickness: 3,
          lineStyle: "dotted",
          sourceArrowStyle: "none",
          targetArrowStyle: "vee",
        },
      },
    });

    expect(result.edgeStyles.size).toBe(1);
    const knowsStyle = result.edgeStyles.get(createEdgeType("knows"));
    expect(knowsStyle).toStrictEqual({
      type: createEdgeType("knows"),
      displayLabel: "Knows",
      displayNameAttribute: "since",
      labelColor: "#333333",
      labelBackgroundOpacity: 0.8,
      labelBorderColor: "#444444",
      labelBorderStyle: "solid",
      labelBorderWidth: 1,
      lineColor: "#555555",
      lineThickness: 3,
      lineStyle: "dotted",
      sourceArrowStyle: "none",
      targetArrowStyle: "vee",
    });
  });

  test("drops each invalid field and keeps the rest of the entry", () => {
    const result = parseStylingPayload({
      vertices: {
        Airport: {
          color: "#ff0000",
          shape: "invalid-shape",
          backgroundOpacity: "not-a-number",
        },
      },
      edges: {},
    });

    expect(result.vertexStyles.get(createVertexType("Airport"))).toStrictEqual({
      type: createVertexType("Airport"),
      color: "#ff0000",
    });
    expect(result.droppedFields).toStrictEqual([
      {
        entityType: "vertex",
        typeName: "Airport",
        field: "shape",
        value: "invalid-shape",
        message: expect.any(String),
      },
      {
        entityType: "vertex",
        typeName: "Airport",
        field: "backgroundOpacity",
        value: "not-a-number",
        message: expect.any(String),
      },
    ]);
  });

  test("ignores unknown fields without reporting them", () => {
    const result = parseStylingPayload({
      vertices: {
        Person: { colour: "#ff0000", colr: "blue", color: "#00ff00" },
      },
      edges: {},
    });

    // Known `color` survives; the misspelled `colour`/`colr` are stripped.
    expect(result.vertexStyles.get(createVertexType("Person"))).toStrictEqual({
      type: createVertexType("Person"),
      color: "#00ff00",
    });
    expect(result.droppedFields).toStrictEqual([]);
  });

  test("imports a same-version file from a newer build, ignoring its new fields", () => {
    // Forward compat: additive changes ship as new optional fields without
    // bumping the version, so an older build sees the same version with extra
    // keys it does not know. It keeps what it recognizes and ignores the rest.
    const result = parseStylingPayload({
      vertices: {
        Person: { color: "#abc", glow: true, animationMs: 300 },
      },
      edges: {},
    });

    expect(result.vertexStyles.get(createVertexType("Person"))).toStrictEqual({
      type: createVertexType("Person"),
      color: "#abc",
    });
    expect(result.droppedFields).toStrictEqual([]);
  });

  test("drops entries with no recognized fields", () => {
    const result = parseStylingPayload({
      vertices: {
        Ghost: { bogus: "value" },
      },
      edges: {},
    });

    expect(result.vertexStyles.has(createVertexType("Ghost"))).toBe(false);
  });

  describe("icon allowlist", () => {
    test("accepts lucide: prefix with valid name", () => {
      const result = parseStylingPayload({
        vertices: { A: { icon: "lucide:arrow-right" } },
        edges: {},
      });
      expect(result.vertexStyles.get(createVertexType("A"))!.iconUrl).toBe(
        "lucide:arrow-right",
      );
    });

    // The uploader accepts any `image/*` the browser reports (`accept="image/*"`)
    // and stores the resulting `data:` URI verbatim, so the allowlist must admit
    // any image subtype — not just a fixed set — or the app rejects its own
    // exports on re-import. These cover the common and the uncommon-but-valid.
    test.each([
      "data:image/svg+xml;base64,PHN2Zz4=",
      "data:image/png;base64,iVBORw0KGgo=",
      "data:image/bmp;base64,Qk0eAAAA",
      "data:image/x-icon;base64,AAABAAEAEBA=",
    ])("accepts the data:image URI %s", dataUri => {
      const result = parseStylingPayload({
        vertices: { A: { icon: dataUri } },
        edges: {},
      });
      expect(result.vertexStyles.get(createVertexType("A"))!.iconUrl).toBe(
        dataUri,
      );
    });

    test.each([
      "data:text/html;base64,PHNjcmlwdD4=",
      "data:application/json;base64,e30=",
    ])("drops non-image data URIs like %s", icon => {
      const result = parseStylingPayload({
        vertices: { A: { icon } },
        edges: {},
      });
      expect(result.droppedFields).toStrictEqual([
        {
          entityType: "vertex",
          typeName: "A",
          field: "icon",
          value: icon,
          message: expect.stringContaining("allowlist"),
        },
      ]);
      expect(result.vertexStyles.has(createVertexType("A"))).toBe(false);
    });

    test("drops http:// URLs (no outbound requests from imports)", () => {
      const result = parseStylingPayload({
        vertices: { A: { icon: "http://example.com/icon.png" } },
        edges: {},
      });
      expect(result.droppedFields).toStrictEqual([
        {
          entityType: "vertex",
          typeName: "A",
          field: "icon",
          value: "http://example.com/icon.png",
          message: expect.stringContaining("allowlist"),
        },
      ]);
      expect(result.vertexStyles.has(createVertexType("A"))).toBe(false);
    });

    test("drops https:// URLs (no outbound requests from imports)", () => {
      const result = parseStylingPayload({
        vertices: { A: { icon: "https://cdn.example.com/icon.svg" } },
        edges: {},
      });
      expect(result.droppedFields).toStrictEqual([
        {
          entityType: "vertex",
          typeName: "A",
          field: "icon",
          value: "https://cdn.example.com/icon.svg",
          message: expect.stringContaining("allowlist"),
        },
      ]);
      expect(result.vertexStyles.has(createVertexType("A"))).toBe(false);
    });

    test("drops bare icon names", () => {
      const result = parseStylingPayload({
        vertices: { A: { icon: "user" } },
        edges: {},
      });
      expect(result.vertexStyles.has(createVertexType("A"))).toBe(false);
      expect(result.droppedFields[0]).toStrictEqual({
        entityType: "vertex",
        typeName: "A",
        field: "icon",
        value: "user",
        message: expect.stringContaining("allowlist"),
      });
    });

    test("reports the rejected value", () => {
      const result = parseStylingPayload({
        vertices: { A: { icon: "https://evil.example/x.svg" } },
        edges: {},
      });
      expect(result.droppedFields[0].value).toBe("https://evil.example/x.svg");
    });

    test("drops iconImageType along with an invalid icon", () => {
      const result = parseStylingPayload({
        vertices: {
          A: {
            icon: "https://x.example/i.png",
            iconImageType: "image/png",
            color: "#000",
          },
        },
        edges: {},
      });
      expect(result.vertexStyles.get(createVertexType("A"))).toStrictEqual({
        type: createVertexType("A"),
        color: "#000",
      });
      expect(result.droppedFields).toStrictEqual([
        {
          entityType: "vertex",
          typeName: "A",
          field: "icon",
          value: "https://x.example/i.png",
          message: expect.stringContaining("allowlist"),
        },
        {
          entityType: "vertex",
          typeName: "A",
          field: "iconImageType",
          value: "image/png",
          message: "left out with the icon, which isn't valid",
        },
      ]);
    });

    test("reports both an invalid icon and an invalid iconImageType with their own messages", () => {
      const result = parseStylingPayload({
        vertices: {
          A: {
            icon: "https://x.example/i.png",
            iconImageType: 5,
            color: "#000",
          },
        },
        edges: {},
      });
      expect(result.vertexStyles.get(createVertexType("A"))).toStrictEqual({
        type: createVertexType("A"),
        color: "#000",
      });
      expect(result.droppedFields).toStrictEqual([
        {
          entityType: "vertex",
          typeName: "A",
          field: "icon",
          value: "https://x.example/i.png",
          message: expect.stringContaining("allowlist"),
        },
        {
          entityType: "vertex",
          typeName: "A",
          field: "iconImageType",
          value: 5,
          message: "Invalid input: expected string, received number",
        },
      ]);
    });

    test("reports no iconImageType when the file supplied none with an invalid icon", () => {
      const result = parseStylingPayload({
        vertices: { A: { icon: "https://x.example/i.png", color: "#000" } },
        edges: {},
      });
      expect(result.droppedFields.map(dropped => dropped.field)).toStrictEqual([
        "icon",
      ]);
    });

    test("keeps a valid icon when only iconImageType is invalid", () => {
      const result = parseStylingPayload({
        vertices: { A: { icon: "lucide:user", iconImageType: 5 } },
        edges: {},
      });
      expect(result.vertexStyles.get(createVertexType("A"))).toStrictEqual({
        type: createVertexType("A"),
        iconUrl: "lucide:user",
      });
      expect(result.droppedFields).toStrictEqual([
        {
          entityType: "vertex",
          typeName: "A",
          field: "iconImageType",
          value: 5,
          message: expect.any(String),
        },
      ]);
    });

    test("takes iconImageType from a data URI icon when the file's value is invalid", () => {
      const icon = "data:image/png;base64,iVBORw0KGgo=";
      const result = parseStylingPayload({
        vertices: { A: { icon, iconImageType: 5 } },
        edges: {},
      });
      expect(result.vertexStyles.get(createVertexType("A"))).toStrictEqual({
        type: createVertexType("A"),
        iconUrl: icon,
        iconImageType: "image/png",
      });
      expect(result.droppedFields).toStrictEqual([
        {
          entityType: "vertex",
          typeName: "A",
          field: "iconImageType",
          value: 5,
          message: "isn't valid, so it's taken from the icon instead",
        },
      ]);
    });

    test("drops javascript: protocol", () => {
      const result = parseStylingPayload({
        vertices: { A: { icon: "javascript:alert(1)" } },
        edges: {},
      });
      expect(result.droppedFields).toStrictEqual([
        {
          entityType: "vertex",
          typeName: "A",
          field: "icon",
          value: "javascript:alert(1)",
          message: expect.stringContaining("allowlist"),
        },
      ]);
      expect(result.vertexStyles.has(createVertexType("A"))).toBe(false);
    });

    test("drops lucide: with invalid characters", () => {
      const result = parseStylingPayload({
        vertices: { A: { icon: "lucide:<script>" } },
        edges: {},
      });
      expect(result.droppedFields).toStrictEqual([
        {
          entityType: "vertex",
          typeName: "A",
          field: "icon",
          value: "lucide:<script>",
          message: expect.stringContaining("allowlist"),
        },
      ]);
      expect(result.vertexStyles.has(createVertexType("A"))).toBe(false);
    });

    test("drops trailing junk after an otherwise-valid lucide name", () => {
      const result = parseStylingPayload({
        vertices: { A: { icon: 'lucide:arrow-right"><script>' } },
        edges: {},
      });
      expect(result.droppedFields).toStrictEqual([
        {
          entityType: "vertex",
          typeName: "A",
          field: "icon",
          value: 'lucide:arrow-right"><script>',
          message: expect.stringContaining("allowlist"),
        },
      ]);
      expect(result.vertexStyles.has(createVertexType("A"))).toBe(false);
    });
  });

  // A color is a value, never a reference: non-color values are dropped (see
  // the icon allowlist above).
  describe("color validation", () => {
    test.each([
      ["vertices", "A", "color"],
      ["vertices", "A", "borderColor"],
      ["edges", "knows", "labelColor"],
      ["edges", "knows", "labelBorderColor"],
      ["edges", "knows", "lineColor"],
    ] as const)("drops a url reference in %s %s %s", (kind, name, field) => {
      const value = "url(http://other.example/x.svg#p)";
      const result = parseStylingPayload({
        vertices: kind === "vertices" ? { [name]: { [field]: value } } : {},
        edges: kind === "edges" ? { [name]: { [field]: value } } : {},
      });
      expect(result.vertexStyles.size + result.edgeStyles.size).toBe(0);
      expect(result.droppedFields[0]).toStrictEqual({
        entityType: kind === "vertices" ? "vertex" : "edge",
        typeName: name,
        field,
        value,
        message: expect.stringContaining("color"),
      });
    });

    test("drops a lone surrogate", () => {
      const result = parseStylingPayload({
        vertices: { A: { color: "\uD800" } },
        edges: {},
      });
      expect(result.droppedFields).toStrictEqual([
        {
          entityType: "vertex",
          typeName: "A",
          field: "color",
          value: "\uD800",
          message: expect.stringContaining("color"),
        },
      ]);
      expect(result.vertexStyles.has(createVertexType("A"))).toBe(false);
    });

    test.each(["#128EE5", "rgb(1, 2, 3)", "hsl(10, 20%, 30%)", "red"])(
      "accepts the color %s",
      color => {
        const result = parseStylingPayload({
          vertices: { A: { color, borderColor: color } },
          edges: { knows: { lineColor: color, labelColor: color } },
        });
        expect(result.vertexStyles.get(createVertexType("A"))!.color).toBe(
          color,
        );
        expect(result.edgeStyles.get(createEdgeType("knows"))!.lineColor).toBe(
          color,
        );
      },
    );

    test("names every accepted form in the rejection message", () => {
      const result = parseStylingPayload({
        vertices: { A: { color: "nope" } },
        edges: {},
      });
      expect(result.droppedFields[0].message).toBe(
        "value is not a color (hex, rgb(), hsl(), hwb(), or a color name)",
      );
    });

    // Padding makes a color unreadable to the renderers, so it is stored trimmed.
    test("trims a color with surrounding whitespace", () => {
      const result = parseStylingPayload({
        vertices: {},
        edges: { knows: { labelColor: " #fff " } },
      });
      expect(result.edgeStyles.get(createEdgeType("knows"))!.labelColor).toBe(
        "#fff",
      );
    });

    // Older files may carry an empty color, which the load transform drops so
    // the app default applies.
    test.each(["", "   "])("still accepts the blank color %j", color => {
      const result = parseStylingPayload({
        vertices: { A: { color } },
        edges: {},
      });
      expect(result.vertexStyles.get(createVertexType("A"))!.color).toBe("");
    });
  });

  describe("iconImageType", () => {
    // Mirrors storage's loose `string`: the upload seam fills it from the
    // browser's `file.type`, which can be any `image/*` the OS reports, so any
    // string is preserved rather than rejected against a fixed list. It is not a
    // security boundary — see the styling-file-format ADR.
    test.each([
      "image/svg+xml",
      "image/png",
      "image/bmp",
      "image/avif",
      "image/x-icon",
    ])("preserves the stored MIME type %s", mime => {
      const result = parseStylingPayload({
        vertices: { A: { iconImageType: mime } },
        edges: {},
      });
      expect(
        result.vertexStyles.get(createVertexType("A"))!.iconImageType,
      ).toBe(mime);
    });
  });

  test("reports every dropped field across types and keeps the valid ones", () => {
    const result = parseStylingPayload({
      vertices: {
        Person: { color: "#aaa", shape: "star" },
        Airport: { color: 123, shape: "ellipse" },
      },
      edges: {
        route: { lineColor: "#bbb", lineStyle: "nope" },
      },
    });

    expect(result.vertexStyles.get(createVertexType("Person"))).toStrictEqual({
      type: createVertexType("Person"),
      color: "#aaa",
      shape: "star",
    });
    expect(result.vertexStyles.get(createVertexType("Airport"))).toStrictEqual({
      type: createVertexType("Airport"),
      shape: "ellipse",
    });
    expect(result.edgeStyles.get(createEdgeType("route"))).toStrictEqual({
      type: createEdgeType("route"),
      lineColor: "#bbb",
    });
    expect(result.droppedFields).toStrictEqual([
      {
        entityType: "vertex",
        typeName: "Airport",
        field: "color",
        value: 123,
        message: expect.any(String),
      },
      {
        entityType: "edge",
        typeName: "route",
        field: "lineStyle",
        value: "nope",
        message: expect.any(String),
      },
    ]);
  });

  describe("prototype pollution resistance", () => {
    test("__proto__ as a type name is safely dropped by zod record parsing", () => {
      // Zod's record parser creates null-prototype objects, stripping __proto__
      // keys. This is the desired security behavior: even if a malicious file
      // contains __proto__ as a type name, it never reaches our entry parser.
      const input = JSON.parse(
        '{"vertices":{"__proto__":{"color":"#fff"}},"edges":{}}',
      );
      const result = parseStylingPayload(input);

      expect(result.vertexStyles.has(createVertexType("__proto__"))).toBe(
        false,
      );
      // Confirm no actual prototype pollution
      const plain = {} as Record<string, unknown>;
      expect(plain["color"]).toBeUndefined();
    });

    test("__proto__ as a field name is safely dropped by zod record parsing", () => {
      // Same mechanism: zod strips __proto__ from the inner record too.
      // The valid color field still survives.
      const input = JSON.parse(
        '{"vertices":{"A":{"__proto__":"malicious","color":"#000"}},"edges":{}}',
      );
      const result = parseStylingPayload(input);

      expect(result.vertexStyles.get(createVertexType("A"))!.color).toBe(
        "#000",
      );
    });

    test("constructor as a field name is ignored as an unknown field", () => {
      const result = parseStylingPayload({
        vertices: {},
        edges: { A: { constructor: "malicious" } },
      });

      // `constructor` is not a known field, so it is stripped; the entry has no
      // recognized fields and is dropped without rejecting the file.
      expect(result.edgeStyles.has(createEdgeType("A"))).toBe(false);
    });
  });
});

/**
 * BACKWARD COMPATIBILITY — IMPORTED FILES
 *
 * Older versions exported any border width, so the parser keeps accepting
 * widths above the maximum of 6 and leaves clamping to the load transform.
 *
 * DO NOT delete this test without confirming no exported styling file can
 * carry a border width above 6.
 */
describe("backward compatibility: border widths above the maximum", () => {
  test("parses a border width above 6 so loading can clamp it", () => {
    const result = parseStylingPayload({
      vertices: { Person: { borderWidth: 10 } },
      edges: {},
    });

    expect(
      result.vertexStyles.get(createVertexType("Person"))!.borderWidth,
    ).toBe(10);
  });
});

/**
 * BACKWARD COMPATIBILITY — IMPORTED FILES
 *
 * Old shape: a styling file's vertex entry held its colors only as hex strings
 * in `color` and `borderColor`, with no `colorToken`, as in
 * `{ "color": "#e66412", "borderColor": "#e66412" }`. Files saved since the
 * palette picker can also carry a `colorToken`, such as `"blue-strong"`, next
 * to its light-theme hex. A file from a newer build can carry a token this
 * build doesn't know, so the parser leaves that token out, reports it, and
 * keeps the hex.
 *
 * DO NOT delete these tests without a migration for older files.
 */
describe("backward compatibility: vertex colors without a known palette color", () => {
  test("parses hex-only colors with no palette color and draws them", () => {
    const type = createVertexType("Airport");

    const result = parseStylingPayload({
      vertices: { Airport: { color: "#e66412", borderColor: "#0c4a6e" } },
      edges: {},
    });

    const stored = result.vertexStyles.get(type);
    expect(stored).toStrictEqual({
      type,
      color: "#e66412",
      borderColor: "#0c4a6e",
    });
    expect(result.droppedFields).toStrictEqual([]);
    expect(
      resolveVertexColors(resolveVertexStyle(type, stored), "light"),
    ).toStrictEqual({ color: "#e66412", borderColor: "#0c4a6e" });
  });

  test("leaves out a palette color this build doesn't know and draws the hex", () => {
    const type = createVertexType("Airport");

    const result = parseStylingPayload({
      vertices: {
        Airport: {
          colorToken: "mauve",
          color: "#b0649a",
          borderColor: "#b0649a",
          shape: "star",
        },
      },
      edges: {},
    });

    const stored = result.vertexStyles.get(type);
    expect(stored).toStrictEqual({
      type,
      color: "#b0649a",
      borderColor: "#b0649a",
      shape: "star",
    });
    expect(result.droppedFields).toStrictEqual([
      {
        entityType: "vertex",
        typeName: "Airport",
        field: "colorToken",
        value: "mauve",
        message:
          "value is not a palette color this version of Graph Explorer knows",
      },
    ]);
    expect(
      resolveVertexColors(resolveVertexStyle(type, stored), "light"),
    ).toStrictEqual({ color: "#b0649a", borderColor: "#b0649a" });
  });
});

describe("parseStylingPayloadForVersion", () => {
  test("dispatches generation 1 to the current parser", () => {
    const result = parseStylingPayloadForVersion(1, {
      vertices: { A: { color: "#000" } },
      edges: {},
    });

    expect(result.vertexStyles.get(createVertexType("A"))!.color).toBe("#000");
  });

  test("throws loudly for a generation with no parser", () => {
    expect(() =>
      parseStylingPayloadForVersion(2, { vertices: {}, edges: {} }),
    ).toThrow(
      new FileEnvelopeError("No styling parser for format generation 2"),
    );
  });
});
