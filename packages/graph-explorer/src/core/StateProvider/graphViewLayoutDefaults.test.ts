import { describe, expect, it, test } from "vite-plus/test";
import { z } from "zod";

import { logger } from "@/utils";

import {
  DEFAULT_SIDEBAR_WIDTH,
  defaultGraphViewLayout,
  graphViewLayoutCodec,
  type GraphViewLayout,
} from "./graphViewLayoutDefaults";

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * GraphViewLayout is persisted to IndexedDB via localforage. Older versions
 * stored the styling sidebar as two separate panels, so `activeSidebarItem`
 * could be "nodes-styling" or "edges-styling". Those were merged into a single
 * "styles" panel, but previously persisted layouts may still hold the old
 * values. Older versions also left `sidebar` unset until the user first resized
 * it. `parseStored` normalizes both when it reads the shared breadcrumb, so an
 * upgrading user keeps their layout instead of having it discarded as corrupt.
 *
 * DO NOT delete or weaken these tests without confirming that all persisted
 * data has been transformed or that the old values are no longer in the wild.
 */
describe("backward compatibility: graphViewLayoutCodec.parseStored", () => {
  it.each(["nodes-styling", "edges-styling"])(
    "maps legacy %s to styles",
    activeSidebarItem => {
      const legacy = {
        activeSidebarItem,
        sidebar: { width: 400 },
        activeToggles: new Set(["graph-viewer"]),
      };

      expect(graphViewLayoutCodec.parseStored(legacy).activeSidebarItem).toBe(
        "styles",
      );
    },
  );

  it("fills a missing sidebar with the default width", () => {
    const legacy = {
      activeSidebarItem: "search",
      activeToggles: new Set(["graph-viewer"]),
    };

    expect(graphViewLayoutCodec.parseStored(legacy)).toStrictEqual({
      activeSidebarItem: "search",
      activeToggles: new Set(["graph-viewer"]),
      sidebar: { width: DEFAULT_SIDEBAR_WIDTH },
      layoutAlgorithm: "F_COSE",
    });
  });

  it("keeps a current layout unchanged", () => {
    const layout: GraphViewLayout = {
      activeSidebarItem: null,
      sidebar: { width: 512 },
      activeToggles: new Set(["table-view"]),
      tableView: { height: 250 },
      detailsAutoOpenOnSelection: false,
      layoutAlgorithm: "DAGRE_LR",
    };

    expect(graphViewLayoutCodec.parseStored(layout)).toStrictEqual(layout);
  });
});

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * Older versions did not store `layoutAlgorithm` at all, and a later version may
 * remove a layout a stored value still names. Either way the layout algorithm
 * falls back to F_COSE on its own, so the rest of the stored layout survives
 * instead of the whole value being discarded as corrupt. Only an unknown value
 * is worth a warning; a missing one is just pre-feature data.
 *
 * DO NOT delete or weaken these tests without confirming that all persisted
 * data has been transformed or that the old values are no longer in the wild.
 */
describe("backward compatibility: graphViewLayout layoutAlgorithm", () => {
  const storedWithout = {
    activeSidebarItem: "filters",
    sidebar: { width: 420 },
    activeToggles: new Set(["graph-viewer"]),
    detailsAutoOpenOnSelection: false,
  };
  const storedWith = (layoutAlgorithm: unknown) => ({
    ...storedWithout,
    layoutAlgorithm,
  });

  it("fills a missing layout algorithm with F_COSE without warning", () => {
    expect(graphViewLayoutCodec.parseStored(storedWithout)).toStrictEqual(
      storedWith("F_COSE"),
    );
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("replaces an unknown layout algorithm with F_COSE and warns, keeping the other fields", () => {
    expect(
      graphViewLayoutCodec.parseStored(storedWith("REMOVED_LAYOUT")),
    ).toStrictEqual(storedWith("F_COSE"));
    expect(logger.warn).toHaveBeenCalledWith(
      '[graph-layout] Unrecognized layout name; using "F_COSE"',
      "REMOVED_LAYOUT",
    );
  });

  it("keeps a known layout algorithm", () => {
    expect(
      graphViewLayoutCodec.parseStored(storedWith("SUBWAY_RL")),
    ).toStrictEqual(storedWith("SUBWAY_RL"));
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * Versions before the minimap stored no `showMinimap`, and the minimap shows
 * when the key is absent. Those versions parse the layout with a non-strict
 * object schema, which drops keys it does not know instead of rejecting the
 * layout, so an older version still reads a layout this version wrote, minus
 * `showMinimap`.
 *
 * DO NOT delete or weaken these tests without confirming that all persisted
 * data has been transformed or that the old values are no longer in the wild.
 */
describe("backward compatibility: graphViewLayout showMinimap", () => {
  const storedWithout: GraphViewLayout = {
    activeSidebarItem: "search",
    sidebar: { width: 420 },
    activeToggles: new Set(["graph-viewer"]),
    highlightOnExpand: false,
    layoutAlgorithm: "DAGRE_LR",
  };
  const storedWith: GraphViewLayout = { ...storedWithout, showMinimap: false };

  it("reads a layout without showMinimap unchanged", () => {
    expect(graphViewLayoutCodec.parseStored(storedWithout)).toStrictEqual(
      storedWithout,
    );
    expect(
      graphViewLayoutCodec.deserialize(
        graphViewLayoutCodec.serialize(storedWithout),
      ),
    ).toStrictEqual(storedWithout);
  });

  it("reads a layout with showMinimap", () => {
    expect(graphViewLayoutCodec.parseStored(storedWith)).toStrictEqual(
      storedWith,
    );
    expect(
      graphViewLayoutCodec.deserialize(
        graphViewLayoutCodec.serialize(storedWith),
      ),
    ).toStrictEqual(storedWith);
  });

  it("drops a key it does not know, as an older version drops showMinimap", () => {
    const fromNewerVersion = { ...storedWithout, keyFromNewerVersion: true };

    expect(graphViewLayoutCodec.parseStored(fromNewerVersion)).toStrictEqual(
      storedWithout,
    );
    expect(
      graphViewLayoutCodec.deserialize(
        JSON.stringify({
          ...fromNewerVersion,
          activeToggles: ["graph-viewer"],
        }),
      ),
    ).toStrictEqual(storedWithout);
  });
});

describe("graphViewLayoutCodec", () => {
  test("round-trips a layout through serialize/deserialize, preserving the toggles Set", () => {
    const layout: GraphViewLayout = {
      activeSidebarItem: "filters",
      activeToggles: new Set(["graph-viewer"]),
      sidebar: { width: 321 },
      tableView: { height: 250 },
      detailsAutoOpenOnSelection: false,
      layoutAlgorithm: "KLAY_TB",
    };

    const restored = graphViewLayoutCodec.deserialize(
      graphViewLayoutCodec.serialize(layout),
    );

    expect(restored).toStrictEqual(layout);
    expect(restored?.activeToggles).toBeInstanceOf(Set);
  });

  test("round-trips the default layout", () => {
    expect(
      graphViewLayoutCodec.deserialize(
        graphViewLayoutCodec.serialize(defaultGraphViewLayout),
      ),
    ).toStrictEqual(defaultGraphViewLayout);
  });

  test("treats an absent value as a miss", () => {
    expect(graphViewLayoutCodec.deserialize(null)).toBeNull();
    expect(graphViewLayoutCodec.deserialize("")).toBeNull();
  });

  test("throws on a corrupt value so the seam can discard it", () => {
    // Asserted by type, not by message: these errors come from JSON.parse and
    // zod, whose messages shift between engine and library versions.
    expect(() => graphViewLayoutCodec.deserialize("{ not json")).toThrow(
      SyntaxError,
    );
    expect(() => graphViewLayoutCodec.deserialize("{}")).toThrow(z.ZodError);
  });

  test("throws on a corrupt stored value so the seam can discard it", () => {
    expect(() =>
      graphViewLayoutCodec.parseStored({ activeSidebarItem: "filters" }),
    ).toThrow(z.ZodError);
  });
});
