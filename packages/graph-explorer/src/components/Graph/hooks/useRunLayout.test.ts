// @vitest-environment happy-dom
import type cytoscape from "cytoscape";

import { act } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";

import type { LayoutName } from "@/core/graphLayout";

import { logger } from "@/utils";
import { renderHookWithState } from "@/utils/testing";
import {
  createFakeLayoutTransport,
  createLayoutTestCytoscape,
  type FakeLayoutTransport,
  lastCommand,
} from "@/utils/testing/layoutTesting";

import type {
  StructureListener,
  SubscribeToStructure,
} from "../canvas/GraphCanvas";
import type { ExpandBehavior } from "../Graph.model";
import type { CreateLayoutTransport } from "../layout/layoutTransport";

import { REVEAL_PADDING } from "../expand/camera";
import { LayoutError } from "../layout/LayoutError";
import { LayoutRunner } from "../layout/LayoutRunner";
import useUpdateLayout from "./useRunLayout";

const graphs: cytoscape.Core[] = [];

afterEach(() => {
  graphs.splice(0).forEach(cy => cy.destroy());
});

/** A runner for `cy`, and the latest run it reported. */
function createRunner(
  cy: cytoscape.Core,
  createTransport: CreateLayoutTransport,
) {
  let runId: number | null = null;
  const runner = new LayoutRunner({
    cy,
    createTransport,
    onStatusChange: status => {
      if (status.phase !== "idle") {
        runId = status.runId;
      }
    },
  });
  /** The latest run the runner reported, whether or not it still runs. */
  function lastRunId(): number {
    if (runId === null) {
      throw new Error("No layout run has started.");
    }
    return runId;
  }
  return { runner, lastRunId };
}

function setup({
  useAnimation = false,
  initialLayout = "DAGRE_TB",
}: {
  useAnimation?: boolean;
  initialLayout?: LayoutName;
} = {}) {
  const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
  graphs.push(cy);
  const { createTransport, transports } = createFakeLayoutTransport();
  const { runner, lastRunId } = createRunner(cy, createTransport);
  const onLayoutUpdated = vi.fn();
  const structure = createStructureEmitter();
  let layout = initialLayout;
  const { rerender } = renderHookWithState(() =>
    useUpdateLayout({
      cy,
      runner,
      layout,
      additionalLayoutsConfig: {},
      useAnimation,
      onLayoutUpdated,
      onStructureChange: structure.subscribe,
    }),
  );
  structure.emit();
  function changeGraph() {
    structure.emit();
  }
  function changeLayout(next: LayoutName) {
    layout = next;
    rerender();
  }
  return {
    cy,
    runner,
    lastRunId,
    transports,
    onLayoutUpdated,
    changeGraph,
    changeLayout,
  };
}

/** Stands in for the canvas, telling its subscribers the graph changed. */
function createStructureEmitter() {
  const listeners = new Set<StructureListener>();
  const subscribe: SubscribeToStructure = listener => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return {
    subscribe,
    emit() {
      const change = { addedNodeIds: [], addedEdgeIds: [], removedIds: [] };
      act(() => listeners.forEach(listener => listener(change)));
    },
  };
}

function transport(transports: FakeLayoutTransport[]): FakeLayoutTransport {
  const last = transports.at(-1);
  if (!last) {
    throw new Error("No transport was created.");
  }
  return last;
}

function respond(
  transports: FakeLayoutTransport[],
  event:
    | { type: "done"; positions: Float64Array<ArrayBuffer> }
    | { type: "error"; kind: "failed"; message: string },
) {
  const fake = transport(transports);
  fake.handlers.onEvent({ ...event, runId: lastCommand(fake).runId });
}

function settle() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

describe("useUpdateLayout", () => {
  test("runs the layout when the graph changes", () => {
    const { transports } = setup();

    const fake = transport(transports);
    expect({
      commands: fake.commands.length,
      locked: lastCommand(fake).request.locked,
    }).toStrictEqual({ commands: 1, locked: new Uint8Array(40) });
  });

  test("holds the previous nodes in place when nodes are added", async () => {
    const { cy, transports, changeGraph } = setup();
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await settle();

    cy.add([
      { group: "nodes", data: { id: "new-1" } },
      { group: "nodes", data: { id: "new-2" } },
    ]);
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array([...Array.from({ length: 40 }, () => 1), 0, 0]),
    );
  });

  test("re-arranges every node when nodes are added under an animated DAGRE_TB", async () => {
    const { cy, transports, onLayoutUpdated, changeGraph } = setup({
      useAnimation: true,
    });
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await vi.waitFor(() => expect(onLayoutUpdated).toHaveBeenCalled());

    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array(41),
    );
  });

  test("holds the previous nodes when nodes are added under an animated F_COSE", async () => {
    const { cy, transports, onLayoutUpdated, changeGraph } = setup({
      useAnimation: true,
      initialLayout: "F_COSE",
    });
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await vi.waitFor(() => expect(onLayoutUpdated).toHaveBeenCalled());

    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array([...Array.from({ length: 40 }, () => 1), 0]),
    );
  });

  test("holds only placed nodes when a run is superseded", async () => {
    const { cy, transports, changeGraph } = setup();
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await settle();

    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();
    cy.add({ group: "nodes", data: { id: "new-2" } });
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array([...Array.from({ length: 40 }, () => 1), 0, 0]),
    );
  });

  test("holds no nodes when the graph changes before a new layout applies", async () => {
    const { cy, transports, changeGraph, changeLayout } = setup();
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await settle();

    changeLayout("KLAY_LR");
    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();

    const { layoutName, locked } = lastCommand(transport(transports)).request;
    expect({ layoutName, locked }).toStrictEqual({
      layoutName: "KLAY_LR",
      locked: new Uint8Array(41),
    });
  });

  test("holds no nodes when the graph changes after another layout moved them", async () => {
    const { cy, transports, onLayoutUpdated, changeGraph, changeLayout } =
      setup({ useAnimation: true, initialLayout: "F_COSE" });
    const count = cy.nodes().length;
    const klay = new Float64Array(2 * count);
    for (let i = 0; i < count; i++) {
      klay[2 * i] = i * 100;
      klay[2 * i + 1] = i * 50;
    }
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * count),
    });
    await vi.waitFor(() => expect(onLayoutUpdated).toHaveBeenCalled());

    changeLayout("KLAY_LR");
    respond(transports, { type: "done", positions: klay });
    await vi.waitFor(() => {
      const { x } = cy.nodes()[1].position();
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(100);
    });
    changeLayout("F_COSE");
    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();

    const { layoutName, locked } = lastCommand(transport(transports)).request;
    expect({ layoutName, locked }).toStrictEqual({
      layoutName: "F_COSE",
      locked: new Uint8Array(41),
    });
  });

  test("holds the nodes a direct run placed when the graph changes", async () => {
    const { cy, runner, transports, changeGraph } = setup();
    const rerun = runner.run({
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: new Set(),
    });
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await rerun;

    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array([...Array.from({ length: 40 }, () => 1), 0]),
    );
  });

  test("reports an update only after the result applies", async () => {
    const { cy, transports, onLayoutUpdated, changeGraph } = setup();

    changeGraph();
    await settle();
    const callsBeforeResult = onLayoutUpdated.mock.calls.length;
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await settle();

    expect({
      callsBeforeResult,
      calls: onLayoutUpdated.mock.calls,
      toasts: vi.mocked(toast.error).mock.calls,
    }).toStrictEqual({
      callsBeforeResult: 0,
      calls: [[cy, "DAGRE_TB"]],
      toasts: [],
    });
  });

  test("logs a failed layout and shows a toast", async () => {
    const { transports } = setup();

    respond(transports, { type: "error", kind: "failed", message: "boom" });
    await settle();

    expect({
      logged: vi.mocked(logger.error).mock.calls,
      toasts: vi.mocked(toast.error).mock.calls,
    }).toStrictEqual({
      logged: [["Layout failed", new LayoutError("boom")]],
      toasts: [
        [
          "Layout failed",
          {
            id: "layout-failed",
            description:
              "Graph Explorer couldn't arrange the graph with this layout. Try a different layout.",
          },
        ],
      ],
    });
  });

  test("doesn't report a stopped run", async () => {
    const { runner, onLayoutUpdated, lastRunId } = setup();

    runner.cancel(lastRunId());
    await settle();

    expect({
      updates: onLayoutUpdated.mock.calls,
      logged: vi.mocked(logger.error).mock.calls,
      toasts: vi.mocked(toast.error).mock.calls,
    }).toStrictEqual({ updates: [], logged: [], toasts: [] });
  });

  test("holds only placed nodes after a stopped run", async () => {
    const { cy, runner, transports, changeGraph, lastRunId } = setup();
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await settle();

    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();
    runner.cancel(lastRunId());
    await settle();
    cy.add({ group: "nodes", data: { id: "new-2" } });
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array([...Array.from({ length: 40 }, () => 1), 0, 0]),
    );
  });

  test("holds the nodes a direct run placed after a stopped run", async () => {
    const { cy, runner, transports, changeGraph, lastRunId } = setup();
    runner.cancel(lastRunId());
    const rerun = runner.run({
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: new Set(),
    });
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await rerun;

    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array([...Array.from({ length: 40 }, () => 1), 0]),
    );
  });
});

type Point = { x: number; y: number };

describe("useUpdateLayout expand", () => {
  function setupExpand({
    highlight = true,
    expandBehavior = true,
    useAnimation = false,
    reducedMotion = true,
    initialLayout = "DAGRE_TB",
  }: {
    highlight?: boolean;
    expandBehavior?: boolean;
    useAnimation?: boolean;
    reducedMotion?: boolean;
    initialLayout?: LayoutName;
  } = {}) {
    vi.spyOn(window, "matchMedia").mockImplementation(
      query =>
        ({ matches: reducedMotion, media: query }) as unknown as MediaQueryList,
    );
    const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
    graphs.push(cy);
    const { createTransport, transports } = createFakeLayoutTransport();
    const { runner, lastRunId } = createRunner(cy, createTransport);
    const behavior: ExpandBehavior = { knownNodeIds: new Set(), highlight };
    const structure = createStructureEmitter();
    let layout = initialLayout;
    const { rerender } = renderHookWithState(() =>
      useUpdateLayout({
        cy,
        runner,
        layout,
        additionalLayoutsConfig: {},
        useAnimation,
        onStructureChange: structure.subscribe,
        expandBehavior: expandBehavior ? behavior : undefined,
      }),
    );
    structure.emit();
    function changeGraph() {
      structure.emit();
    }
    function changeLayout(next: LayoutName) {
      layout = next;
      rerender();
    }
    /** Answers the latest run, moving the `at` nodes and leaving the rest where the request found them. */
    function respondRun(at: Record<string, Point> = {}) {
      const { request } = lastCommand(transport(transports));
      const positions = request.positions.slice();
      request.nodeIds.forEach((id, i) => {
        const point = at[id];
        if (point) {
          positions[2 * i] = point.x;
          positions[2 * i + 1] = point.y;
        }
      });
      respond(transports, { type: "done", positions });
    }
    async function finishRun(at?: Record<string, Point>) {
      respondRun(at);
      await settle();
    }
    return {
      cy,
      runner,
      lastRunId,
      transports,
      behavior,
      changeGraph,
      changeLayout,
      respondRun,
      finishRun,
    };
  }

  /** Adds `f1` and `f2` to the expanded node `1000`, and links `f1` to `1001`. */
  function expand(cy: cytoscape.Core) {
    cy.add([
      { group: "nodes", data: { id: "f1" } },
      { group: "nodes", data: { id: "f2" } },
      { group: "edges", data: { id: "x1", source: "1000", target: "f1" } },
      { group: "edges", data: { id: "x2", source: "1000", target: "f2" } },
      { group: "edges", data: { id: "x3", source: "1001", target: "f1" } },
    ]);
  }

  /** Adds `g1` to the expanded node `1002`. */
  function expandAgain(cy: cytoscape.Core) {
    cy.add([
      { group: "nodes", data: { id: "g1" } },
      { group: "edges", data: { id: "y1", source: "1002", target: "g1" } },
    ]);
  }

  function ringed(cy: cytoscape.Core) {
    return cy
      .nodes()
      .filter(n => Number(n.style("underlay-opacity")) === 0.5)
      .map(n => n.id())
      .toSorted();
  }

  function onScreen(cy: cytoscape.Core, ids: string[]) {
    return ids.every(id => {
      const p = cy.getElementById(id).renderedPosition();
      return (
        p.x >= REVEAL_PADDING &&
        p.x <= cy.width() - REVEAL_PADDING &&
        p.y >= REVEAL_PADDING &&
        p.y <= cy.height() - REVEAL_PADDING
      );
    });
  }

  function camera(cy: cytoscape.Core) {
    return { zoom: cy.zoom(), pan: { ...cy.pan() } };
  }

  /**
   * Gives Cytoscape's animation loop a clock the test moves, so a tween and a
   * camera glide stand at exact times. Call it before the graph is created.
   * Returns `advance`, which runs a frame every 16 ms until `ms` from now.
   */
  function manualFrames() {
    let now = 0;
    let nextId = 0;
    const queued = new Map<number, FrameRequestCallback>();
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => {
      nextId += 1;
      queued.set(nextId, callback);
      return nextId;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(id => {
      queued.delete(id);
    });
    return function advance(ms: number) {
      const end = now + ms;
      while (now < end) {
        now = Math.min(now + 16, end);
        const due = [...queued.values()];
        queued.clear();
        due.forEach(callback => callback(now));
      }
    };
  }

  test("rings the nodes an expand adds and links once the layout places them, but not the expanded node", async () => {
    const { cy, changeGraph, finishRun } = setupExpand();
    await finishRun();

    expand(cy);
    changeGraph();
    const beforeResult = ringed(cy);
    await finishRun();

    expect({ beforeResult, afterResult: ringed(cy) }).toStrictEqual({
      beforeResult: [],
      afterResult: ["1001", "f1", "f2"],
    });
  });

  test("rings what two expands add when the second comes before the first applies", async () => {
    const { cy, changeGraph, finishRun } = setupExpand();
    await finishRun();

    expand(cy);
    changeGraph();
    expandAgain(cy);
    changeGraph();
    await finishRun();

    expect(ringed(cy)).toStrictEqual(["1001", "f1", "f2", "g1"]);
  });

  test("brings what two expands add on screen when the second comes before the first applies", async () => {
    const { cy, changeGraph, finishRun } = setupExpand();
    await finishRun();
    cy.viewport({ zoom: 1, pan: { x: -5000, y: -5000 } });

    expand(cy);
    changeGraph();
    expandAgain(cy);
    changeGraph();
    await finishRun({
      f1: { x: 300, y: 900 },
      f2: { x: 400, y: 900 },
      g1: { x: 500, y: 900 },
    });

    expect(onScreen(cy, ["1000", "1001", "1002", "f1", "f2", "g1"])).toBe(true);
  });

  test("rings only a later expand's nodes once a re-run replaced an earlier expand", async () => {
    const { cy, runner, changeGraph, finishRun } = setupExpand();
    await finishRun();

    expand(cy);
    changeGraph();
    const rerun = runner.run({
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: new Set(),
    });
    await finishRun();
    await rerun;
    expandAgain(cy);
    changeGraph();
    await finishRun();

    expect(ringed(cy)).toStrictEqual(["g1"]);
  });

  test("rings nothing when a filter shows known nodes again", async () => {
    const { cy, changeGraph, finishRun } = setupExpand();
    await finishRun();

    const removed = cy.getElementById("1039").remove();
    changeGraph();
    await finishRun();
    cy.add(removed);
    changeGraph();
    await finishRun();

    expect(ringed(cy)).toStrictEqual([]);
  });

  test("rings nothing when highlight is off", async () => {
    const { cy, changeGraph, finishRun } = setupExpand({ highlight: false });
    await finishRun();

    expand(cy);
    changeGraph();
    await finishRun();

    expect(ringed(cy)).toStrictEqual([]);
  });

  test("rings nothing when the layout fails", async () => {
    const { cy, transports, changeGraph, finishRun } = setupExpand();
    await finishRun();
    vi.spyOn(toast, "error").mockImplementation(() => "");

    expand(cy);
    changeGraph();
    respond(transports, { type: "error", kind: "failed", message: "boom" });
    await settle();

    expect(ringed(cy)).toStrictEqual([]);
  });

  test("remembers every node it has shown", () => {
    const { cy, behavior } = setupExpand();

    expect(behavior.knownNodeIds).toStrictEqual(
      new Set(cy.nodes().map(n => n.id())),
    );
  });

  test("starts an expand's new nodes on the expanded node", async () => {
    const { cy, transports, changeGraph, finishRun } = setupExpand();
    await finishRun();

    expand(cy);
    changeGraph();

    const { request } = lastCommand(transport(transports));
    const sent = (id: string) => {
      const i = request.nodeIds.indexOf(id);
      return { x: request.positions[2 * i], y: request.positions[2 * i + 1] };
    };
    const anchor = cy.getElementById("1000").position();
    expect({ f1: sent("f1"), f2: sent("f2") }).toStrictEqual({
      f1: anchor,
      f2: anchor,
    });
  });

  test("brings what an expand adds and links on screen without zooming in", async () => {
    const { cy, changeGraph, finishRun } = setupExpand();
    await finishRun();
    cy.viewport({ zoom: 1, pan: { x: -5000, y: -5000 } });

    expand(cy);
    changeGraph();
    await finishRun({
      f1: { x: 300, y: 900 },
      f2: { x: 400, y: 900 },
      "1001": { x: 2500, y: 900 },
    });

    expect({
      onScreen: onScreen(cy, ["1000", "1001", "f1", "f2"]),
      zoomedIn: cy.zoom() > 1,
    }).toStrictEqual({ onScreen: true, zoomedIn: false });
  });

  test("moves the camera as an expand's result starts to apply, to where its nodes will land", async () => {
    const { cy, changeGraph, finishRun, respondRun } = setupExpand({
      useAnimation: true,
    });
    await finishRun();
    cy.viewport({ zoom: 1, pan: { x: 0, y: 0 } });

    expand(cy);
    changeGraph();
    const landing = { f1: { x: 3000, y: 3000 }, f2: { x: 3100, y: 3000 } };
    respondRun(landing);

    const { zoom, pan } = camera(cy);
    const landsOnScreen = Object.values(landing).every(p => {
      const x = p.x * zoom + pan.x;
      const y = p.y * zoom + pan.y;
      return (
        x >= REVEAL_PADDING &&
        x <= cy.width() - REVEAL_PADDING &&
        y >= REVEAL_PADDING &&
        y <= cy.height() - REVEAL_PADDING
      );
    });
    expect(landsOnScreen).toBe(true);
  });

  describe("an expand stopped as its camera glides", () => {
    /** Starts an expand whose camera glides far, and waits until it moves. */
    async function glidingExpand() {
      const setup = setupExpand({ useAnimation: true, reducedMotion: false });
      const { cy, changeGraph, finishRun, respondRun } = setup;
      await finishRun();
      await vi.waitFor(() => expect(cy.animated()).toBe(false));
      cy.viewport({ zoom: 1, pan: { x: 0, y: 0 } });
      expand(cy);
      changeGraph();
      respondRun({ f1: { x: 3000, y: 3000 }, f2: { x: 3100, y: 3000 } });
      await vi.waitFor(() =>
        expect(cy.pan()).not.toStrictEqual({ x: 0, y: 0 }),
      );
      return setup;
    }

    test("keeps the camera where it is once the layout is stopped", async () => {
      const { cy, runner, lastRunId } = await glidingExpand();

      runner.cancel(lastRunId());
      const stoppedAt = camera(cy);
      await new Promise(resolve => setTimeout(resolve, 400));

      expect(camera(cy)).toStrictEqual(stoppedAt);
    });

    test("keeps the camera where it is once a newer layout replaces it", async () => {
      const { cy, changeLayout } = await glidingExpand();

      changeLayout("CONCENTRIC");
      const replacedAt = camera(cy);
      await new Promise(resolve => setTimeout(resolve, 400));

      expect(camera(cy)).toStrictEqual(replacedAt);
    });
  });

  test("keeps the camera where it is once a newer layout starts after an expand's nodes land", async () => {
    const { cy, changeGraph, changeLayout, finishRun, respondRun } =
      setupExpand({ reducedMotion: false });
    await finishRun();
    await vi.waitFor(() => expect(cy.animated()).toBe(false));
    cy.viewport({ zoom: 1, pan: { x: 0, y: 0 } });
    expand(cy);
    changeGraph();
    respondRun({ f1: { x: 3000, y: 3000 }, f2: { x: 3100, y: 3000 } });
    await vi.waitFor(() => expect(cy.pan()).not.toStrictEqual({ x: 0, y: 0 }));
    const landed = { ...cy.getElementById("f1").position() };
    const glidingOnceLanded = cy.animated();

    changeLayout("CONCENTRIC");
    const replacedAt = camera(cy);
    await new Promise(resolve => setTimeout(resolve, 400));

    expect({
      landed,
      glidingOnceLanded,
      camera: camera(cy),
    }).toStrictEqual({
      landed: { x: 3000, y: 3000 },
      glidingOnceLanded: true,
      camera: replacedAt,
    });
  });

  test.each([
    {
      name: "with animation off",
      useAnimation: false,
      layout: "DAGRE_TB",
      settlesAfterMs: 0,
    },
    {
      name: "after a tween shorter than the glide",
      useAnimation: true,
      layout: "KLAY_LR",
      // Past the 200 ms tween and inside the 300 ms glide.
      settlesAfterMs: 250,
    },
  ] as const)(
    "brings an expand's nodes on screen when a later expand that adds only an edge stops its glide, $name",
    async ({ useAnimation, layout, settlesAfterMs }) => {
      const advance = manualFrames();
      const { cy, changeGraph, respondRun } = setupExpand({
        useAnimation,
        reducedMotion: false,
        initialLayout: layout,
      });
      respondRun();
      advance(1000);
      await settle();
      cy.viewport({ zoom: 1, pan: { x: 0, y: 0 } });
      expand(cy);
      changeGraph();
      respondRun({ f1: { x: 3000, y: 3000 }, f2: { x: 3100, y: 3000 } });
      advance(settlesAfterMs);
      await settle();
      // The ring shows once the run settles.
      const settled = ringed(cy).length > 0;
      const glidingOnceSettled = cy.animated();

      cy.add({
        group: "edges",
        data: { id: "z1", source: "1002", target: "1003" },
      });
      changeGraph();
      respondRun();
      advance(1000);
      await settle();

      expect({
        settled,
        glidingOnceSettled,
        onScreen: onScreen(cy, ["f1", "f2"]),
      }).toStrictEqual({
        settled: true,
        glidingOnceSettled: true,
        onScreen: true,
      });
    },
  );

  test("keeps the camera still for a later expand that adds only an edge once a re-run stops an expand's glide", async () => {
    const advance = manualFrames();
    const { cy, runner, changeGraph, respondRun } = setupExpand({
      useAnimation: true,
      reducedMotion: false,
      initialLayout: "KLAY_LR",
    });
    respondRun();
    advance(1000);
    await settle();
    cy.viewport({ zoom: 1, pan: { x: 0, y: 0 } });
    expand(cy);
    changeGraph();
    respondRun({ f1: { x: 3000, y: 3000 }, f2: { x: 3100, y: 3000 } });
    // Past the 200 ms tween and inside the 300 ms glide.
    advance(250);
    await settle();
    const glidingOnceSettled = cy.animated();
    const rerun = runner.run({
      layoutName: "KLAY_LR",
      overrides: {},
      animate: true,
      fixedNodeIds: new Set(),
    });
    respondRun();
    advance(1000);
    await rerun;
    cy.viewport({ zoom: 1, pan: { x: 0, y: 0 } });

    cy.add({
      group: "edges",
      data: { id: "z1", source: "1002", target: "1003" },
    });
    changeGraph();
    respondRun();
    advance(1000);
    await settle();

    expect({ glidingOnceSettled, camera: camera(cy) }).toStrictEqual({
      glidingOnceSettled: true,
      camera: { zoom: 1, pan: { x: 0, y: 0 } },
    });
  });

  test("keeps the camera still when what an expand adds is on screen", async () => {
    const { cy, changeGraph, finishRun } = setupExpand();
    await finishRun();
    cy.viewport({ zoom: 0.05, pan: { x: 600, y: 400 } });

    expand(cy);
    changeGraph();
    await finishRun();

    expect(camera(cy)).toStrictEqual({ zoom: 0.05, pan: { x: 600, y: 400 } });
  });

  test("keeps the camera still when a filter shows known nodes again", async () => {
    const { cy, changeGraph, finishRun } = setupExpand();
    await finishRun();
    const removed = cy.getElementById("1039").remove();
    changeGraph();
    await finishRun();
    cy.viewport({ zoom: 1, pan: { x: -5000, y: -5000 } });

    cy.add(removed);
    changeGraph();
    await finishRun();

    expect(camera(cy)).toStrictEqual({ zoom: 1, pan: { x: -5000, y: -5000 } });
  });

  test("fits the whole graph after an expand without expand behavior", async () => {
    const { cy, changeGraph, finishRun } = setupExpand({
      expandBehavior: false,
    });
    await finishRun();
    cy.viewport({ zoom: 0.05, pan: { x: 600, y: 400 } });

    expand(cy);
    changeGraph();
    await finishRun();

    expect(cy.zoom()).not.toBe(0.05);
  });

  test("fits the graph, with no reveal, when the layout changes before an expand's result applies", async () => {
    const { cy, changeGraph, changeLayout, finishRun } = setupExpand();
    await finishRun();
    cy.viewport({ zoom: 1, pan: { x: -5000, y: -5000 } });

    expand(cy);
    changeGraph();
    changeLayout("CONCENTRIC");
    await finishRun({ f1: { x: 3000, y: 3000 }, f2: { x: 3100, y: 3000 } });
    const afterFit = camera(cy);
    cy.fit(undefined, 50);

    expect(afterFit).toStrictEqual(camera(cy));
  });
});
