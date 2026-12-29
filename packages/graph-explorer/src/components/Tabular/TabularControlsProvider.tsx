import {
  createContext,
  type CSSProperties,
  type PropsWithChildren,
  type RefObject,
  useContext,
  useRef,
  useState,
} from "react";

import type { AnyTabularInstance } from "./helpers/tableInstanceToTabularInstance";

type TabularContextValue = {
  tableRef: RefObject<HTMLDivElement | null>;
  instance: AnyTabularInstance;
  headerControlsRef: RefObject<HTMLDivElement | null>;
  headerControlsPosition?: string;
  setHeaderControlsPosition(position: CSSProperties["position"]): void;
  disablePagination?: boolean;
};

const TabularContext = createContext<TabularContextValue>(undefined!);

const TabularControlsProvider = ({
  tabularInstance,
  children,
}: PropsWithChildren<{ tabularInstance: AnyTabularInstance }>) => {
  const tableRef = useRef<HTMLDivElement | null>(null);
  const headerControlsRef = useRef<HTMLDivElement | null>(null);
  const [headerControlsPosition, setHeaderControlsPosition] =
    useState<CSSProperties["position"]>();

  return (
    <TabularContext.Provider
      value={{
        instance: tabularInstance,
        tableRef,
        headerControlsRef,
        headerControlsPosition,
        setHeaderControlsPosition,
      }}
    >
      {children}
    </TabularContext.Provider>
  );
};

export default TabularControlsProvider;

export const useTabularControl = () => useContext(TabularContext);
