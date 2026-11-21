import { saveAs } from "file-saver";
import { useEffect, useState } from "react";

import { useGraphRef } from "@/components/Graph/GraphContext";
import {
  createRenderedEdgeId,
  createRenderedVertexId,
  type EdgeId,
  type VertexId,
} from "@/core";

import { nextZoomLevel, type ZoomDirection } from "./helpers/nextZoomLevel";
import { reportLayoutRejection } from "./layout/notifyLayoutError";

const ANIMATION_DURATION = 150;
const ANIMATION_EASING = "ease-in-out-cubic";

export function useGraphGlobalActions() {
  const graphRef = useGraphRef();
  const [isZoomInDisabled, setIsZoomInDisabled] = useState(false);
  const [isZoomOutDisabled, setIsZoomOutDisabled] = useState(false);

  useEffect(() => {
    const updateFunction = () => {
      setIsZoomInDisabled(
        graphRef?.current?.cytoscape?.zoom() ===
          graphRef?.current?.cytoscape?.maxZoom(),
      );
      setIsZoomOutDisabled(
        graphRef?.current?.cytoscape?.zoom() ===
          graphRef?.current?.cytoscape?.minZoom(),
      );
    };
    // Call to set values on initialization
    updateFunction();

    const cy = graphRef?.current?.cytoscape;
    if (cy) {
      cy.on("zoom", updateFunction);
      return () => {
        cy.off("zoom", updateFunction);
      };
    }
    // graphRef is a reference that doesn't change but cytoscape can
    // oxlint-disable-next-line react/exhaustive-deps
    // oxlint-disable-next-line react-compiler/refs
  }, [graphRef?.current?.cytoscape]);

  const onFitSelectionToCanvas = () => {
    const cy = graphRef?.current?.cytoscape;
    if (!cy) {
      return;
    }

    const elements = cy.elements(":selected");
    cy.animate({
      fit: { eles: elements, padding: 48 },
      duration: ANIMATION_DURATION,
      easing: ANIMATION_EASING,
    });
  };

  const onFitVertexToCanvas = (vertexId: VertexId) => {
    const cy = graphRef?.current?.cytoscape;
    if (!cy) {
      return;
    }

    const id = createRenderedVertexId(vertexId);
    const element = cy.getElementById(id);
    cy.animate({
      fit: { eles: element, padding: 48 },
      duration: ANIMATION_DURATION,
      easing: ANIMATION_EASING,
    });
  };

  const onFitEdgeToCanvas = (edgeId: EdgeId) => {
    const cy = graphRef?.current?.cytoscape;
    if (!cy) {
      return;
    }

    const id = createRenderedEdgeId(edgeId);
    const element = cy.getElementById(id);
    cy.animate({
      fit: { eles: element, padding: 48 },
      duration: ANIMATION_DURATION,
      easing: ANIMATION_EASING,
    });
  };

  const onFitAllToCanvas = () => {
    const cy = graphRef?.current?.cytoscape;
    if (!cy) {
      return;
    }

    cy.animate({
      fit: { eles: cy.elements(), padding: 48 },
      duration: ANIMATION_DURATION,
      easing: ANIMATION_EASING,
    });
  };

  const onCenterGraph = () => {
    const cy = graphRef?.current?.cytoscape;
    if (!cy) {
      return;
    }

    const selectedElements = cy.elements(":selected");
    cy.animate({
      center: {
        eles: selectedElements.nonempty() ? selectedElements : cy.elements(),
      },
      duration: ANIMATION_DURATION,
      easing: ANIMATION_EASING,
    });
  };

  const onCenterVertex = (vertexId: VertexId) => {
    const cy = graphRef?.current?.cytoscape;
    if (!cy) {
      return;
    }

    const id = createRenderedVertexId(vertexId);
    const element = cy.getElementById(id);
    cy.animate({
      center: { eles: element },
      duration: ANIMATION_DURATION,
      easing: ANIMATION_EASING,
    });
  };

  const onCenterEdge = (edgeId: EdgeId) => {
    const cy = graphRef?.current?.cytoscape;
    if (!cy) {
      return;
    }

    const id = createRenderedEdgeId(edgeId);
    const selectedElements = cy.getElementById(id);
    cy.animate({
      center: { eles: selectedElements },
      duration: ANIMATION_DURATION,
      easing: ANIMATION_EASING,
    });
  };

  const onRunLayout = async () => {
    try {
      await graphRef.current?.runLayout();
    } catch (error) {
      // The graph has already reported a failed layout.
      reportLayoutRejection(error, () => {});
    }
  };

  const onCancelLayout = () => {
    graphRef.current?.cancelLayout();
  };

  const onCenterEntireGraph = () => {
    const cy = graphRef?.current?.cytoscape;
    if (!cy) {
      return;
    }

    cy.animate({
      center: { eles: cy.elements() },
      duration: ANIMATION_DURATION,
      easing: ANIMATION_EASING,
    });
  };

  const onSaveScreenshot = () => {
    const cy = graphRef?.current?.cytoscape;
    if (!cy) {
      return;
    }

    // cy.png does NOT RENDER CUSTOM BADGES
    // such node name or connections because they are rendered using
    // cytoscape-canvas plugin.
    // The alternative is export the current view of the graph by merging all
    // canvases under the cytoscape root container.

    // Get all canvases from the container
    const canvases = cy.container()?.querySelectorAll("canvas");

    if (!canvases || canvases.length === 0) {
      return;
    }

    // Create a canvas element and assign to it the same size that one of the
    // cytoscape canvases
    const canvas = document.createElement("canvas");
    canvas.width = canvases[0].width;
    canvas.height = canvases[0].height;
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      return;
    }

    // Copy each canvas from cytoscape into the new canvas
    canvases.forEach(cnvs => {
      ctx.drawImage(cnvs, 0, 0);
    });

    const data = canvas.toDataURL("image/png", 1);
    saveAs(data, `graph-${new Date().getTime()}.png`);
  };

  const zoomAboutViewportCenter = (direction: ZoomDirection) => {
    const cy = graphRef?.current?.cytoscape;
    if (!cy) {
      return;
    }

    cy.animate({
      zoom: {
        level: nextZoomLevel(cy.zoom(), direction, cy.minZoom(), cy.maxZoom()),
        renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
      },
      duration: ANIMATION_DURATION,
      easing: ANIMATION_EASING,
    });
  };

  const onZoomIn = () => zoomAboutViewportCenter("in");
  const onZoomOut = () => zoomAboutViewportCenter("out");

  return {
    onFitSelectionToCanvas,
    onFitVertexToCanvas,
    onFitEdgeToCanvas,
    onFitAllToCanvas,
    onRunLayout,
    onCancelLayout,
    onCenterGraph,
    onCenterVertex,
    onCenterEdge,
    onCenterEntireGraph,
    onSaveScreenshot,
    onZoomIn,
    onZoomOut,
    isZoomInDisabled,
    isZoomOutDisabled,
  };
}
