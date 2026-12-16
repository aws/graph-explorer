import type cytoscape from "cytoscape";

import type { LayoutName } from "@/core/graphLayout";

import { logger } from "@/utils";

import type { CytoscapeType } from "../Graph.model";
import type { LayoutWorkerEvent } from "./layoutProtocol";
import type {
  LayoutRequestOptions,
  ResolvedLayoutOptions,
} from "./layoutRequest";
import type { CreateLayoutTransport, LayoutTransport } from "./layoutTransport";

import { LayoutError } from "./LayoutError";
import {
  assertDataOnly,
  createLayoutRequest,
  layoutRequestTransfer,
  resolveLayoutOptions,
  streamsProgress,
} from "./layoutRequest";

/**
 * Where a run places the node with `id`, or null for a node it leaves where it
 * is.
 */
export type FinalPosition = (id: string) => cytoscape.Position | null;

/** What a caller asks of one layout run. */
export type LayoutRunOptions = LayoutRequestOptions & {
  /**
   * Called as the run's result starts to apply, before any tween, with where
   * each node will land. Returns the camera animation it starts, if any, which
   * stops when the run is stopped or replaced, or when a newer run starts
   * after the run has ended.
   */
  onPlace?: (
    finalPosition: FinalPosition,
  ) => cytoscape.AnimationManipulation | undefined;
};

/**
 * Where a graph's layout is: no run, a run waiting on the worker, or a run
 * applying its result, which ends after its tween.
 */
export type LayoutPhase = "idle" | "computing" | "applying";

/** A graph's layout phase, and the run in it while one runs. */
export type LayoutStatus =
  | { phase: "idle" }
  | { phase: Exclude<LayoutPhase, "idle">; runId: number };

const IDLE: LayoutStatus = { phase: "idle" };

/** Shared by every runner, so a run id names one run on the page. */
let nextRunId = 1;

/**
 * What runs learned about the worker, shared by every runner for the page
 * session, so a graph that mounts again doesn't retry what already failed.
 */
const workerMemory = {
  /** Set once a worker fails, so later runs skip the worker. */
  failed: false,
  /** Layouts that ran out of a worker's stack, so later runs of them skip it. */
  overflowedLayouts: new Set<LayoutName>(),
};

/** Forgets what runs learned about the worker, for tests. */
export function resetWorkerMemoryForTesting(): void {
  workerMemory.failed = false;
  workerMemory.overflowedLayouts.clear();
}

/** The layout the last applied run used, and the nodes it placed. */
type PlacedLayout = {
  layoutName: LayoutName;
  nodeIds: ReadonlySet<string>;
};

/** What a runner needs from the graph it lays out. */
type LayoutRunnerOptions = {
  cy: CytoscapeType;
  createTransport: CreateLayoutTransport;
  onStatusChange: (status: LayoutStatus) => void;
};

type ActiveRun = {
  runId: number;
  /**
   * Each node's index in the run's snapshot, empty until a run the main thread
   * computes takes its snapshot.
   */
  indexById: ReadonlyMap<string, number>;
  /**
   * Nodes the user dragged while the run computed, or held when it started to
   * stream or its result arrived, which keep their spot.
   */
  movedNodeIds: Set<string>;
  /** What the caller asked for. */
  runOptions: LayoutRunOptions;
  options: ResolvedLayoutOptions;
  streamProgress: boolean;
  nodes: cytoscape.NodeCollection;
  phase: Exclude<LayoutPhase, "idle">;
  /** Stops the run's main-thread compute, once the run falls back to it. */
  mainThread: AbortController | null;
  preset: cytoscape.Layouts | null;
  latestProgress: Float64Array | null;
  frame: number | null;
  releaseInteraction: (() => void) | null;
  resolve(): void;
  reject(reason: unknown): void;
};

/**
 * Runs layouts in a worker for one graph: one run at a time, each stoppable
 * and superseded by the next.
 */
export class LayoutRunner {
  readonly #cy: CytoscapeType;
  readonly #createTransport: CreateLayoutTransport;
  readonly #onStatusChange: (status: LayoutStatus) => void;
  #transport: LayoutTransport | null = null;
  #status: LayoutStatus = IDLE;
  #active: ActiveRun | null = null;
  #placed: PlacedLayout | null = null;
  /**
   * The camera animation the last applied run's `onPlace` started, which can
   * outlast the run's tween.
   */
  #camera: cytoscape.AnimationManipulation | null = null;

  constructor({ cy, createTransport, onStatusChange }: LayoutRunnerOptions) {
    this.#cy = cy;
    this.#createTransport = createTransport;
    this.#onStatusChange = onStatusChange;
    cy.on("drag", "node", this.#onDrag);
  }

  /**
   * The layout and nodes of the last applied run, or null before any run
   * applies or once a run moves nodes without holding the placed ones, such as
   * a run of another layout or a re-run of the same one.
   */
  get placed(): PlacedLayout | null {
    return this.#placed;
  }

  /**
   * Computes a layout in the worker, or on the main thread when the worker
   * can't start, runs out of stack, or fails, and applies it to the graph.
   * Once a worker fails, every graph on the page computes on the main thread
   * from then on, and once a layout runs out of a worker's stack, so does
   * every later run of that layout.
   * Resolves once it's applied; rejects with a `LayoutError`, or with an
   * `AbortError` when it's stopped or a newer run replaces it.
   */
  async run(options: LayoutRunOptions): Promise<void> {
    // Invalid options leave the active run alone.
    assertDataOnly(options.layoutName, options.overrides);
    // A run the main thread computes snapshots the graph once its fallback
    // loads.
    const snapshot =
      workerMemory.failed ||
      workerMemory.overflowedLayouts.has(options.layoutName)
        ? null
        : createLayoutRequest(this.#cy, options);
    this.#stop(
      new DOMException("A newer layout replaced this one.", "AbortError"),
    );
    // Another graph's worker failed, so this graph's worker won't run again.
    if (workerMemory.failed) {
      this.#discardTransport();
    }
    const transport = snapshot && (this.#transport ?? this.#spawn());
    const runId = nextRunId++;

    return new Promise<void>((resolve, reject) => {
      const run: ActiveRun = {
        runId,
        indexById: snapshot?.indexById ?? new Map(),
        movedNodeIds: new Set(),
        runOptions: options,
        options: resolveLayoutOptions(options.layoutName, options.overrides),
        streamProgress: streamsProgress(options),
        // A run the main thread computes collects its nodes with its snapshot.
        nodes: snapshot?.nodes ?? this.#cy.collection(),
        phase: "computing",
        mainThread: null,
        preset: null,
        latestProgress: null,
        frame: null,
        releaseInteraction: null,
        resolve,
        reject,
      };
      this.#active = run;
      this.#setStatus({ phase: "computing", runId });
      if (snapshot && transport) {
        const { request } = snapshot;
        transport.post(
          { type: "run", runId, request },
          layoutRequestTransfer(request),
        );
      } else {
        void this.#computeOnMainThread(run);
      }
    });
  }

  /**
   * Stops the run `runId`, leaving its nodes where they are, if it's still the
   * current run.
   */
  cancel(runId: number): void {
    if (this.#active?.runId !== runId) {
      return;
    }
    this.#stop(new DOMException("The layout was stopped.", "AbortError"));
    this.#setStatus(IDLE);
  }

  /** Stops the current run and the worker, for a graph that's going away. */
  dispose(): void {
    this.#stop(new DOMException("The graph closed.", "AbortError"));
    this.#setStatus(IDLE);
    this.#discardTransport();
    if (!this.#cy.destroyed()) {
      this.#cy.off("drag", "node", this.#onDrag);
    }
  }

  readonly #onDrag = (event: cytoscape.EventObject) => {
    if (this.#active?.phase === "computing") {
      const node: cytoscape.NodeSingular = event.target;
      this.#active.movedNodeIds.add(node.id());
    }
  };

  #spawn(): LayoutTransport | null {
    try {
      const transport = this.#createTransport({
        onEvent: event => {
          if (this.#transport === transport) {
            this.#handleEvent(event);
          }
        },
        onFailure: error => {
          if (this.#transport === transport) {
            this.#handleFailure(error);
          }
        },
      });
      this.#transport = transport;
      return transport;
    } catch (cause) {
      this.#handleFailure(
        new LayoutError("The layout worker could not start.", { cause }),
      );
      return null;
    }
  }

  #handleEvent(event: LayoutWorkerEvent): void {
    const run = this.#active;
    if (run?.runId !== event.runId || run.phase !== "computing") {
      return;
    }
    switch (event.type) {
      case "progress":
        this.#showProgress(run, event.positions);
        return;
      case "done":
        this.#apply(run, event.positions);
        return;
      case "error":
        switch (event.kind) {
          case "stackOverflow":
            workerMemory.overflowedLayouts.add(run.runOptions.layoutName);
            void this.#computeOnMainThread(run);
            return;
          case "unavailable":
            this.#handleFailure(
              new LayoutError(
                `The layout worker could not load its layouts: ${event.message}`,
              ),
            );
            return;
          case "failed":
            this.#fail(run, new LayoutError(event.message));
            return;
        }
    }
  }

  /**
   * Computes a run on the main thread, as layouts ran before the worker. Safari
   * gives workers a far shallower stack, so a deep layout can overflow only
   * there, and a worker that won't load, or can't load its layouts, fails every
   * run.
   */
  async #computeOnMainThread(run: ActiveRun): Promise<void> {
    const mainThread = new AbortController();
    run.mainThread = mainThread;
    try {
      // Loaded on first use, so the layout engines stay out of the main chunk.
      const { computeLayout } = await import("./computeLayout");
      if (this.#active !== run) {
        return;
      }
      // Snapshot the graph as it is now, since it can change while the fallback
      // loads, and a run that started in the worker sent its buffers there.
      const { request, nodes, indexById } = createLayoutRequest(
        this.#cy,
        run.runOptions,
      );
      run.indexById = indexById;
      run.nodes = nodes;
      // A worker frame still waiting to draw is indexed by the old nodes.
      run.latestProgress = null;
      const positions = await computeLayout(
        request,
        progress => this.#showProgress(run, progress),
        mainThread.signal,
      );
      if (this.#active === run) {
        this.#apply(run, positions);
      }
    } catch (cause) {
      if (this.#active === run) {
        const message = cause instanceof Error ? cause.message : String(cause);
        this.#fail(run, new LayoutError(message, { cause }));
      }
    }
  }

  #showProgress(run: ActiveRun, positions: Float64Array): void {
    run.latestProgress = positions;
    // Each frame fits the viewport and moves every node, as D3 does today, so
    // a user's pan or drag would be undone every frame.
    if (!run.releaseInteraction) {
      this.#keepGrabbedNodes(run);
      run.releaseInteraction = this.#holdInteraction();
    }
    run.frame ??= requestAnimationFrame(() => {
      run.frame = null;
      this.#drawProgress(run);
    });
  }

  #drawProgress(run: ActiveRun): void {
    const positions = run.latestProgress;
    if (!positions || this.#active !== run) {
      return;
    }
    this.#leavePlacedLayout(run);
    const { nodes, options, movedNodeIds } = run;
    this.#cy.batch(() => {
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        // A parent's position moves its children.
        if (
          !node.removed() &&
          !node.isParent() &&
          !movedNodeIds.has(node.id())
        ) {
          node.position({ x: positions[2 * i], y: positions[2 * i + 1] });
        }
      }
    });
    if (options.fit) {
      this.#cy.fit(undefined, options.padding);
    }
  }

  /**
   * Leaves the nodes the user holds now where they are for the rest of the
   * run, since moving one would pull it out from under the pointer.
   */
  #keepGrabbedNodes(run: ActiveRun): void {
    this.#cy.nodes(":grabbed").forEach(node => {
      run.movedNodeIds.add(node.id());
    });
  }

  #holdInteraction(): () => void {
    const cy = this.#cy;
    const panning = cy.userPanningEnabled();
    const zooming = cy.userZoomingEnabled();
    const ungrabbable = cy.autoungrabify();
    cy.userPanningEnabled(false);
    cy.userZoomingEnabled(false);
    cy.autoungrabify(true);
    return () => {
      cy.userPanningEnabled(panning);
      cy.userZoomingEnabled(zooming);
      cy.autoungrabify(ungrabbable);
    };
  }

  #endProgress(run: ActiveRun): void {
    if (run.frame !== null) {
      cancelAnimationFrame(run.frame);
      run.frame = null;
    }
    run.releaseInteraction?.();
    run.releaseInteraction = null;
  }

  #handleFailure(error: LayoutError): void {
    logger.warn(
      "The layout worker failed, so layouts run on the main thread.",
      error,
    );
    this.#discardTransport();
    workerMemory.failed = true;
    const run = this.#active;
    if (run?.phase === "computing" && !run.mainThread) {
      void this.#computeOnMainThread(run);
    }
  }

  #apply(run: ActiveRun, positions: Float64Array): void {
    this.#endProgress(run);
    run.phase = "applying";
    this.#setStatus({ phase: "applying", runId: run.runId });
    this.#leavePlacedLayout(run);
    this.#keepGrabbedNodes(run);
    const { fit, padding, animationDuration, animationEasing } = run.options;
    // Preset leaves parents, locked nodes, and nodes without a position where
    // they are.
    const positionOf: FinalPosition = id => {
      const i = run.movedNodeIds.has(id) ? undefined : run.indexById.get(id);
      return i === undefined
        ? null
        : { x: positions[2 * i], y: positions[2 * i + 1] };
    };
    const preset = this.#cy.layout({
      name: "preset",
      // cytoscape passes the node, though its types say the node's id.
      positions: ((node: cytoscape.NodeSingular) =>
        positionOf(node.id())) as unknown as cytoscape.NodePositionFunction,
      animate: run.runOptions.animate && !run.streamProgress,
      animationDuration,
      animationEasing,
      fit,
      padding,
    });
    run.preset = preset;
    this.#camera = run.runOptions.onPlace?.(positionOf) ?? null;
    preset.one("layoutstop", () => {
      if (this.#active === run) {
        this.#finish(run);
      }
    });
    preset.run();
  }

  /**
   * Forgets the placed nodes once a run moves them, since a stop or a newer run
   * can leave them part way. Only a run of the same layout whose fixed nodes
   * are the placed `nodeIds` themselves holds them in place.
   */
  #leavePlacedLayout(run: ActiveRun): void {
    if (!this.#placed) {
      return;
    }
    const { layoutName, fixedNodeIds } = run.runOptions;
    if (
      layoutName !== this.#placed.layoutName ||
      fixedNodeIds !== this.#placed.nodeIds
    ) {
      this.#placed = null;
    }
  }

  #stop(reason: unknown): void {
    // Stopped even once its run has ended, so it can't pull the camera away
    // from a newer run.
    if (!this.#cy.destroyed()) {
      this.#camera?.stop();
    }
    this.#camera = null;
    const run = this.#active;
    if (!run) {
      return;
    }
    this.#active = null;
    this.#endProgress(run);
    if (run.phase === "computing") {
      // A run on the main thread leaves the worker free for other layouts.
      if (run.mainThread) {
        run.mainThread.abort(reason);
      } else {
        this.#discardTransport();
      }
    } else if (!this.#cy.destroyed()) {
      run.preset?.stop();
    }
    run.reject(reason);
  }

  #finish(run: ActiveRun): void {
    this.#active = null;
    this.#placed = {
      layoutName: run.runOptions.layoutName,
      nodeIds: new Set(run.indexById.keys()),
    };
    this.#endProgress(run);
    this.#setStatus(IDLE);
    run.resolve();
  }

  #fail(run: ActiveRun, error: LayoutError): void {
    this.#active = null;
    this.#endProgress(run);
    if (run.phase === "computing" && !run.mainThread) {
      this.#discardTransport();
    }
    this.#setStatus(IDLE);
    run.reject(error);
  }

  #discardTransport(): void {
    this.#transport?.terminate();
    this.#transport = null;
  }

  #setStatus(status: LayoutStatus): void {
    if (
      this.#status.phase !== status.phase ||
      runIdOf(this.#status) !== runIdOf(status)
    ) {
      this.#status = status;
      this.#onStatusChange(status);
    }
  }
}

function runIdOf(status: LayoutStatus): number | null {
  return status.phase === "idle" ? null : status.runId;
}
