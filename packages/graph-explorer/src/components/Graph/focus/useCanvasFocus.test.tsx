// @vitest-environment happy-dom

import { act, renderHook } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";

import type { FocusDepth, FocusMode } from "@/core/focusMode";

import type { FocusTarget } from "./focusNeighborhood";

import { createGraph, edge, node } from "../canvas/testing";
import { useGraphCanvas } from "../canvas/useGraphCanvas";
import {
  HOVER_DELAY_MS,
  HOVER_RELEASE_MS,
  useCanvasFocus,
} from "./useCanvasFocus";

/** a → b → c → d → e, and z with no edges. */
const nodes = ["a", "b", "c", "d", "e", "z"].map(id => node(id));
const edges = [
  edge("ab", "a", "b"),
  edge("bc", "b", "c"),
  edge("cd", "c", "d"),
  edge("de", "d", "e"),
];

const NOTHING: FocusTarget = { vertexIds: [], edgeIds: [] };

type FocusProps = {
  selection: FocusTarget;
  pinned: FocusTarget | null;
  mode: FocusMode;
  depth: FocusDepth;
};

/** Wires the focus into a headless canvas the way a view does, so the tests hover and read faded elements on Cytoscape. */
function renderFocus(initial: Partial<FocusProps>) {
  const cy = createGraph();
  let props: FocusProps = {
    selection: NOTHING,
    pinned: null,
    mode: "off",
    depth: 1,
    ...initial,
  };
  const { rerender } = renderHook(() => {
    const focus = useCanvasFocus({ canvas: { nodes, edges }, ...props });
    useGraphCanvas({
      cy,
      nodes,
      edges,
      outOfFocusNodesIds: focus.outOfFocusNodesIds,
      outOfFocusEdgesIds: focus.outOfFocusEdgesIds,
      layout: "F_COSE",
      ...focus.hoverHandlers,
    });
  });
  return {
    /** The ids Cytoscape shows faded. */
    faded() {
      return {
        nodes: cy.nodes(".out-of-focus").map(n => n.id()),
        edges: cy.edges(".out-of-focus").map(e => e.id()),
      };
    },
    hover(id: string) {
      act(() => {
        cy.$id(id).emit("mouseover");
      });
    },
    leave(id: string) {
      act(() => {
        cy.$id(id).emit("mouseout");
      });
    },
    update(next: Partial<FocusProps>) {
      props = { ...props, ...next };
      rerender();
    },
  };
}

function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function vertices(...vertexIds: string[]): FocusTarget {
  return { vertexIds, edgeIds: [] };
}

const nothingFaded = { nodes: [], edges: [] };
/** What a focus on a at depth 1 fades. */
const aFocused = { nodes: ["c", "d", "e", "z"], edges: ["bc", "cd", "de"] };
/** What a focus on e at depth 1 fades. */
const eFocused = { nodes: ["a", "b", "c", "z"], edges: ["ab", "bc", "cd"] };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useCanvasFocus", () => {
  describe("with the mode off", () => {
    it("fades nothing for a selection or a hover", () => {
      const canvas = renderFocus({ mode: "off", selection: vertices("a") });

      canvas.hover("e");
      wait(HOVER_DELAY_MS);

      expect(canvas.faded()).toStrictEqual(nothingFaded);
    });
  });

  describe("on select", () => {
    it("fades what lies more than 1 hop from the selection at depth 1", () => {
      const canvas = renderFocus({ mode: "select", selection: vertices("a") });

      expect(canvas.faded()).toStrictEqual(aFocused);
    });

    it("keeps 2 hops from the selection at depth 2", () => {
      const canvas = renderFocus({
        mode: "select",
        selection: vertices("a"),
        depth: 2,
      });

      expect(canvas.faded()).toStrictEqual({
        nodes: ["d", "e", "z"],
        edges: ["cd", "de"],
      });
    });

    it("keeps only an isolated vertex itself", () => {
      const canvas = renderFocus({ mode: "select", selection: vertices("z") });

      expect(canvas.faded()).toStrictEqual({
        nodes: ["a", "b", "c", "d", "e"],
        edges: ["ab", "bc", "cd", "de"],
      });
    });

    it("keeps only a selected edge and its ends at depth 1", () => {
      const canvas = renderFocus({
        mode: "select",
        selection: { vertexIds: [], edgeIds: ["bc"] },
      });

      expect(canvas.faded()).toStrictEqual({
        nodes: ["a", "d", "e", "z"],
        edges: ["ab", "cd", "de"],
      });
    });

    it("keeps the union of a multiple selection", () => {
      const canvas = renderFocus({
        mode: "select",
        selection: vertices("a", "e"),
      });

      expect(canvas.faded()).toStrictEqual({
        nodes: ["c", "z"],
        edges: ["bc", "cd"],
      });
    });

    it("ends focus when the selection clears", () => {
      const canvas = renderFocus({ mode: "select", selection: vertices("a") });

      canvas.update({ selection: NOTHING });

      expect(canvas.faded()).toStrictEqual(nothingFaded);
    });

    it("ignores a hover", () => {
      const canvas = renderFocus({ mode: "select" });

      canvas.hover("a");
      wait(HOVER_DELAY_MS);

      expect(canvas.faded()).toStrictEqual(nothingFaded);
    });

    it("fades nothing when the selection is not on the canvas", () => {
      const canvas = renderFocus({
        mode: "select",
        selection: vertices("missing"),
      });

      expect(canvas.faded()).toStrictEqual(nothingFaded);
    });
  });

  describe("on hover", () => {
    it("waits for the pointer to rest before it fades", () => {
      const canvas = renderFocus({ mode: "hover" });

      canvas.hover("a");
      wait(HOVER_DELAY_MS - 1);
      const beforeSettle = canvas.faded();
      wait(1);

      expect({ beforeSettle, settled: canvas.faded() }).toStrictEqual({
        beforeSettle: nothingFaded,
        settled: aFocused,
      });
    });

    it("waits long enough that the fade reads as a delay, not a reaction", () => {
      const canvas = renderFocus({ mode: "hover" });

      canvas.hover("a");
      wait(250);

      expect(canvas.faded()).toStrictEqual(nothingFaded);
    });

    it("fades nothing for a pointer that passes over an element", () => {
      const canvas = renderFocus({ mode: "hover" });

      canvas.hover("a");
      wait(HOVER_DELAY_MS / 2);
      canvas.leave("a");
      wait(HOVER_RELEASE_MS * 2);

      expect(canvas.faded()).toStrictEqual(nothingFaded);
    });

    it("keeps a hovered edge and its ends", () => {
      const canvas = renderFocus({ mode: "hover" });

      canvas.hover("bc");
      wait(HOVER_DELAY_MS);

      expect(canvas.faded()).toStrictEqual({
        nodes: ["a", "d", "e", "z"],
        edges: ["ab", "cd", "de"],
      });
    });

    it("moves focus to the next element at once, without a flash back to full strength", () => {
      const canvas = renderFocus({ mode: "hover" });
      canvas.hover("a");
      wait(HOVER_DELAY_MS);

      canvas.leave("a");
      const betweenElements = canvas.faded();
      canvas.hover("e");

      expect({ betweenElements, next: canvas.faded() }).toStrictEqual({
        betweenElements: aFocused,
        next: eFocused,
      });
    });

    it("restores full strength once the pointer has left for the settle time", () => {
      const canvas = renderFocus({ mode: "hover" });
      canvas.hover("a");
      wait(HOVER_DELAY_MS);

      canvas.leave("a");
      wait(HOVER_RELEASE_MS - 1);
      const beforeSettle = canvas.faded();
      wait(1);

      expect({ beforeSettle, settled: canvas.faded() }).toStrictEqual({
        beforeSettle: aFocused,
        settled: nothingFaded,
      });
    });

    it("ignores the selection", () => {
      const canvas = renderFocus({ mode: "hover", selection: vertices("a") });

      expect(canvas.faded()).toStrictEqual(nothingFaded);
    });
  });

  describe("on select and hover", () => {
    it("lets a hover take over from the selection, then returns focus to the selection", () => {
      const canvas = renderFocus({
        mode: "select-and-hover",
        selection: vertices("a"),
      });
      const selected = canvas.faded();

      canvas.hover("e");
      wait(HOVER_DELAY_MS);
      const hovered = canvas.faded();
      canvas.leave("e");
      wait(HOVER_RELEASE_MS);

      expect({ selected, hovered, left: canvas.faded() }).toStrictEqual({
        selected: aFocused,
        hovered: eFocused,
        left: aFocused,
      });
    });

    it("fades nothing new for a pointer that passes over an element while the selection has focus", () => {
      const canvas = renderFocus({
        mode: "select-and-hover",
        selection: vertices("a"),
      });

      canvas.hover("e");
      const passing = canvas.faded();
      wait(HOVER_DELAY_MS / 2);
      canvas.leave("e");
      wait(HOVER_RELEASE_MS * 2);

      expect({ passing, after: canvas.faded() }).toStrictEqual({
        passing: aFocused,
        after: aFocused,
      });
    });

    it("waits for the pointer to rest while nothing is selected", () => {
      const canvas = renderFocus({ mode: "select-and-hover" });

      canvas.hover("e");
      const beforeSettle = canvas.faded();
      wait(HOVER_DELAY_MS);

      expect({ beforeSettle, settled: canvas.faded() }).toStrictEqual({
        beforeSettle: nothingFaded,
        settled: eFocused,
      });
    });
  });

  describe("a pinned focus", () => {
    it("fades around the pinned element with the mode off", () => {
      const canvas = renderFocus({ mode: "off", pinned: vertices("a") });

      expect(canvas.faded()).toStrictEqual(aFocused);
    });

    it("takes precedence over the selection", () => {
      const canvas = renderFocus({
        mode: "select",
        selection: vertices("e"),
        pinned: vertices("a"),
      });

      expect(canvas.faded()).toStrictEqual(aFocused);
    });

    it("gives way to a hover, then takes focus back", () => {
      const canvas = renderFocus({ mode: "hover", pinned: vertices("a") });

      canvas.hover("e");
      wait(HOVER_DELAY_MS);
      const hovered = canvas.faded();
      canvas.leave("e");
      wait(HOVER_RELEASE_MS);

      expect({ hovered, left: canvas.faded() }).toStrictEqual({
        hovered: eFocused,
        left: aFocused,
      });
    });

    it("ends when it is cleared", () => {
      const canvas = renderFocus({ mode: "off", pinned: vertices("a") });

      canvas.update({ pinned: null });

      expect(canvas.faded()).toStrictEqual(nothingFaded);
    });

    it("passes to the selection when the pinned element is not on the canvas", () => {
      const canvas = renderFocus({
        mode: "select",
        selection: vertices("a"),
        pinned: vertices("missing"),
      });

      expect(canvas.faded()).toStrictEqual(aFocused);
    });
  });
});
