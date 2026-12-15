import {
  createContext,
  type PropsWithChildren,
  type RefObject,
  useContext,
  useRef,
  useState,
} from "react";

import type { GraphRef } from "@/components/Graph/Graph";

import type { LayoutStatus } from "./layout/LayoutRunner";

interface GraphContextValue {
  graphRef: RefObject<GraphRef | null>;
  setLayoutStatus: (status: LayoutStatus) => void;
}

const GraphContext = createContext<GraphContextValue | null>(null);

// Apart from GraphContext, so a status change re-renders only what reads it.
const GraphLayoutStatusContext = createContext<LayoutStatus | null>(null);

export function GraphProvider({ children }: PropsWithChildren) {
  const graphRef = useRef<GraphRef | null>(null);
  const [layoutStatus, setLayoutStatus] = useState<LayoutStatus>({
    phase: "idle",
  });

  return (
    <GraphContext.Provider value={{ graphRef, setLayoutStatus }}>
      <GraphLayoutStatusContext.Provider value={layoutStatus}>
        {children}
      </GraphLayoutStatusContext.Provider>
    </GraphContext.Provider>
  );
}

function useGraphContext(hookName: string): GraphContextValue {
  const context = useContext(GraphContext);
  if (!context) {
    throw new Error(`${hookName} must be used within a GraphProvider`);
  }
  return context;
}

export function useGraphRef() {
  return useGraphContext("useGraphRef").graphRef;
}

/** Where this provider's graph's layout is, and which run is there. */
export function useGraphLayoutStatus(): LayoutStatus {
  const layoutStatus = useContext(GraphLayoutStatusContext);
  if (layoutStatus === null) {
    throw new Error("useGraphLayoutStatus must be used within a GraphProvider");
  }
  return layoutStatus;
}

/** The setter a graph reports its layout status to its provider with. */
export function useSetGraphLayoutStatus(): (status: LayoutStatus) => void {
  return useGraphContext("useSetGraphLayoutStatus").setLayoutStatus;
}
