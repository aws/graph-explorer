import type cytoscape from "cytoscape";

import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";

import type { LayoutName } from "@/core/graphLayout";

import type { SubscribeToStructure } from "../canvas/GraphCanvas";
import type { CytoscapeType, ExpandBehavior } from "../Graph.model";
import type { LayoutsConfig } from "../layout/layoutRequest";
import type { LayoutRunner } from "../layout/LayoutRunner";

import { revealNodes } from "../expand/camera";
import { type GraphChange, readGraphChange } from "../expand/graphChange";
import { highlight } from "../expand/highlight";
import { holdsPlacedNodes } from "../layout/holdsPlacedNodes";
import {
  notifyLayoutError,
  reportLayoutRejection,
} from "../layout/notifyLayoutError";

const EMPTY_SET: ReadonlySet<string> = new Set<string>();

/**
 * The nodes an expand's run reveals and rings once it applies, and the camera
 * glide that still reveals them after the run settles.
 */
type ExpandMarks = {
  revealIds: string[];
  highlightIds: string[];
  glide?: cytoscape.AnimationManipulation;
};

/** The inputs a layout run reads, other than the graph. */
type LayoutInputs = {
  cy: CytoscapeType;
  runner: LayoutRunner;
  layout: LayoutName;
  additionalLayoutsConfig: LayoutsConfig;
  useAnimation: boolean;
};

interface UseUpdateLayout {
  cy?: CytoscapeType;
  runner?: LayoutRunner;
  layout?: LayoutName;
  additionalLayoutsConfig: LayoutsConfig;
  useAnimation: boolean;
  onLayoutUpdated?: (cy: CytoscapeType, layout: string) => void;
  onStructureChange: SubscribeToStructure;
  expandBehavior?: ExpandBehavior;
}

/**
 * Performs a layout on the graph when new nodes or edges are added or removed.
 *
 * Previous nodes are held in place by the layout, not locked on the canvas,
 * when `holdsPlacedNodes` says the layout holds them. With `expandBehavior`,
 * an expand grows its new nodes out of the expanded node, moves the camera
 * only as far as it needs to show them, and rings the nodes it adds and links
 * once the layout places them.
 */
function useUpdateLayout({
  cy,
  runner,
  layout,
  additionalLayoutsConfig,
  onLayoutUpdated,
  useAnimation,
  onStructureChange,
  expandBehavior,
}: UseUpdateLayout) {
  const previousNodesRef = useRef(new Set<string>());
  const previousEdgesRef = useRef(new Set<string>());
  const previousLayoutRef = useRef(layout);
  /** Whether the canvas has had an element, and whether one was added or removed since the last run. */
  const structureRef = useRef({ shown: false, changed: false });
  /** What the last run ran with, so a commit that changed the graph and the layout runs once. */
  const lastRunRef = useRef<LayoutInputs | null>(null);
  /**
   * The marks of the latest expand whose run hasn't settled, or only what it
   * reveals and the glide revealing it once it settles.
   */
  const pendingExpandRef = useRef<ExpandMarks | null>(null);

  const onLayoutUpdatedEvent = useEffectEvent(
    (cy: CytoscapeType, layout: string) => onLayoutUpdated?.(cy, layout),
  );
  /** What an expand added, for a Graph with expand behavior. */
  const readExpand = useEffectEvent(
    (cy: CytoscapeType): GraphChange | undefined => {
      if (!expandBehavior) {
        return undefined;
      }
      return readGraphChange({
        cy,
        previousNodeIds: previousNodesRef.current,
        previousEdgeIds: previousEdgesRef.current,
        isKnown: id => expandBehavior.knownNodeIds.has(id),
      });
    },
  );
  const highlightsExpand = useEffectEvent(
    () => expandBehavior?.highlight === true,
  );
  const rememberShownNodes = useEffectEvent((cy: CytoscapeType) => {
    cy.nodes().forEach(node => {
      expandBehavior?.knownNodeIds.add(node.id());
    });
  });

  const runLayout = useEffectEvent(() => {
    // Skip until the canvas has an element
    if (!cy || !runner || !layout || !structureRef.current.shown) {
      return;
    }

    const graphChanged = structureRef.current.changed;
    structureRef.current.changed = false;
    // A commit that changed the graph and the layout once ran two layouts, the
    // second as an expand that kept the camera, so with expand behavior this
    // one run keeps it too.
    const keepsCamera =
      graphChanged &&
      lastRunRef.current !== null &&
      previousLayoutRef.current !== layout &&
      expandBehavior !== undefined &&
      cy.nodes().nonempty();
    lastRunRef.current = {
      cy,
      runner,
      layout,
      additionalLayoutsConfig,
      useAnimation,
    };

    // Hold the nodes the last applied run placed only when the graph changed,
    // that run used this layout, and this layout holds them. A new layout
    // rearranges every node, even when the graph changes before its first run
    // applies.
    const placed = runner.placed;
    const fixedNodeIds =
      graphChanged &&
      placed?.layoutName === layout &&
      holdsPlacedNodes(layout, useAnimation)
        ? placed.nodeIds
        : EMPTY_SET;

    // Only an expand under an unchanged layout counts as one.
    const change =
      graphChanged &&
      previousLayoutRef.current === layout &&
      previousNodesRef.current.size > 0
        ? readExpand(cy)
        : undefined;

    const freshIds = change?.freshIds ?? [];
    const anchor = change?.anchorId
      ? cy.getElementById(change.anchorId)
      : undefined;
    if (anchor?.nonempty()) {
      // New nodes grow out of the node they were expanded from.
      const start = anchor.position();
      cy.batch(() => {
        freshIds.forEach(id => cy.getElementById(id).position({ ...start }));
      });
    }
    // An expand that replaces another expand's run before it settles takes on
    // what that run would have revealed and rung, while it's on the canvas.
    // Once that run settles, it takes on what the run reveals only while the
    // run's camera glide plays, since a newer run or Stop Layout stops it.
    const latest = change ? pendingExpandRef.current : null;
    const pending = latest?.glide && !latest.glide.playing() ? null : latest;
    const stillShown = (ids: string[] = []) =>
      ids.filter(id => cy.getElementById(id).nonempty());
    // The camera moves only for an expand that added a node the canvas has
    // not shown.
    const revealIds = [
      ...new Set([
        ...stillShown(pending?.revealIds),
        ...(change && freshIds.length
          ? [
              ...freshIds,
              ...change.linkedIds,
              ...(change.anchorId ? [change.anchorId] : []),
            ]
          : []),
      ]),
    ];
    const highlightIds =
      change && highlightsExpand()
        ? [
            ...new Set([
              ...stillShown(pending?.highlightIds),
              ...change.freshIds,
              ...change.linkedIds,
            ]),
          ]
        : [];
    const marks: ExpandMarks = { revealIds, highlightIds };
    pendingExpandRef.current = marks;

    const overrides = additionalLayoutsConfig[layout] ?? {};
    let glide: cytoscape.AnimationManipulation | undefined;
    // Perform the layout for any new nodes
    void runner
      .run({
        layoutName: layout,
        // An expand moves the camera only as far as it needs, so it never fits.
        overrides:
          change || keepsCamera ? { ...overrides, fit: false } : overrides,
        animate: useAnimation,
        fixedNodeIds,
        onPlace: revealIds.length
          ? finalPosition => {
              glide = revealNodes(cy, revealIds, finalPosition);
              return glide;
            }
          : undefined,
      })
      .finally(() => {
        // Replaced by a run other than an expand's, so no later expand takes
        // on its marks.
        if (pendingExpandRef.current !== marks) {
          return;
        }
        // Its camera can glide on after the run settles, so a later expand
        // reveals these nodes too while the glide plays. The ring shows as this
        // run settles, so it isn't carried.
        pendingExpandRef.current = glide?.playing()
          ? { revealIds, highlightIds: [], glide }
          : null;
      })
      .then(
        () => {
          // The ring waits for the result, so it marks nodes where they land.
          if (highlightIds.length) {
            highlight(cy, highlightIds);
          }
          onLayoutUpdatedEvent(cy, layout);
        },
        (error: unknown) => reportLayoutRejection(error, notifyLayoutError),
      );

    rememberShownNodes(cy);

    // Update the refs for previous state so we can compare the next time the graph is updated
    previousLayoutRef.current = layout;
    previousNodesRef.current = new Set(cy.nodes().map(node => node.id()));
    previousEdgesRef.current = new Set(cy.edges().map(edge => edge.id()));
  });

  // Subscribes before the canvas attaches, which it does in a passive effect.
  useLayoutEffect(
    () =>
      onStructureChange(() => {
        structureRef.current = { shown: true, changed: true };
        runLayout();
      }),
    [onStructureChange],
  );

  useEffect(() => {
    const last = lastRunRef.current;
    if (
      last &&
      last.cy === cy &&
      last.runner === runner &&
      last.layout === layout &&
      last.additionalLayoutsConfig === additionalLayoutsConfig &&
      last.useAnimation === useAnimation
    ) {
      return;
    }
    runLayout();
  }, [cy, runner, layout, additionalLayoutsConfig, useAnimation]);
}

export default useUpdateLayout;
