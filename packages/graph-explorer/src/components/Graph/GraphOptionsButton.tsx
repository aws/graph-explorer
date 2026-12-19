import type { PropsWithChildren } from "react";

import { Settings2Icon } from "lucide-react";

import { Button, Popover, PopoverContent, PopoverTrigger } from "@/components";

/** Toolbar button that opens the graph's display options. */
export function GraphOptionsButton({ children }: PropsWithChildren) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button tooltip="Graph options" variant="ghost" size="icon">
          <Settings2Icon />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="start" className="w-80 space-y-4">
        <p className="text-base font-semibold">Graph options</p>
        {children ?? (
          <p className="text-muted-foreground text-sm text-pretty">
            No options for this view.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
