import type { KeyboardEvent } from "react";

import Color from "color";
import { CheckIcon, PencilIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

import {
  GRAPH_PALETTE_THEME,
  PALETTE_HUES,
  PALETTE_TOKENS,
  PALETTE_TONES,
  type PaletteToken,
  paletteColorName,
  paletteToken,
  paletteTokenParts,
  resolvePaletteColor,
} from "@/core/palette";
import { cn } from "@/utils";

import { Button } from "./Button";
import { ColorSwatch } from "./ColorPopover";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "./Tooltip";

/**
 * Picks a palette color from a grid with one column per hue and one row per
 * tone. The trigger shows the selected color's name, or `fallbackColor` while
 * no palette color is selected.
 */
export function PaletteColorPicker({
  id,
  value,
  fallbackColor,
  onValueChange,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
}: {
  id: string;
  /** The selected palette color, or `undefined` when none is. */
  value: PaletteToken | undefined;
  /** The color the trigger shows while no palette color is selected. */
  fallbackColor: string;
  onValueChange: (token: PaletteToken) => void;
  /** The label that names the trigger, which also names the grid. */
  "aria-labelledby": string;
  "aria-describedby"?: string;
}) {
  const [open, setOpen] = useState(false);
  const colorTextId = useId();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          variant="outline"
          aria-describedby={[colorTextId, ariaDescribedBy]
            .filter(Boolean)
            .join(" ")}
        >
          <ColorSwatch
            color={
              value
                ? resolvePaletteColor(value, GRAPH_PALETTE_THEME)
                : fallbackColor
            }
          />
          <span id={colorTextId}>
            {value ? paletteColorName(value) : fallbackColor}
          </span>
          <div className="flex-1" />
          <PencilIcon />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="start">
        <PaletteGrid
          value={value}
          aria-labelledby={ariaLabelledBy}
          onMove={onValueChange}
          onPick={token => {
            onValueChange(token);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The swatches as one radio group with a single tab stop: the selected swatch,
 * or the first when none is selected. Arrow keys move along a row or column and
 * select as they move, and a click selects and closes the popover.
 */
function PaletteGrid({
  value,
  onMove,
  onPick,
  "aria-labelledby": ariaLabelledBy,
}: {
  value: PaletteToken | undefined;
  onMove: (token: PaletteToken) => void;
  onPick: (token: PaletteToken) => void;
  "aria-labelledby": string;
}) {
  const swatches = useRef(new Map<PaletteToken, HTMLButtonElement>());
  const tabStop = value ?? PALETTE_TOKENS[0];

  function handleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    from: PaletteToken,
  ) {
    const next = neighborToken(from, event.key);
    if (next === undefined) {
      return;
    }
    event.preventDefault();
    onMove(next);
    swatches.current.get(next)?.focus();
  }

  return (
    <div
      role="radiogroup"
      aria-labelledby={ariaLabelledBy}
      // Each hue's tones fill a column, top to bottom.
      className="grid grid-flow-col grid-rows-3 gap-1.5"
    >
      {PALETTE_TOKENS.map(token => (
        <Swatch
          key={token}
          ref={element => {
            if (element) {
              swatches.current.set(token, element);
            }
          }}
          token={token}
          checked={token === value}
          tabIndex={token === tabStop ? 0 : -1}
          onClick={() => onPick(token)}
          onKeyDown={event => handleKeyDown(event, token)}
        />
      ))}
    </div>
  );
}

function Swatch({
  token,
  checked,
  ...props
}: {
  token: PaletteToken;
  checked: boolean;
  ref: (element: HTMLButtonElement | null) => void;
  tabIndex: number;
  onClick: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const color = resolvePaletteColor(token, GRAPH_PALETTE_THEME);
  const name = paletteColorName(token);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          {...props}
          type="button"
          // A radio group needs its swatches to fill with a color, which a native radio input can't.
          // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
          role="radio"
          aria-checked={checked}
          aria-label={name}
          style={{ backgroundColor: color }}
          className={cn(
            "focus-visible:focus-ring inset-ring-foreground/10 grid size-7 place-items-center rounded-md inset-ring-1",
            checked &&
              "ring-foreground ring-offset-background ring-2 ring-offset-2",
          )}
        >
          {checked && (
            <CheckIcon
              aria-hidden
              className={cn("size-4", checkColorClass(color))}
            />
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent>{name}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The swatch a key moves to: Left and Right along the hues, Up and Down along
 * the tones, wrapping at each end, and Home and End to the ends of the row.
 */
function neighborToken(
  from: PaletteToken,
  key: string,
): PaletteToken | undefined {
  const { hue, tone } = paletteTokenParts(from);
  const hueIndex = PALETTE_HUES.indexOf(hue);
  const toneIndex = PALETTE_TONES.indexOf(tone);
  const hueAt = (index: number) =>
    PALETTE_HUES[(index + PALETTE_HUES.length) % PALETTE_HUES.length];
  const toneAt = (index: number) =>
    PALETTE_TONES[(index + PALETTE_TONES.length) % PALETTE_TONES.length];

  switch (key) {
    case "ArrowRight":
      return paletteToken(hueAt(hueIndex + 1), tone);
    case "ArrowLeft":
      return paletteToken(hueAt(hueIndex - 1), tone);
    case "ArrowDown":
      return paletteToken(hue, toneAt(toneIndex + 1));
    case "ArrowUp":
      return paletteToken(hue, toneAt(toneIndex - 1));
    case "Home":
      return paletteToken(hueAt(0), tone);
    case "End":
      return paletteToken(hueAt(-1), tone);
    default:
      return undefined;
  }
}

const WHITE = new Color("#ffffff");
const BLACK = new Color("#000000");

/** The check mark's color: white or dark, whichever stands out more on the swatch. */
function checkColorClass(swatchColor: string): string {
  const swatch = new Color(swatchColor);
  return swatch.contrast(WHITE) >= swatch.contrast(BLACK)
    ? "text-white"
    : "text-foreground";
}
