import cytoscape from "cytoscape";
import cyCanvas from "cytoscape-canvas";
import {
  type ComponentPropsWithoutRef,
  memo,
  useImperativeHandle,
  useState,
} from "react";

import { DEFAULT_LAYOUT_NAME, type LayoutName } from "@/core/graphLayout";
import { cn } from "@/utils";

import type {
  Config,
  CytoscapeType,
  ExpandBehavior,
  GraphEdge,
  GraphNode,
  Selection,
} from "./Graph.model";
import type { UseAddClickEvents } from "./hooks/useAddClickEvents";
import type { BlastRadiusConfig } from "./hooks/useBlastRadius";
import type { ConnectionsFilterConfig } from "./hooks/useConnectionsFilter";
import type { StyleSelector, StyleSubscriber } from "./hooks/useManageStyles";
import type { BadgeRenderer } from "./hooks/useRenderBadges";
import type { LayoutError } from "./layout/LayoutError";
import type { LayoutsConfig } from "./layout/layoutRequest";

import { useGraphCanvas } from "./canvas/useGraphCanvas";
import { useGraphRef } from "./GraphContext";
import useAddClickEvents from "./hooks/useAddClickEvents";
import useBlastRadius from "./hooks/useBlastRadius";
import useConnectionsFilter from "./hooks/useConnectionsFilter";
import useInitCytoscape from "./hooks/useInitCytoscape";
import { useManageConfigChanges } from "./hooks/useManageConfigChanges";
import useManageElementsSelection from "./hooks/useManageElementsSelection";
import useManageStyles from "./hooks/useManageStyles";
import useRenderBadges from "./hooks/useRenderBadges";
import useUpdateLayout from "./hooks/useRunLayout";
import { GraphMinimap } from "./minimap/GraphMinimap";
import {
  type GraphLayoutHandle,
  useGraphLayoutHandle,
} from "./layout/useGraphLayoutHandle";
import { useLayoutRunner } from "./layout/useLayoutRunner";

cyCanvas(cytoscape);

const EMPTY_SET = new Set<string>();

export type GraphRef = { cytoscape?: CytoscapeType } & GraphLayoutHandle;

export interface GraphProps<
  TNode extends object = any,
  TEdge extends object = any,
>
  extends
    Config,
    Selection,
    Omit<UseAddClickEvents<TNode, TEdge>, "cy">,
    Omit<ComponentPropsWithoutRef<"div">, "children" | "styles"> {
  //Data inputs
  nodes: GraphNode[];
  edges: GraphEdge[];
  //styling
  styles?: {
    [selector: string]: StyleSelector;
  };
  /** Lets function mappers in `styles` signal that their values changed, so the canvas restyles in place. */
  subscribeStyles?: StyleSubscriber;
  useAnimation?: boolean;
  // internal state of the graph
  layout?: LayoutName;
  additionalLayoutsConfig?: LayoutsConfig;
  onLayoutUpdated?: (cy: CytoscapeType, layout: string) => any;
  /** Called when any layout the graph runs fails, including `GraphRef.runLayout`. Defaults to a toast. */
  onLayoutError?: (error: LayoutError) => void;
  /** How Graph View shows what a graph change added; see `ExpandBehavior`. */
  expandBehavior?: ExpandBehavior;
  //callbacks
  // TODO: Update callbacks type
  onGraphClick?: (...args: any) => any;
  onLayoutRunningChanged?: (...args: any) => any;
  onZoomChanged?: (...args: any) => any;
  onPanChanged?: (...args: any) => any;
  //components
  outOfFocusNodesIds?: Set<string>;
  outOfFocusEdgesIds?: Set<string>;
  //property getters
  /**
   * Blast Radius Config will configure how the graph will visualize elements near a reference node (inside the blast
   * radius) or far from any reference nodes (outside the blast radius).
   * Elements inside the blast radius will get the "blast-radius-filter-in" class
   * Elements outside the blast radius will get the "blast-radius-filter-out" class.
   */
  blastRadiusConfig?: BlastRadiusConfig;
  /**
   * Connection Filters will configure how the graph will visualize elements
   * connected to a reference node.
   * Elements with connections greater than or equal to the startValue
   * or less than or equal to the endValue will get the "connections-filter-in" class
   * Elements with connections less than or equal to the startValue
   * or greater than or equal to the endValue will get the "connections-filter-out" class.
   */
  connectionsFilterConfig?: ConnectionsFilterConfig;
  badgesEnabled?: boolean;
  /**
   * Allows to define as many node badges as needed
   * @param node - node data
   * @param boundingBox - actual node bounding box.
   *                    - (x, y) coordinates are the top-left corner of square that contains the node
   * @param context - CanvasRenderingContext2D allows to draw any figure into the badge canvas
   */
  getNodeBadges?: BadgeRenderer;
  /**
   * Allows to define as many group badges as needed
   * @param group - node data
   * @param boundingBox - actual node bounding box.
   *                    - (x, y) coordinates are the top-left corner of square that contains the node
   * @param context - CanvasRenderingContext2D allows to draw any figure into the badge canvas
   */
  getGroupBadges?: BadgeRenderer;
  /**
   * (Optional) Node Id set as primary
   */
  primaryNodeId?: string;
  /**
   * By default, if clicking on graph, nodes, or edges, the selection
   * state change. If "disableSelectionEvents" is true, the selection is
   * only managed by changes in "selectedNodesIds", "selectedEdgesIds", and
   * "selectedGroupsIds".
   * If "autounselectify" is true, all selection states will be disabled.
   */
  disableSelectionEvents?: boolean;

  hideDefaultNodeLabels?: boolean;
  defaultNodeLabelAttribute?: string;
  hideDefaultEdgeLabels?: boolean;
  defaultEdgeLabelAttribute?: string;
  /** Shows an overview of the whole graph in a corner, with the current view marked. */
  showMinimap?: boolean;
}

const DEFAULT_LAYOUT_CONFIG = {};

export const Graph = ({
  primaryNodeId,
  nodes,
  edges,
  selectedNodesIds,
  selectedEdgesIds,
  selectedGroupsIds,
  onSelectedElementIdsChange,
  onSelectedNodesIdsChange,
  onSelectedGroupsIdsChange,
  onSelectedEdgesIdsChange,
  className,
  styles,
  subscribeStyles,
  onEdgeClick,
  onEdgeRightClick,
  onEdgeDoubleClick,
  onNodeDoubleClick,
  onNodeClick,
  onNodeRightClick,
  onGraphClick,
  onGraphRightClick,
  layout = DEFAULT_LAYOUT_NAME,
  badgesEnabled = false,
  useAnimation = true,
  pan,
  additionalLayoutsConfig = DEFAULT_LAYOUT_CONFIG,
  blastRadiusConfig,
  connectionsFilterConfig,
  onLayoutRunningChanged,
  onLayoutUpdated,
  onLayoutError,
  minZoom = 0.01,
  maxZoom = 5,
  boxSelectionEnabled = true,
  zoom = 1,
  autounselectify = false,
  autolock = false,
  autoungrabify = false,
  selectionType = "single",
  userPanningEnabled = true,
  userZoomingEnabled = true,
  onZoomChanged,
  onPanChanged,
  outOfFocusNodesIds = EMPTY_SET,
  outOfFocusEdgesIds = EMPTY_SET,
  getNodeBadges,
  getGroupBadges,
  onGroupClick,
  onGroupDoubleClick,
  onNodeMouseDown,
  onNodeMouseOver,
  onNodeMouseOut,
  onEdgeMouseOut,
  onEdgeMouseOver,
  disableSelectionEvents = false,
  defaultNodeLabelAttribute,
  hideDefaultNodeLabels = false,
  defaultEdgeLabelAttribute,
  hideDefaultEdgeLabels = false,
  expandBehavior,
  showMinimap = false,
  ...props
}: GraphProps) => {
  // capture wrapper via callbackRef so it triggers a re-render (and thus our cy mounting effect)
  // https://reactjs.org/docs/hooks-faq.html#how-can-i-measure-a-dom-node
  const [wrapper, setWrapper] = useState<HTMLDivElement | null>(null);
  // init cytoscape instance and attach some events listeners
  const cy = useInitCytoscape({
    wrapper,
    onPanChanged,
    onZoomChanged,
    zoom,
    minZoom,
    pan,
    maxZoom,
    boxSelectionEnabled,
    autounselectify,
    autolock,
    autoungrabify,
    selectionType,
    userPanningEnabled,
    userZoomingEnabled,
  });

  const mounted = !!cy;
  const runner = useLayoutRunner(cy, running => {
    onLayoutRunningChanged?.(running);
  });

  useManageConfigChanges(
    {
      minZoom,
      maxZoom,
      boxSelectionEnabled,
      zoom,
      autounselectify,
      autolock,
      autoungrabify,
      selectionType,
      userPanningEnabled,
      userZoomingEnabled,
    },
    cy,
  );

  const graphStructureVersion = useGraphCanvas({
    cy,
    nodes,
    edges,
    outOfFocusNodesIds,
    outOfFocusEdgesIds,
  });

  useManageElementsSelection(
    {
      cy,
      selectedEdgesIds,
      selectedNodesIds,
      selectedGroupsIds,
      onSelectedElementIdsChange,
      onSelectedEdgesIdsChange,
      onSelectedNodesIdsChange,
      onSelectedGroupsIdsChange,
      graphStructureVersion,
    },
    {
      autounselectify,
      disableSelectionEvents,
    },
  );

  useManageStyles({
    cy,
    styles,
    subscribeStyles,
    layout,
    badgesEnabled,
    defaultNodeLabelAttribute,
    hideDefaultNodeLabels,
    defaultEdgeLabelAttribute,
    hideDefaultEdgeLabels,
  });

  useAddClickEvents({
    cy,
    onEdgeClick,
    onEdgeDoubleClick,
    onGraphClick,
    onGraphRightClick,
    onNodeClick,
    onNodeDoubleClick,
    onNodeRightClick,
    onEdgeRightClick,
    onGroupClick,
    onGroupDoubleClick,
    onNodeMouseDown,
    onNodeMouseOver,
    onNodeMouseOut,
    onEdgeMouseOut,
    onEdgeMouseOver,
  });

  useRenderBadges({
    cy,
    badgesEnabled,
    mounted,
    getNodeBadges,
    getGroupBadges,
    primaryNodeId,
  });

  useBlastRadius(graphStructureVersion, cy, blastRadiusConfig);
  useConnectionsFilter(graphStructureVersion, cy, connectionsFilterConfig);

  useUpdateLayout({
    cy,
    runner,
    layout,
    additionalLayoutsConfig,
    useAnimation,
    onLayoutUpdated,
    onLayoutError,
    graphStructureVersion,
    expandBehavior,
  });

  // Set the graphRef context value so that the GraphContextProvider can access the graphRef
  const graphRef = useGraphRef();
  const layoutHandle = useGraphLayoutHandle({
    runner,
    layout,
    additionalLayoutsConfig,
    useAnimation,
    onLayoutError,
  });
  useImperativeHandle(graphRef, () => ({ cytoscape: cy, ...layoutHandle }), [
    cy,
    layoutHandle,
  ]);

  const isEmpty = !nodes.length && !edges.length;

  // The minimap stays outside the Cytoscape container, since the screenshot
  // copies every canvas inside it. `isolate` keeps the badge canvas's z-index
  // inside the container, below the minimap. The container is sized with
  // `size-full`, not `absolute`, because Cytoscape's own stylesheet sets
  // `position: relative` on it.
  return (
    <div
      className={cn("relative size-full overflow-hidden", className)}
      inert={isEmpty}
      {...props}
    >
      <div className="isolate size-full" ref={setWrapper} />
      {showMinimap && cy && !isEmpty ? <GraphMinimap cy={cy} /> : null}
    </div>
  );
};

export default memo(Graph);
