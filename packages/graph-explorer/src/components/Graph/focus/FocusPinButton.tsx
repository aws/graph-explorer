import { type PrimitiveAtom, useAtom } from "jotai";
import { FocusIcon } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components";

/** One vertex or edge a view's focus holds on, named the way the view names its elements. */
export type FocusPin = { type: string; id: string | number };

/**
 * Holds the view's focus on `pin` while pressed, whatever the focus mode.
 * Pressing it again, showing a different element, or unmounting ends the hold.
 */
export function FocusPinButton<TPin extends FocusPin>({
  pinAtom,
  pin,
}: {
  pinAtom: PrimitiveAtom<TPin | null>;
  pin: TPin;
}) {
  const [pinned, setPinned] = useAtom(pinAtom);
  const { type, id } = pin;
  const pressed = pinned?.type === type && pinned.id === id;

  useEffect(
    () => () =>
      setPinned(current =>
        current?.type === type && current.id === id ? null : current,
      ),
    [setPinned, type, id],
  );

  return (
    <Button
      variant="outline"
      size="small"
      aria-pressed={pressed}
      className="aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary-subtle-hover shrink-0"
      onClick={() => setPinned(pressed ? null : pin)}
    >
      <FocusIcon />
      Focus
    </Button>
  );
}
