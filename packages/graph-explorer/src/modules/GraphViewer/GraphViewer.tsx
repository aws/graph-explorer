import { useAtomValue } from "jotai";
import { BadgeInfoIcon } from "lucide-react";
import {
  Activity,
  type ComponentPropsWithRef,
  type MouseEvent,
  useState,
} from "react";

import type { ElementEventCallback } from "@/components/Graph/canvas/canvasEvents";

import {
  Button,
  Panel,
  PanelContent,
  PanelHeader,
  PanelHeaderActions,
  PanelHeaderCloseButton,
  PanelHeaderDivider,
  PanelTitle,
  VertexSymbolByType,
  IriTooltip,
} from "@/components";
import {
  ClearCanvasButton,
  DownloadScreenshotButton,
  Graph,
  GraphOptionsButton,
  GraphProvider,
  MinimapToggleButton,
  RerunLayoutButton,
  type SelectedElements,
  SelectLayout,
  ZoomInButton,
  ZoomOutButton,
  ZoomToFitButton,
} from "@/components/Graph";
import {
  createRenderedEdgeId,
  createRenderedVertexId,
  getEdgeIdFromRenderedEdgeId,
  getVertexIdFromRenderedVertexId,
  graphViewLayoutAlgorithmAtom,
  type RenderedEdgeId,
  type RenderedVertex,
  type RenderedVertexId,
  useDisplayVertexTypeConfigs,
  useGraphViewMinimap,
  useHighlightOnExpand,
  useRenderedEntities,
} from "@/core";
import { edgesOutOfFocusIdsAtom } from "@/core/StateProvider/edges";
import { nodesOutOfFocusIdsAtom } from "@/core/StateProvider/nodes";
import { useExpandNode } from "@/hooks";
import { useDefaultNeighborExpansionLimit } from "@/hooks/useExpandNode";
import { cn, isVisible } from "@/utils";

import { ExportGraphButton } from "./ExportGraphButton";
import { GraphViewerEmptyState } from "./GraphViewerEmptyState";
import { HighlightOnExpandSetting } from "./HighlightOnExpandSetting";
import { ImportGraphButton } from "./ImportGraphButton";
import ContextMenu from "./internalComponents/ContextMenu";
import useContextMenu from "./useContextMenu";
import { useForgetNodesOutsideSession } from "./useForgetNodesOutsideSession";
import { useGraphSelection } from "./useGraphSelection";
import useGraphStyles from "./useGraphStyles";
import useNodeBadges from "./useNodeBadges";

/** Nodes Graph View has shown, kept across remounts so a node a filter hid is still known when it comes back. */
const graphViewKnownNodeIds = new Set<string>();

// Prevent open context menu on Windows
function onContextMenu(e: MouseEvent<HTMLDivElement>) {
  e.preventDefault();
  e.stopPropagation();
}

export default function GraphViewer({
  className,
  ...props
}: Omit<ComponentPropsWithRef<"div">, "children" | "onContextMenu">) {
  return (
    <GraphProvider>
      <GraphViewerContent className={className} {...props} />
    </GraphProvider>
  );
}

function GraphViewerContent({
  className,
  ...props
}: Omit<ComponentPropsWithRef<"div">, "children" | "onContextMenu">) {
  const { graphSelection, replaceGraphSelection } = useGraphSelection();
  const selectedVertices = graphSelection.vertices.map(createRenderedVertexId);
  const selectedEdges = graphSelection.edges.map(createRenderedEdgeId);

  const nodesOutIds = useAtomValue(nodesOutOfFocusIdsAtom);
  const edgesOutIds = useAtomValue(edgesOutOfFocusIdsAtom);

  // Map the ids to rendered IDs for compatibility with Cytoscape
  const nodesOutRenderedIds = new Set(
    Array.from(nodesOutIds).map(createRenderedVertexId),
  );
  const edgesOutRenderedIds = new Set(
    Array.from(edgesOutIds).map(createRenderedEdgeId),
  );

  const onSelectedElementIdsChange = ({
    nodeIds,
    edgeIds,
  }: SelectedElements) => {
    // Map the rendered ids to the original ids and change selection
    replaceGraphSelection({
      vertices: Array.from((nodeIds as Set<RenderedVertexId>).values()).map(
        getVertexIdFromRenderedVertexId,
      ),
      edges: Array.from((edgeIds as Set<RenderedEdgeId>).values()).map(
        getEdgeIdFromRenderedEdgeId,
      ),
      disableSideEffects: false,
    });
  };

  const [legendOpen, setLegendOpen] = useState(false);

  const {
    clearAllLayers,
    contextLayerProps,
    contextNodeId,
    contextEdgeId,
    isContextOpen,
    onGraphRightClick,
    onNodeRightClick,
    onEdgeRightClick,
    parentRef,
    renderContextLayer,
  } = useContextMenu();

  const { styles, subscribeStyles } = useGraphStyles();
  const getNodeBadges = useNodeBadges();

  const { expandNode } = useExpandNode();
  const defaultNeighborExpansionLimit = useDefaultNeighborExpansionLimit();
  const onNodeDoubleClick: ElementEventCallback<RenderedVertex["data"]> = (
    _,
    vertex,
  ) => {
    expandNode({
      vertexId: vertex.vertexId,
      limit: defaultNeighborExpansionLimit ?? undefined,
    });
  };

  const layout = useAtomValue(graphViewLayoutAlgorithmAtom);
  const [highlightOnExpand] = useHighlightOnExpand();
  const [showMinimap, setShowMinimap] = useGraphViewMinimap();
  useForgetNodesOutsideSession(graphViewKnownNodeIds);

  const { vertices: nodes, edges } = useRenderedEntities();

  const isEmpty = !nodes.length && !edges.length;

  return (
    <div className={cn("size-full min-h-0 grow", className)} {...props}>
      <Panel>
        <PanelHeader>
          <PanelTitle>Graph View</PanelTitle>
          <PanelHeaderActions>
            <SelectLayout
              className="max-w-64 min-w-auto"
              layoutAtom={graphViewLayoutAlgorithmAtom}
            />
            <RerunLayoutButton />
            <ZoomToFitButton />
            <MinimapToggleButton
              pressed={showMinimap}
              onPressedChange={setShowMinimap}
            />
            <GraphOptionsButton>
              <HighlightOnExpandSetting />
            </GraphOptionsButton>
            <div className="grow" />
            <DownloadScreenshotButton />
            <ExportGraphButton />
            <ImportGraphButton />
            <PanelHeaderDivider />
            <ZoomInButton />
            <ZoomOutButton />
            <PanelHeaderDivider />
            <ClearCanvasButton />
            <Button
              tooltip="Legend"
              variant="ghost"
              size="icon"
              onClick={() => setLegendOpen(open => !open)}
            >
              <BadgeInfoIcon />
            </Button>
          </PanelHeaderActions>
        </PanelHeader>
        <PanelContent className="bg-workspace-canvas grid" ref={parentRef}>
          <Graph
            nodes={nodes}
            edges={edges}
            badgesEnabled={false}
            getNodeBadges={getNodeBadges(nodesOutRenderedIds)}
            selectedNodesIds={selectedVertices}
            selectedEdgesIds={selectedEdges}
            outOfFocusNodesIds={nodesOutRenderedIds}
            outOfFocusEdgesIds={edgesOutRenderedIds}
            onSelectedElementIdsChange={onSelectedElementIdsChange}
            onNodeDoubleClick={onNodeDoubleClick}
            onNodeRightClick={onNodeRightClick}
            onEdgeRightClick={onEdgeRightClick}
            onGraphRightClick={onGraphRightClick}
            styles={styles}
            subscribeStyles={subscribeStyles}
            layout={layout}
            expandBehavior={{
              knownNodeIds: graphViewKnownNodeIds,
              highlight: highlightOnExpand,
            }}
            showMinimap={showMinimap}
            className="col-start-1 row-start-1 min-h-0 min-w-0"
            onContextMenu={onContextMenu}
          />
          {isContextOpen &&
            renderContextLayer(
              <div
                {...contextLayerProps}
                style={contextLayerProps.style}
                className="z-menu"
              >
                <ContextMenu
                  onClose={clearAllLayers}
                  affectedNodesIds={contextNodeId ? [contextNodeId] : []}
                  affectedEdgesIds={contextEdgeId ? [contextEdgeId] : []}
                />
              </div>,
            )}

          <Activity mode={isVisible(isEmpty)}>
            <GraphViewerEmptyState className="col-start-1 row-start-1" />
          </Activity>
          <Activity mode={isVisible(legendOpen)}>
            <div className="z-20 col-start-1 row-start-1 grid min-h-0 justify-self-end p-3">
              <Legend onClose={() => setLegendOpen(false)} />
            </div>
          </Activity>
        </PanelContent>
      </Panel>
    </div>
  );
}

function Legend({
  onClose,
  className,
  ...props
}: { onClose: () => void } & ComponentPropsWithRef<typeof Panel>) {
  const vtConfigs = Array.from(useDisplayVertexTypeConfigs().values());

  return (
    <Panel className={cn("max-w-md shadow-md", className)} {...props}>
      <PanelHeader>
        <PanelTitle>Legend</PanelTitle>
        <PanelHeaderActions>
          <PanelHeaderCloseButton onClose={onClose} />
        </PanelHeaderActions>
      </PanelHeader>
      <PanelContent className="p-3">
        <ul className="space-y-3">
          {vtConfigs.map(vtConfig => (
            <li
              key={vtConfig.type}
              className="gx-wrap-break-word flex items-center gap-3 text-base font-medium"
            >
              <VertexSymbolByType
                vertexType={vtConfig.type}
                className="size-9"
              />
              <IriTooltip iri={vtConfig.displayLabelIri}>
                <span>{vtConfig.displayLabel}</span>
              </IriTooltip>
            </li>
          ))}
        </ul>
      </PanelContent>
    </Panel>
  );
}
