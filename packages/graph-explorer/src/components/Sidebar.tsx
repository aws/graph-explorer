/**
 * A trimmed copy of shadcn/ui's Sidebar, restyled with the app's semantic
 * tokens. It sizes to its container rather than the viewport, so it works
 * inside a dialog. Dropped from upstream: the mobile sheet, the cookie
 * persistence, the rail, the keyboard shortcut, and the floating and inset
 * variants.
 */
import { PanelLeftIcon } from "lucide-react";
import * as React from "react";

import { cn } from "@/utils";

import { Button } from "./Button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./Tooltip";

const SIDEBAR_WIDTH = "14rem";
const SIDEBAR_WIDTH_ICON = "3.5rem";

/**
 * Below Tailwind's `md` breakpoint the expanded sidebar overlays the content.
 * It starts collapsed there, and collapses again once a page is chosen or the
 * content behind it is tapped.
 */
const NARROW_QUERY = "(width < 48rem)";

function isNarrow() {
  return window.matchMedia(NARROW_QUERY).matches;
}

function subscribeToNarrow(onChange: () => void) {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

type SidebarState = "expanded" | "collapsed";

type SidebarContextValue = {
  state: SidebarState;
  /** Below the `md` breakpoint, where the expanded sidebar overlays the content. */
  narrow: boolean;
  /** Expanded over the content, as on a narrow screen. */
  overlaid: boolean;
  toggleSidebar: () => void;
  collapse: () => void;
};

const SidebarContext = React.createContext<SidebarContextValue | null>(null);

function useSidebar() {
  const context = React.use(SidebarContext);
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider.");
  }
  return context;
}

/**
 * Holds whether the sidebar is expanded. It starts collapsed on a narrow
 * screen, and collapses when the window narrows, so it never covers the
 * content without the user opening it.
 */
export function SidebarProvider({
  className,
  style,
  children,
  ...props
}: React.ComponentPropsWithRef<"div">) {
  const narrow = React.useSyncExternalStore(subscribeToNarrow, isNarrow);
  const [state, setState] = React.useState<SidebarState>(
    narrow ? "collapsed" : "expanded",
  );
  const [wasNarrow, setWasNarrow] = React.useState(narrow);
  if (narrow !== wasNarrow) {
    setWasNarrow(narrow);
    if (narrow) {
      setState("collapsed");
    }
  }

  const value: SidebarContextValue = {
    state,
    narrow,
    overlaid: state === "expanded" && narrow,
    toggleSidebar: () =>
      setState(current => (current === "expanded" ? "collapsed" : "expanded")),
    collapse: () => setState("collapsed"),
  };

  return (
    <SidebarContext value={value}>
      <div
        data-slot="sidebar-wrapper"
        style={
          {
            "--sidebar-width": SIDEBAR_WIDTH,
            "--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
            ...style,
          } as React.CSSProperties
        }
        className={cn(
          "group/sidebar-wrapper relative flex size-full min-h-0",
          className,
        )}
        {...props}
      >
        {children}
      </div>
    </SidebarContext>
  );
}

/** A bordered column that collapses to an icon rail. */
export function Sidebar({
  className,
  children,
  ...props
}: React.ComponentPropsWithRef<"div">) {
  const { state, collapse } = useSidebar();
  const collapsed = state === "collapsed";

  return (
    <>
      {collapsed ? null : (
        // Covers the content while the sidebar overlays it on a narrow
        // screen, so a tap outside the sidebar collapses it.
        <div
          aria-hidden
          data-slot="sidebar-scrim"
          className="absolute inset-0 z-10 bg-black/15 md:hidden"
          onClick={collapse}
        />
      )}
      <div
        data-slot="sidebar"
        data-state={state}
        data-collapsible={collapsed ? "icon" : ""}
        className={cn(
          // Below md it overlays the content, so expanding it leaves the
          // content its full width.
          "group text-foreground bg-background-alt flex h-full shrink-0 flex-col overflow-hidden border-e transition-[width] duration-200 ease-out max-md:absolute max-md:inset-y-0 max-md:start-0 max-md:z-20",
          collapsed
            ? "w-(--sidebar-width-icon)"
            : "w-(--sidebar-width) max-md:shadow-lg",
          className,
        )}
        {...props}
      >
        {children}
      </div>
    </>
  );
}

export function SidebarTrigger({
  className,
  onClick,
  ...props
}: React.ComponentPropsWithRef<typeof Button>) {
  const { toggleSidebar, state, narrow } = useSidebar();
  return (
    <Button
      data-slot="sidebar-trigger"
      variant="ghost"
      size="icon-small"
      tooltip={state === "expanded" ? "Collapse sidebar" : "Expand sidebar"}
      className={className}
      onClick={event => {
        onClick?.(event);
        // On a narrow screen the expanded sidebar covers this button and the
        // content goes inert, so move focus to the current page's button.
        if (state === "collapsed" && narrow) {
          event.currentTarget
            .closest("[data-slot=sidebar-wrapper]")
            ?.querySelector<HTMLElement>(
              "[data-slot=sidebar-menu-button][data-active=true]",
            )
            ?.focus();
        }
        toggleSidebar();
      }}
      {...props}
    >
      <PanelLeftIcon />
    </Button>
  );
}

/**
 * The main content beside the sidebar. While the sidebar overlays it, it is
 * inert and hidden, so keyboard focus can't land on a control the sidebar
 * covers. Hidden as well as inert because Radix's focus trap skips hidden
 * controls but not inert ones, and Tab must wrap within the sidebar.
 */
export function SidebarInset({
  className,
  style,
  ...props
}: React.ComponentPropsWithRef<"div">) {
  const { overlaid } = useSidebar();
  return (
    <div
      data-slot="sidebar-inset"
      inert={overlaid}
      style={overlaid ? { ...style, visibility: "hidden" } : style}
      className={cn(
        "bg-background relative flex min-h-0 min-w-0 flex-1 flex-col max-md:ms-(--sidebar-width-icon)",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarHeader({
  className,
  ...props
}: React.ComponentPropsWithRef<"div">) {
  return (
    <div
      data-slot="sidebar-header"
      className={cn("flex flex-col gap-2 p-2", className)}
      {...props}
    />
  );
}

export function SidebarContent({
  className,
  ...props
}: React.ComponentPropsWithRef<"div">) {
  return (
    <div
      data-slot="sidebar-content"
      className={cn(
        "flex min-h-0 flex-1 flex-col gap-2 overflow-auto group-data-[collapsible=icon]:overflow-hidden",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarGroup({
  className,
  ...props
}: React.ComponentPropsWithRef<"div">) {
  return (
    <div
      data-slot="sidebar-group"
      className={cn("relative flex w-full min-w-0 flex-col p-2", className)}
      {...props}
    />
  );
}

export function SidebarGroupContent({
  className,
  ...props
}: React.ComponentPropsWithRef<"div">) {
  return (
    <div
      data-slot="sidebar-group-content"
      className={cn("w-full", className)}
      {...props}
    />
  );
}

export function SidebarMenu({
  className,
  ...props
}: React.ComponentPropsWithRef<"ul">) {
  return (
    <ul
      data-slot="sidebar-menu"
      className={cn("flex w-full min-w-0 flex-col gap-1", className)}
      {...props}
    />
  );
}

export function SidebarMenuItem({
  className,
  ...props
}: React.ComponentPropsWithRef<"li">) {
  return (
    <li
      data-slot="sidebar-menu-item"
      className={cn("group/menu-item relative", className)}
      {...props}
    />
  );
}

/**
 * A navigation button in the sidebar. Its last `span` is the label, which turns
 * screen-reader-only while the sidebar is collapsed, so the button keeps its
 * accessible name.
 */
export function SidebarMenuButton({
  isActive = false,
  tooltip,
  className,
  onClick,
  ...props
}: React.ComponentPropsWithRef<"button"> & {
  isActive?: boolean;
  /** Shown only while the sidebar is collapsed to icons. */
  tooltip?: string;
}) {
  const { state, narrow, collapse } = useSidebar();
  const [tooltipOpen, setTooltipOpen] = React.useState(false);

  const button = (
    <button
      data-slot="sidebar-menu-button"
      data-active={isActive}
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "focus-visible:focus-ring flex h-10 w-full items-center gap-2 overflow-hidden rounded-lg px-3 text-start text-base tracking-wide whitespace-nowrap transition-[width,height,padding,background-color] outline-none",
        "text-foreground hover:bg-neutral-subtle",
        "data-[active=true]:bg-primary data-[active=true]:hover:bg-primary-hover data-[active=true]:focus-visible:outline-background data-[active=true]:text-white",
        "disabled:pointer-events-none disabled:opacity-50",
        "group-data-[collapsible=icon]:size-10! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0!",
        "[&>span:last-child]:truncate group-data-[collapsible=icon]:[&>span:last-child]:sr-only [&>svg]:size-4.5 [&>svg]:shrink-0",
        className,
      )}
      onClick={event => {
        onClick?.(event);
        if (narrow) {
          collapse();
        }
      }}
      {...props}
    />
  );

  if (!tooltip) {
    return button;
  }

  return (
    // While expanded the label already names the button, so keep the tooltip closed and ignore requests to open it, which would otherwise show it once the sidebar collapses. It stays controlled throughout, since Radix warns when a tooltip switches between controlled and uncontrolled.
    <Tooltip
      open={state === "collapsed" && tooltipOpen}
      onOpenChange={open => setTooltipOpen(state === "collapsed" && open)}
    >
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right">{tooltip}</TooltipContent>
    </Tooltip>
  );
}
