import cytoscape from "cytoscape";
import clamp from "lodash/clamp";
import debounce from "lodash/debounce";
import { useEffect, useRef, useState } from "react";

import { useDeepMemo } from "@/hooks";

import type { GraphProps } from "../Graph";
import type { Config, CytoscapeType } from "../Graph.model";

export interface UseInitCytoscapeProps extends Required<
  Pick<GraphProps, keyof Omit<Config, "minZoom" | "maxZoom" | "pan">>
> {
  wrapper: HTMLElement | null;
  minZoom?: number;
  maxZoom?: number;
  pan?: { x: number; y: number };
  onZoomChanged?: (e: unknown) => void;
  onPanChanged?: (e: unknown) => void;
}

const useInitCytoscape = ({
  wrapper,
  onPanChanged,
  onZoomChanged,
  ...config
}: UseInitCytoscapeProps) => {
  const [cy, setCy] = useState<CytoscapeType | undefined>();

  const memoizedConfig = useDeepMemo(() => config, [config]);

  const { autolock, userZoomingEnabled, userPanningEnabled } = memoizedConfig;
  const layoutGraphConfig = useRef({
    autolock,
    userZoomingEnabled,
    userPanningEnabled,
  });

  // holds the event handlers so we do not need to keep re-attaching them
  const eventHandlerRefs = useRef({
    onPanChanged,
    onZoomChanged,
  });

  useEffect(() => {
    eventHandlerRefs.current = {
      onPanChanged,
      onZoomChanged,
    };
  }, [onPanChanged, onZoomChanged]);

  useEffect(() => {
    layoutGraphConfig.current = {
      autolock,
      userZoomingEnabled,
      userPanningEnabled,
    };
  }, [autolock, userZoomingEnabled, userPanningEnabled]);

  useEffect(() => {
    if (wrapper) {
      const cy = cytoscape({
        container: wrapper,
        style: [],
        ...memoizedConfig,
        // Cytoscape keeps a starting zoom outside its bounds.
        zoom: clamp(
          memoizedConfig.zoom,
          memoizedConfig.minZoom ?? -Infinity,
          memoizedConfig.maxZoom ?? Infinity,
        ),
      });

      cy.on("layoutstart", () => {
        cy.userPanningEnabled(false);
        cy.userZoomingEnabled(false);
      });

      cy.on("layoutstop", () => {
        cy.userPanningEnabled(layoutGraphConfig.current.userPanningEnabled);
        cy.userZoomingEnabled(layoutGraphConfig.current.userZoomingEnabled);
        if (layoutGraphConfig.current.autolock) {
          cy.nodes().lock();
        }
      });

      // Avoid to notify every single change during animation
      const debouncedZoom = debounce(() => {
        eventHandlerRefs.current.onZoomChanged?.(cy.zoom());
      }, 100);
      cy.on("zoom", debouncedZoom);

      const debouncedPan = debounce(() => {
        eventHandlerRefs.current.onPanChanged?.(cy.pan());
      }, 100);
      cy.on("pan", debouncedPan);

      // Cytoscape initialization is an external system; setCy synchronizes it.
      // eslint-disable-next-line react/set-state-in-effect
      setCy(cy);

      return () => {
        cy.elements().removeAllListeners();
        cy.removeAllListeners();
        cy.destroy();
        cy.unmount();
        setCy(undefined);
      };
    }
    // since this is to init cytoscape, this should only run when wrapper is set
  }, [memoizedConfig, wrapper]);

  return cy;
};

export default useInitCytoscape;
