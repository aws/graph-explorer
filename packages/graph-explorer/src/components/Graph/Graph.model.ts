import type cytoscape from "cytoscape";

import type { PositionMap } from "./stableLayout/geometry";

export type CytoscapeCanvas = {
  cyCanvas: () => CytoscapeCanvas;
  getCanvas: () => HTMLCanvasElement;
  clear: (context: CanvasRenderingContext2D) => void;
  resetTransform: (context: CanvasRenderingContext2D) => void;
  setTransform: (context: CanvasRenderingContext2D) => void;
};

export type CytoscapeType = cytoscape.Core & Partial<CytoscapeCanvas>;

/**
 * How Graph View keeps its drawing when the graph changes: new nodes are placed and glide in without a layout run, a
 * fading ring marks what an expand added, and the camera moves only as far as it needs. A Graph without it runs its
 * Layout on every change.
 */
export type ExpandBehavior = {
  /** Every node this canvas has shown, so a node a filter hid is not taken for a new one when it comes back. The caller owns its lifetime. */
  knownNodeIds: Set<string>;
  /** Last known position of each node this canvas has shown. The caller owns its lifetime. */
  positions: PositionMap;
  /** Whether an expand rings the nodes it adds and the nodes already on the canvas that gained an edge. */
  highlight: boolean;
};

export type Config = {
  minZoom?: number;
  maxZoom?: number;
  boxSelectionEnabled?: boolean;
  zoom?: number;
  autounselectify?: boolean;
  autolock?: boolean;
  autoungrabify?: boolean;
  selectionType?: "additive" | "single";
  userPanningEnabled?: boolean;
  userZoomingEnabled?: boolean;
  pan?: {
    x: number;
    y: number;
  };
};

export type SelectedElements = {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
  groupIds: Set<string>;
};

export type Selection = {
  selectedNodesIds?: Array<string> | Set<string>;
  selectedEdgesIds?: Array<string> | Set<string>;
  selectedGroupsIds?: Array<string> | Set<string>;
  onSelectedElementIdsChange?(selected: SelectedElements): void;
  onSelectedNodesIdsChange?(nodesIds: Array<string> | Set<string>): void;
  onSelectedGroupsIdsChange?(
    groupsIds: Array<string> | Set<string>,
    visibleChildrenIds: Array<string> | Set<string>,
  ): void;
  onSelectedEdgesIdsChange?(edgesIds: Array<string> | Set<string>): void;
};

export type GraphNode = {
  data: {
    id: string;
  };
};

export type GraphEdge = {
  data: {
    id: string;
    source: string;
    target: string;
  };
};

export type TextStyle = {
  background: string;
  border: {
    width: number;
    opacity: number;
    color: string;
    style: cytoscape.Css.LineStyle;
  };
  color: string;
  fontSize: number;
  hAlign: "left" | "right" | "center";
  maxWidth: number;
  minZoomedFontSize: number;
  opacity: number;
  padding: number;
  rotation: string;
  shape: "rectangle" | "round-rectangle";
  vAlign: "bottom" | "top" | "center";
  vMargin: number;
  wrap: "none" | "wrap" | "ellipsis";
};

export type RenderedNodeStyle = {
  background: string;
  backgroundFit?: "none" | "contain" | "cover";
  backgroundWidth?: string;
  backgroundHeight?: string;
  backgroundImage?: string;
  backgroundOpacity: number;
  borderColor: string;
  borderOpacity: number;
  borderStyle: cytoscape.Css.LineStyle;
  borderWidth: number;
  color: string;
  height: number;
  label?: string | ((node: cytoscape.NodeSingular) => string);
  opacity: number;
  padding: number;
  shape: cytoscape.Css.NodeShape;
  text: TextStyle;
  transitionDuration?: string;
  transitionProperty?: string;
  visible?: boolean;
  width: number;
  underlayOpacity?: number;
  underlayColor?: string;
};

export type CyTextStyle = {
  textBackgroundColor: string;
  textBackgroundOpacity: number;
  textBackgroundPadding: number;
  textBackgroundShape: "rectangle" | "round-rectangle";
  textBorderColor: string;
  textBorderOpacity: number;
  textBorderStyle: "solid" | "dotted" | "dashed" | "double";
  textBorderWidth: number;
  color: string;
  textHalign: "left" | "right" | "center";
  textMarginY: number;
  textMaxWidth: number;
  minZoomedFontSize: number;
  textRotation: string;
  textValign: "bottom" | "top" | "center";
  textWrap: "none" | "wrap" | "ellipsis";
};

export type CyNodeStyle = CyTextStyle & {
  backgroundColor: string;
  backgroundFit?: "none" | "contain" | "cover";
  backgroundHeight?: string;
  backgroundImage?: string;
  backgroundOpacity: number;
  backgroundWidth?: string;
  borderColor: string;
  borderOpacity: number;
  borderStyle: cytoscape.Css.LineStyle;
  borderWidth: number;
  color: string;
  display?: string;
  fontSize: number;
  height: number;
  label?: string | ((node: cytoscape.NodeSingular) => string);
  opacity: number;
  padding?: number;
  shape: cytoscape.Css.NodeShape;
  transitionDuration?: string;
  transitionProperty?: string;
  underlayColor?: string;
  underlayOpacity?: number;
  width: number;
};

export type CurveStyle =
  | "haystack"
  | "straight"
  | "bezier"
  | "unbundled-bezier"
  | "segments"
  | "taxi";

export type RenderedEdgeStyle = {
  color: string;
  curveStyle: CurveStyle;
  label?: string | ((edge: cytoscape.EdgeSingular) => string);
  lineCap: "butt" | "round" | "square";
  lineColor: string;
  lineStyle: cytoscape.Css.LineStyle;
  opacity: number;
  sourceArrowColor: string;
  sourceArrowShape: cytoscape.Css.ArrowShape;
  targetArrowColor: string;
  targetArrowShape: cytoscape.Css.ArrowShape;
  taxiDirection?: string;
  text: TextStyle;
  transitionDuration?: string;
  transitionProperty?: string;
  visible: boolean;
  width: number;
  underlayOpacity?: number;
  underlayColor?: string;
  underlayPadding?: number;
};

export type CyEdgeStyle = CyTextStyle & {
  background: string;
  color: string;
  curveStyle: CurveStyle;
  display?: string;
  fontSize: number;
  label?: string | ((edge: cytoscape.EdgeSingular) => string);
  lineCap: "butt" | "round" | "square";
  lineColor: string;
  lineStyle: cytoscape.Css.LineStyle;
  opacity: number;
  sourceArrowColor: string;
  sourceArrowShape: cytoscape.Css.ArrowShape;
  targetArrowColor: string;
  targetArrowShape: cytoscape.Css.ArrowShape;
  transitionDuration?: string;
  transitionProperty?: string;
  width: number;
  underlayOpacity?: number;
  underlayColor?: string;
  underlayPadding?: number;
};
