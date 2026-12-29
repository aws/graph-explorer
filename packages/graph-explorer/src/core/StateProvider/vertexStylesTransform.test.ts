import { createStore } from "jotai";
import localforage from "localforage";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { createVertexType, type VertexType } from "@/core/entities";
import { logger } from "@/utils";

import type { ShapeStyle, VertexStyleStorage } from "./graphStyles";

import { atomWithLocalForage, reconcileMapByKey } from "./atomWithLocalForage";
import {
  appDefaultVertexStyle,
  resolveVertexColors,
  resolveVertexStyle,
} from "./graphStyles";
import { loadPersistedAtom } from "./persistedAtomRegistry";
import {
  coerceBrokenShape,
  transformVertexStyles,
} from "./vertexStylesTransform";

function vertexMap(
  entries: Array<[string, Omit<VertexStyleStorage, "type">]>,
): Map<VertexType, VertexStyleStorage> {
  return new Map(
    entries.map(([name, fields]) => {
      const type = createVertexType(name);
      return [type, { ...fields, type }];
    }),
  );
}

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * A vertex style's colors are validated as bare optional strings on import
 * (`stylingParser.ts`), so a styling file carrying `"color": ""` is stored
 * verbatim. An empty color is not a color: it overrides the app default through
 * the plain spread in `resolveVertexStyle`, and every consumer then renders
 * nothing for it — a node with no background, an icon that falls back to black.
 * Blank colors are therefore dropped at load time, letting the default apply.
 *
 * DO NOT delete these tests without confirming no stored or importable style
 * can carry a blank color.
 */
describe("backward compatibility: blank colors in storage", () => {
  it("drops an empty color without a warning", () => {
    const styles = vertexMap([["Person", { color: "" }]]);

    const result = transformVertexStyles(styles);

    expect(result.get(createVertexType("Person"))).toStrictEqual({
      type: createVertexType("Person"),
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  // Dropping the field rather than substituting a value is what lets the style
  // keep following the app default, so assert the resolved outcome too.
  it("resolves a dropped color to the app default", () => {
    const type = createVertexType("Person");
    const styles = vertexMap([["Person", { color: "", borderColor: "" }]]);

    const resolved = resolveVertexStyle(
      type,
      transformVertexStyles(styles).get(type),
    );

    expect(resolved.color).toBe(appDefaultVertexStyle.color);
    expect(resolved.borderColor).toBe(appDefaultVertexStyle.borderColor);
  });

  // Older versions stored imported colors as written, padding included.
  it("trims a padded color without a warning", () => {
    const styles = vertexMap([
      ["Person", { color: " #fff", borderColor: "red " }],
    ]);

    const result = transformVertexStyles(styles);

    expect(result.get(createVertexType("Person"))).toStrictEqual({
      type: createVertexType("Person"),
      color: "#fff",
      borderColor: "red",
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("drops a whitespace-only border color", () => {
    const styles = vertexMap([["Person", { borderColor: "   " }]]);

    const result = transformVertexStyles(styles);

    expect(result.get(createVertexType("Person"))).toStrictEqual({
      type: createVertexType("Person"),
    });
  });

  it("keeps the other fields of an entry with a blank color", () => {
    const styles = vertexMap([
      ["Person", { color: "", shape: "hexagon", iconUrl: "lucide:user" }],
    ]);

    const result = transformVertexStyles(styles);

    expect(result.get(createVertexType("Person"))).toStrictEqual({
      type: createVertexType("Person"),
      shape: "hexagon",
      iconUrl: "lucide:user",
    });
  });

  // An empty iconUrl means "no icon", so it must survive.
  it("leaves an empty icon url alone", () => {
    const styles = vertexMap([["Person", { iconUrl: "" }]]);

    const result = transformVertexStyles(styles);

    expect(result.get(createVertexType("Person"))).toStrictEqual({
      type: createVertexType("Person"),
      iconUrl: "",
    });
  });

  it("passes usable colors through by reference", () => {
    const styles = vertexMap([
      ["Person", { color: "#FF0000", borderColor: "#00FF00" }],
    ]);

    expect(transformVertexStyles(styles)).toBe(styles);
  });
});

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * A hand-edited or restored file could have stored a value that is not a
 * color; it is dropped at load and the app default applies.
 *
 * DO NOT delete or weaken these tests without confirming that no stored style
 * can hold a value that is not a color.
 */
describe("backward compatibility: colors that are not colors in storage", () => {
  it.each([
    ["color", "url(http://other.example/x.svg#p)"],
    ["borderColor", "var(--x)"],
    ["borderColor", "not a color"],
    ["color", "#fff\uD800"],
  ] as const)("drops an unusable %s of %j", (field, value) => {
    const styles = vertexMap([["Person", { [field]: value, shape: "star" }]]);

    const stored = transformVertexStyles(styles).get(
      createVertexType("Person"),
    );

    expect(stored).toStrictEqual({
      type: createVertexType("Person"),
      shape: "star",
    });
    expect(logger.warn).toHaveBeenCalled();
  });

  it("warns with the start of an unusable color", () => {
    const value = `url(http://other.example/${"x".repeat(200)})`;
    const styles = vertexMap([["Person", { color: value }]]);

    transformVertexStyles(styles);

    expect(logger.warn).toBeCalledWith(
      `[vertex-styles] Unsupported color "${value.slice(0, 100)}" in color for type "Person", using the default`,
    );
  });

  // The color drop, icon drop, and shape coercion each build on the previous
  // result, so one entry needing all three must keep every fix.
  it("drops a color and an icon and coerces a shape in one entry", () => {
    const styles = vertexMap([
      [
        "Person",
        {
          color: "var(--x)",
          borderColor: "#00FF00",
          iconUrl: "https://example.test/a.png",
          iconImageType: "image/png",
          shape: "round-hexagon",
        },
      ],
    ]);

    const stored = transformVertexStyles(styles).get(
      createVertexType("Person"),
    );

    expect(stored).toStrictEqual({
      type: createVertexType("Person"),
      borderColor: "#00FF00",
      shape: "hexagon",
    });
  });

  it("leaves other vertex types alone", () => {
    const styles = vertexMap([
      ["Person", { color: "var(--x)" }],
      ["City", { color: "#FF0000" }],
    ]);

    const result = transformVertexStyles(styles);

    expect(result.get(createVertexType("City"))).toBe(
      styles.get(createVertexType("City")),
    );
  });
});

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * Remote icon urls were never writable through the app (uploads are always
 * `data:` urls, imports are allowlisted), but a hand-edited file could have
 * stored one. Rendering them would make style config issue network requests,
 * so they are dropped at load and the default icon applies instead.
 *
 * DO NOT delete or weaken these tests without confirming that no stored style
 * can hold an icon outside the allowlist.
 */
describe("backward compatibility: icon values outside the allowlist", () => {
  it.each([
    ["a remote raster url", "https://example.test/a.png", "image/png"],
    ["a remote svg url", "https://example.test/a.svg", "image/svg+xml"],
    ["a relative url", "/icons/a.png", "image/png"],
    ["a lone surrogate", "data:image/png;base64,AAA\uD800BBB", "image/png"],
  ])("drops %s so the default icon applies", (_, iconUrl, iconImageType) => {
    const styles = vertexMap([
      ["Person", { iconUrl, iconImageType, color: "#FF0000" }],
    ]);

    const stored = transformVertexStyles(styles).get(
      createVertexType("Person"),
    );

    expect(stored).toStrictEqual({
      type: createVertexType("Person"),
      color: "#FF0000",
    });
    expect(
      resolveVertexStyle(createVertexType("Person"), stored),
    ).toMatchObject({
      iconUrl: appDefaultVertexStyle.iconUrl,
      iconImageType: appDefaultVertexStyle.iconImageType,
    });
    expect(logger.warn).toHaveBeenCalled();
  });

  it("passes allowlisted icons through by reference", () => {
    const styles = vertexMap([
      ["Lucide", { iconUrl: "lucide:user" }],
      ["Upload", { iconUrl: "data:image/png;base64,QUJD" }],
    ]);

    expect(transformVertexStyles(styles)).toBe(styles);
  });
});

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * Old shape: a stored vertex style held its colors only as hex strings in
 * `color` and `borderColor`, with no `colorToken`, as in
 * `{ type, color: "#e66412", borderColor: "#e66412" }`. Since the palette
 * picker, a style can also store a `colorToken`, such as `"blue-strong"`, and
 * keeps the token's light-theme hex in `color` and `borderColor`. A newer
 * build can store a token this build doesn't know, such as a hue it added, so
 * the load drops that token and the type draws its saved hex. An older build
 * keeps a stored token when it saves a new hex, so the load also drops a token
 * whose light-theme hex no longer matches both saved colors.
 *
 * DO NOT delete these tests without a migration that rewrites stored styles.
 */
describe("backward compatibility: vertex colors stored without a known palette color", () => {
  beforeEach(async () => {
    await localforage.clear();
  });

  it("loads hex-only colors unchanged and draws them", () => {
    const type = createVertexType("Airport");
    const styles = vertexMap([
      ["Airport", { color: "#e66412", borderColor: "#0c4a6e" }],
    ]);

    const result = transformVertexStyles(styles);

    expect(result).toBe(styles);
    expect(
      resolveVertexColors(resolveVertexStyle(type, result.get(type)), "light"),
    ).toStrictEqual({ color: "#e66412", borderColor: "#0c4a6e" });
  });

  it("keeps a palette color this build knows", () => {
    const styles = vertexMap([
      [
        "Airport",
        { colorToken: "blue-strong", color: "#1d5fa1", borderColor: "#1d5fa1" },
      ],
    ]);

    expect(transformVertexStyles(styles)).toBe(styles);
  });

  it("drops a palette color this build doesn't know, keeps the rest, and draws the saved hex", async () => {
    const store = createStore();
    const key = "test-vertex-styles-unknown-token";
    const airport = createVertexType("Airport");
    const city = createVertexType("City");
    await localforage.setItem(
      key,
      new Map([
        [
          airport,
          {
            type: airport,
            colorToken: "mauve",
            color: "#b0649a",
            borderColor: "#b0649a",
            shape: "star",
          },
        ],
        [
          city,
          {
            type: city,
            colorToken: "teal",
            color: "#009c83",
            borderColor: "#009c83",
          },
        ],
      ]),
    );

    const atom = await loadPersistedAtom(
      atomWithLocalForage(key, new Map<VertexType, VertexStyleStorage>(), {
        reconcile: reconcileMapByKey,
        transform: transformVertexStyles,
      }),
    );

    const loaded = store.get(atom);
    expect(loaded).toStrictEqual(
      new Map([
        [
          airport,
          {
            type: airport,
            color: "#b0649a",
            borderColor: "#b0649a",
            shape: "star",
          },
        ],
        [
          city,
          {
            type: city,
            colorToken: "teal",
            color: "#009c83",
            borderColor: "#009c83",
          },
        ],
      ]),
    );
    expect(
      resolveVertexColors(
        resolveVertexStyle(airport, loaded.get(airport)),
        "light",
      ),
    ).toStrictEqual({ color: "#b0649a", borderColor: "#b0649a" });
    expect(logger.warn).toBeCalledWith(
      '[vertex-styles] Unknown palette color "mauve" for type "Airport", using its saved color',
    );
  });

  // An older build keeps a stored token it doesn't know when its dialog saves,
  // so a hex edit there leaves the token beside a hex it no longer matches.
  it("drops a palette color whose saved hex an older build changed, and draws that hex", async () => {
    const store = createStore();
    const key = "test-vertex-styles-stale-token";
    const airport = createVertexType("Airport");
    await localforage.setItem(
      key,
      new Map([
        [
          airport,
          {
            type: airport,
            colorToken: "red",
            color: "#00ff00",
            borderColor: "#000000",
          },
        ],
      ]),
    );

    const atom = await loadPersistedAtom(
      atomWithLocalForage(key, new Map<VertexType, VertexStyleStorage>(), {
        reconcile: reconcileMapByKey,
        transform: transformVertexStyles,
      }),
    );

    const loaded = store.get(atom);
    expect(loaded).toStrictEqual(
      new Map([
        [airport, { type: airport, color: "#00ff00", borderColor: "#000000" }],
      ]),
    );
    expect(
      resolveVertexColors(
        resolveVertexStyle(airport, loaded.get(airport)),
        "light",
      ),
    ).toStrictEqual({ color: "#00ff00", borderColor: "#000000" });
    expect(logger.warn).toBeCalledWith(
      '[vertex-styles] Palette color "red" for type "Airport" no longer matches its saved color, using its saved color',
    );
  });

  it("drops a palette color left alone by an older build's reset, so the default draws", () => {
    const type = createVertexType("Airport");
    const styles = vertexMap([["Airport", { colorToken: "red" }]]);

    const result = transformVertexStyles(styles);

    expect(result.get(type)).toStrictEqual({ type });
    expect(
      resolveVertexColors(resolveVertexStyle(type, result.get(type)), "light"),
    ).toStrictEqual({
      color: appDefaultVertexStyle.color,
      borderColor: appDefaultVertexStyle.borderColor,
    });
  });
});

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * Vertex styles are persisted to IndexedDB via localForage. Prior to this
 * change, the six round-polygon shapes (round-triangle, round-pentagon,
 * round-hexagon, round-heptagon, round-octagon, round-tag) could be stored
 * via the shape picker (exposed in #1886). These shapes render incorrectly in
 * cytoscape at 24px and are now coerced to their non-round counterpart at
 * load time via a ReadTransform.
 *
 * DO NOT delete or weaken these tests without confirming that the shapes are
 * no longer in the wild or that cytoscape has fixed the rendering defect.
 */
describe("backward compatibility: retired round-polygon shapes in storage", () => {
  beforeEach(async () => {
    await localforage.clear();
  });

  it("coerces a stored broken shape through the full atomWithLocalForage pipeline", async () => {
    const store = createStore();
    const key = "test-vertex-styles-compat";

    const legacyData = new Map<VertexType, VertexStyleStorage>([
      [
        createVertexType("Airport"),
        {
          type: createVertexType("Airport"),
          shape: "round-hexagon",
          color: "#ff0000",
        },
      ],
      [
        createVertexType("City"),
        {
          type: createVertexType("City"),
          shape: "ellipse",
          color: "#00ff00",
        },
      ],
    ]);

    await localforage.setItem(key, legacyData);

    const atom = await loadPersistedAtom(
      atomWithLocalForage(key, new Map<VertexType, VertexStyleStorage>(), {
        reconcile: reconcileMapByKey,
        transform: transformVertexStyles,
      }),
    );

    const value = store.get(atom);

    expect(value.get(createVertexType("Airport"))).toStrictEqual({
      type: createVertexType("Airport"),
      shape: "hexagon",
      color: "#ff0000",
    });
    expect(value.get(createVertexType("City"))).toStrictEqual({
      type: createVertexType("City"),
      shape: "ellipse",
      color: "#00ff00",
    });
  });

  it("does not write back the coerced value to storage", async () => {
    const key = "test-vertex-styles-no-writeback";

    const legacyData = new Map<VertexType, VertexStyleStorage>([
      [
        createVertexType("Airport"),
        {
          type: createVertexType("Airport"),
          shape: "round-tag",
        },
      ],
    ]);

    await localforage.setItem(key, legacyData);

    await loadPersistedAtom(
      atomWithLocalForage(key, new Map<VertexType, VertexStyleStorage>(), {
        reconcile: reconcileMapByKey,
        transform: transformVertexStyles,
      }),
    );

    const storedAfterLoad =
      await localforage.getItem<Map<VertexType, VertexStyleStorage>>(key);
    expect(storedAfterLoad!.get(createVertexType("Airport"))!.shape).toBe(
      "round-tag",
    );
  });
});

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * Older versions let the node style dialog store any non-negative
 * `borderWidth`, since its input had no maximum, and styling files could carry
 * any width too. A very wide border hides a node's badges, so a width above the
 * maximum of 6 is clamped to 6 at load time via a ReadTransform.
 *
 * DO NOT delete these tests without confirming no stored or importable style
 * can carry a border width above 6.
 */
describe("backward compatibility: border widths above the maximum in storage", () => {
  beforeEach(async () => {
    await localforage.clear();
  });

  it("clamps a stored border width above 6 to 6", () => {
    const styles = vertexMap([
      ["Person", { borderWidth: 10, color: "#ff0000", shape: "ellipse" }],
    ]);

    const result = transformVertexStyles(styles);

    expect(result.get(createVertexType("Person"))).toStrictEqual({
      type: createVertexType("Person"),
      borderWidth: 6,
      color: "#ff0000",
      shape: "ellipse",
    });
  });

  it("keeps border widths of 6 or less", () => {
    const styles = vertexMap([
      ["A", { borderWidth: 6 }],
      ["B", { borderWidth: 2.5 }],
      ["C", { borderWidth: 0 }],
    ]);

    const result = transformVertexStyles(styles);

    expect(result.get(createVertexType("A"))!.borderWidth).toBe(6);
    expect(result.get(createVertexType("B"))!.borderWidth).toBe(2.5);
    expect(result.get(createVertexType("C"))!.borderWidth).toBe(0);
  });

  it("returns the same reference when no border width needs clamping", () => {
    const styles = vertexMap([
      ["A", { borderWidth: 6 }],
      ["B", { color: "#fff" }],
    ]);

    expect(transformVertexStyles(styles)).toBe(styles);
  });

  it("clamps a stored border width through the full atomWithLocalForage pipeline", async () => {
    const store = createStore();
    const key = "test-vertex-styles-border-width-compat";

    const legacyData = new Map<VertexType, VertexStyleStorage>([
      [
        createVertexType("Airport"),
        { type: createVertexType("Airport"), borderWidth: 12 },
      ],
    ]);

    await localforage.setItem(key, legacyData);

    const atom = await loadPersistedAtom(
      atomWithLocalForage(key, new Map<VertexType, VertexStyleStorage>(), {
        reconcile: reconcileMapByKey,
        transform: transformVertexStyles,
      }),
    );

    expect(store.get(atom).get(createVertexType("Airport"))).toStrictEqual({
      type: createVertexType("Airport"),
      borderWidth: 6,
    });
  });
});

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * Older versions let a styling file store any `backgroundOpacity`, which the
 * node style dialog then rejected on Save. A value outside 0 to 1 is clamped
 * into that range at load time via a ReadTransform.
 *
 * DO NOT delete these tests without confirming no stored or importable style
 * can carry a background opacity outside 0 to 1.
 */
describe("backward compatibility: background opacities outside 0 to 1 in storage", () => {
  it("clamps a stored background opacity above 1 to 1", () => {
    const styles = vertexMap([
      ["Person", { backgroundOpacity: 5, color: "#ff0000" }],
    ]);

    expect(
      transformVertexStyles(styles).get(createVertexType("Person")),
    ).toStrictEqual({
      type: createVertexType("Person"),
      backgroundOpacity: 1,
      color: "#ff0000",
    });
  });

  it("clamps a stored background opacity below 0 to 0", () => {
    const styles = vertexMap([
      ["Person", { backgroundOpacity: -0.5, color: "#ff0000" }],
    ]);

    expect(
      transformVertexStyles(styles).get(createVertexType("Person")),
    ).toStrictEqual({
      type: createVertexType("Person"),
      backgroundOpacity: 0,
      color: "#ff0000",
    });
  });

  it("returns the same reference when no background opacity needs clamping", () => {
    const styles = vertexMap([
      ["A", { backgroundOpacity: 0 }],
      ["B", { backgroundOpacity: 0.4 }],
      ["C", { backgroundOpacity: 1 }],
    ]);

    expect(transformVertexStyles(styles)).toBe(styles);
  });
});

describe("coerceBrokenShape", () => {
  it.each([
    ["round-triangle", "triangle"],
    ["round-pentagon", "pentagon"],
    ["round-hexagon", "hexagon"],
    ["round-heptagon", "heptagon"],
    ["round-octagon", "octagon"],
    ["round-tag", "tag"],
  ] as [ShapeStyle, ShapeStyle][])("coerces %s to %s", (broken, expected) => {
    expect(coerceBrokenShape(broken)).toBe(expected);
  });

  it.each([
    "ellipse",
    "rectangle",
    "roundrectangle",
    "round-rectangle",
    "round-diamond",
    "star",
    "diamond",
    "triangle",
    "tag",
  ] as ShapeStyle[])("passes %s through unchanged", shape => {
    expect(coerceBrokenShape(shape)).toBe(shape);
  });
});

describe("transformVertexStyles", () => {
  it("returns the same reference when no shapes need coercion", () => {
    const styles = vertexMap([
      ["A", { shape: "ellipse" }],
      ["B", { color: "#fff" }],
    ]);

    expect(transformVertexStyles(styles)).toBe(styles);
  });

  it.each([
    ["round-triangle", "triangle"],
    ["round-pentagon", "pentagon"],
    ["round-hexagon", "hexagon"],
    ["round-heptagon", "heptagon"],
    ["round-octagon", "octagon"],
    ["round-tag", "tag"],
  ] as [ShapeStyle, ShapeStyle][])(
    "coerces %s to %s in a stored map",
    (broken, expected) => {
      const styles = vertexMap([["X", { shape: broken }]]);
      const result = transformVertexStyles(styles);
      expect(result.get(createVertexType("X"))!.shape).toBe(expected);
    },
  );

  it("does not coerce round-rectangle or round-diamond", () => {
    const styles = vertexMap([
      ["A", { shape: "round-rectangle" }],
      ["B", { shape: "round-diamond" }],
    ]);

    expect(transformVertexStyles(styles)).toBe(styles);
  });

  it("preserves other fields on a coerced entry", () => {
    const styles = vertexMap([
      ["A", { shape: "round-tag", color: "#ff0000", borderWidth: 2 }],
    ]);

    const result = transformVertexStyles(styles);
    const entry = result.get(createVertexType("A"))!;
    expect(entry.shape).toBe("tag");
    expect(entry.color).toBe("#ff0000");
    expect(entry.borderWidth).toBe(2);
  });

  it("handles an empty map", () => {
    const styles = vertexMap([]);
    expect(transformVertexStyles(styles)).toBe(styles);
  });

  it("passes through entries without a shape field", () => {
    const styles = vertexMap([["A", { color: "#abc" }]]);
    expect(transformVertexStyles(styles)).toBe(styles);
  });
});
