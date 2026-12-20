import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Toaster as SonnerToaster } from "sonner";

/**
 * The notification provider component that renders the Toaster.
 */
export function Toaster() {
  return (
    <SonnerToaster
      position="bottom-left"
      className="toaster group"
      duration={6000}
      closeButton
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--color-background)",
          "--normal-text": "var(--color-foreground)",
          "--normal-border": "var(--color-border)",
          "--border-radius": "var(--radius-lg)",
          // A modal dialog turns off pointer events on the body. Toasts stay
          // clickable above it.
          pointerEvents: "auto",
        } as React.CSSProperties
      }
    />
  );
}
