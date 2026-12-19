import { useEffect, useSyncExternalStore } from "react";

import { iconRegistry, type ResolvedIcon } from "./iconRegistry";
import { type IconSource, iconSourceId } from "./iconSource";

/** The resolved form of a single icon, or `undefined` until it lands. */
export function useResolvedIcon(source: IconSource): ResolvedIcon | undefined {
  const icons = useSyncExternalStore(
    iconRegistry.subscribe,
    iconRegistry.getSnapshot,
  );
  const id = iconSourceId(source);

  useEffect(() => {
    iconRegistry.request([source]);
  }, [source]);

  return id === null ? undefined : icons.get(id);
}
