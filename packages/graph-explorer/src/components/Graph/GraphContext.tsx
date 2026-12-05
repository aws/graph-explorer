import {
  createContext,
  type PropsWithChildren,
  type RefObject,
  useContext,
  useRef,
  useState,
} from "react";

import type { GraphRef } from "@/components/Graph/Graph";

import type { LayoutPhase } from "./layout/LayoutRunner";

interface GraphContextValue {
  graphRef: RefObject<GraphRef | null>;
  setLayoutPhase: (phase: LayoutPhase) => void;
}

const GraphContext = createContext<GraphContextValue | null>(null);

// Apart from GraphContext, so a phase change re-renders only what reads it.
const GraphLayoutPhaseContext = createContext<LayoutPhase | null>(null);

export function GraphProvider({ children }: PropsWithChildren) {
  const graphRef = useRef<GraphRef | null>(null);
  const [layoutPhase, setLayoutPhase] = useState<LayoutPhase>("idle");

  return (
    <GraphContext.Provider value={{ graphRef, setLayoutPhase }}>
      <GraphLayoutPhaseContext.Provider value={layoutPhase}>
        {children}
      </GraphLayoutPhaseContext.Provider>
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

/** Where this provider's graph's layout is. */
export function useGraphLayoutPhase(): LayoutPhase {
  const layoutPhase = useContext(GraphLayoutPhaseContext);
  if (layoutPhase === null) {
    throw new Error("useGraphLayoutPhase must be used within a GraphProvider");
  }
  return layoutPhase;
}

/** The setter a graph reports its layout phase to its provider with. */
export function useSetGraphLayoutPhase(): (phase: LayoutPhase) => void {
  return useGraphContext("useSetGraphLayoutPhase").setLayoutPhase;
}
