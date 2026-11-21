import {
  CircleSlash2,
  CircleStopIcon,
  FullscreenIcon,
  GitCompareArrowsIcon,
  ImageDownIcon,
  MapIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components";
import { useClearGraph } from "@/hooks";
import { cn } from "@/utils";

import type { LayoutPhase } from "./layout/LayoutRunner";

import { useGraphLayoutPhase } from "./GraphContext";
import { useGraphGlobalActions } from "./useGraphGlobalActions";

const iconLayer = cn(
  "transition-[opacity,filter,scale] duration-300",
  "ease-[cubic-bezier(0.2,0,0,1)]",
);
const hiddenWhileRunning = cn(
  "group-data-[running=true]:opacity-0",
  "group-data-[running=true]:motion-safe:scale-[0.25]",
  "group-data-[running=true]:motion-safe:blur-[4px]",
);
const hiddenWhileIdle = cn(
  "group-data-[running=false]:opacity-0",
  "group-data-[running=false]:motion-safe:scale-[0.25]",
  "group-data-[running=false]:motion-safe:blur-[4px]",
);

// Most automatic runs compute within this, so the button flips only for runs
// long enough to want stopping. The apply animation doesn't count toward it.
const STOP_LAYOUT_DELAY_MS = 400;

// A click aimed at Stop Layout can land just after the run ends and the button
// turns back, so for this long a click does nothing.
const STOP_LAYOUT_GRACE_MS = 300;

/**
 * Whether a run has computed for `delayMs`, held until the run ends so the
 * button doesn't flip back during the apply animation.
 */
function useStopLayoutShown(phase: LayoutPhase, delayMs: number) {
  const [shown, setShown] = useState(false);
  const computing = phase === "computing";
  const running = phase !== "idle";
  useEffect(() => {
    if (!computing) {
      return;
    }
    const timer = setTimeout(() => setShown(true), delayMs);
    return () => clearTimeout(timer);
  }, [computing, delayMs]);
  useEffect(() => {
    if (!running) {
      return;
    }
    return () => setShown(false);
  }, [running]);
  return running && shown;
}

/**
 * Whether a click now lands within `graceMs` of Stop Layout turning back, with
 * no run started since.
 */
function useStopLayoutGrace(
  showStop: boolean,
  phase: LayoutPhase,
  graceMs: number,
): () => boolean {
  const graceEndsAt = useRef(0);
  const running = phase !== "idle";
  // Layout effects, so the grace holds from the commit that turns the button
  // back, before the browser can deliver a click.
  useLayoutEffect(() => {
    if (!showStop) {
      return;
    }
    return () => {
      graceEndsAt.current = performance.now() + graceMs;
    };
  }, [showStop, graceMs]);
  useLayoutEffect(() => {
    if (running) {
      graceEndsAt.current = 0;
    }
  }, [running]);
  return () => performance.now() < graceEndsAt.current;
}

/**
 * Re-runs the layout, and becomes Stop Layout once a run has computed for
 * `STOP_LAYOUT_DELAY_MS`. Ignores clicks for `STOP_LAYOUT_GRACE_MS` after it
 * turns back.
 */
export function RerunLayoutButton() {
  const { onRunLayout, onCancelLayout } = useGraphGlobalActions();
  const layoutPhase = useGraphLayoutPhase();
  const showStop = useStopLayoutShown(layoutPhase, STOP_LAYOUT_DELAY_MS);
  const inStopGrace = useStopLayoutGrace(
    showStop,
    layoutPhase,
    STOP_LAYOUT_GRACE_MS,
  );

  function handleClick() {
    if (showStop) {
      onCancelLayout();
    } else if (!inStopGrace()) {
      void onRunLayout();
    }
  }

  // One button for both states, so focus stays on it when it toggles. Both
  // icons stay mounted so the swap cross-fades.
  return (
    <Button
      tooltip={showStop ? "Stop Layout" : "Re-run Layout"}
      variant="ghost"
      size="icon"
      onClick={handleClick}
    >
      <span className="group stack place-items-center" data-running={showStop}>
        <span className={cn(iconLayer, hiddenWhileIdle)}>
          <CircleStopIcon />
        </span>
        <span className={cn(iconLayer, hiddenWhileRunning)}>
          <GitCompareArrowsIcon />
        </span>
      </span>
    </Button>
  );
}

export function ZoomToFitButton() {
  const { onFitAllToCanvas } = useGraphGlobalActions();

  return (
    <Button
      tooltip="Zoom to Fit"
      variant="ghost"
      size="icon"
      onClick={onFitAllToCanvas}
    >
      <FullscreenIcon />
    </Button>
  );
}

/** Shows or hides the minimap. The pressed state says whether it shows. */
export function MinimapToggleButton({
  pressed,
  onPressedChange,
}: {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
}) {
  return (
    <Button
      tooltip="Minimap"
      variant="ghost"
      size="icon"
      aria-pressed={pressed}
      className="aria-pressed:bg-primary-subtle aria-pressed:hover:bg-primary-subtle-hover"
      onClick={() => onPressedChange(!pressed)}
    >
      <MapIcon />
    </Button>
  );
}

export function ZoomInButton() {
  const { onZoomIn } = useGraphGlobalActions();

  return (
    <Button tooltip="Zoom in" variant="ghost" size="icon" onClick={onZoomIn}>
      <ZoomInIcon />
    </Button>
  );
}

export function ZoomOutButton() {
  const { onZoomOut } = useGraphGlobalActions();

  return (
    <Button tooltip="Zoom out" variant="ghost" size="icon" onClick={onZoomOut}>
      <ZoomOutIcon />
    </Button>
  );
}

export function DownloadScreenshotButton() {
  const { onSaveScreenshot } = useGraphGlobalActions();

  return (
    <Button
      tooltip="Download Screenshot"
      variant="ghost"
      size="icon"
      onClick={onSaveScreenshot}
    >
      <ImageDownIcon />
    </Button>
  );
}

export function ClearCanvasButton() {
  const onClearGraph = useClearGraph();

  return (
    <Button
      tooltip="Clear canvas"
      variant="danger-ghost"
      size="icon"
      onClick={onClearGraph}
    >
      <CircleSlash2 />
    </Button>
  );
}
