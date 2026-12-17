import type { ComponentPropsWithRef, CSSProperties } from "react";

import { PencilIcon } from "lucide-react";
import { useId } from "react";
import { HexColorInput, HexColorPicker } from "react-colorful";

import {
  Button,
  inputStyles,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components";
import { cn } from "@/utils";

export function ColorPopover({
  id,
  color,
  onColorChange,
  "aria-describedby": ariaDescribedBy,
}: {
  id: string;
  color: string;
  onColorChange: (color: string) => void;
  "aria-describedby"?: string;
}) {
  const colorTextId = useId();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          id={id}
          variant="outline"
          aria-describedby={[colorTextId, ariaDescribedBy]
            .filter(Boolean)
            .join(" ")}
        >
          <ColorSwatch color={color} />
          <span id={colorTextId}>{color}</span>
          <div className="flex-1" />
          <PencilIcon />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="end" className="flex flex-col gap-4">
        <HexColorInput
          alpha
          color={color}
          onChange={onColorChange}
          className={cn(inputStyles())}
          autoFocus
        />
        <HexColorPicker
          onChange={onColorChange}
          color={color}
          className="block size-[200px] w-auto"
        />
      </PopoverContent>
    </Popover>
  );
}

/** A round chip filled with a color, as a color field's trigger shows it. */
export function ColorSwatch({
  color,
  className,
  ...props
}: ComponentPropsWithRef<"div"> & {
  color: Required<CSSProperties>["backgroundColor"];
}) {
  return (
    <div
      className={cn("size-5 shrink-0 rounded-full", className)}
      style={{
        backgroundColor: color,
      }}
      {...props}
    />
  );
}
