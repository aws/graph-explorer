import { MenuIcon, SettingsIcon } from "lucide-react";
import { type ComponentPropsWithRef, useState } from "react";
import { Link, useNavigate } from "react-router";

import { useSettingsDialog } from "@/hooks/useSettingsDialog";
import { cn } from "@/utils";

import { Button, NavButton } from "./Button";
import Divider from "./Divider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./DropdownMenu";
import { NavBarActions, NavBarVersion } from "./NavBar";

const mainRoutes = {
  "graph-explorer": { name: "Graph", path: "/graph-explorer" },
  "data-explorer": { name: "Data Table", path: "/data-explorer" },
  "schema-explorer": { name: "Schema", path: "/schema-explorer" },
  connections: { name: "Connections", path: "/connections" },
} as const;

const SETTINGS_LABEL = "Settings";

type RouteKey = keyof typeof mainRoutes;

export function RouteButtonGroup({ active }: { active: RouteKey }) {
  const settings = useSettingsDialog();

  return (
    <>
      <NavBarActions className="hidden lg:flex">
        <div className="flex h-full">
          {Object.entries(mainRoutes).map(([key, route]) => (
            <RouteButton key={key} to={route.path} active={active === key}>
              {route.name}
            </RouteButton>
          ))}
        </div>

        <Divider axis="vertical" className="h-6" />

        <div className="flex h-full items-center gap-2">
          <RouteButton
            tooltip={SETTINGS_LABEL}
            size="icon"
            to={settings.openTo("general")}
            active={settings.page != null}
            data-settings-opener
          >
            <SettingsIcon />
            <span className="sr-only">{SETTINGS_LABEL}</span>
          </RouteButton>
          <NavBarVersion />
        </div>
      </NavBarActions>
      <NavBarActions className="lg:hidden">
        <NavBarVersion />
        <NavMenu />
      </NavBarActions>
    </>
  );
}

function NavMenu() {
  const { openTo } = useSettingsDialog();
  const navigate = useNavigate();
  const [settingsChosen, setSettingsChosen] = useState(false);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          tooltip="Navigation"
          data-settings-opener
        >
          <MenuIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-40"
        // Open Settings from here, not from the item: Radix focuses the
        // trigger right after this handler, before React renders the
        // navigation, so the dialog records the trigger as where to return
        // focus. Opening from the item records an item that then unmounts.
        onCloseAutoFocus={() => {
          if (settingsChosen) {
            setSettingsChosen(false);
            void navigate(openTo("general"));
          }
        }}
      >
        <DropdownMenuGroup>
          {Object.entries(mainRoutes).map(([key, route]) => (
            <DropdownMenuItem key={key} asChild>
              <Link to={route.path}>{route.name}</Link>
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => setSettingsChosen(true)}>
            {SETTINGS_LABEL}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RouteButton({
  active,
  children,
  className,
  ...props
}: ComponentPropsWithRef<typeof NavButton> & { active: boolean }) {
  return (
    <NavButton
      variant="ghost"
      size="default"
      data-active={active || undefined}
      className={cn(
        "hover:text-primary-foreground text-muted-foreground data-active:border-b-primary-foreground data-active:text-primary-foreground h-full cursor-pointer rounded-none border-y-2 border-y-transparent px-5 font-normal hover:bg-transparent data-active:bg-transparent data-active:font-semibold",
        className,
      )}
      {...props}
    >
      {/* The spans are in place to fix the layout shift that occurs when switching the font weight */}
      <span className="grid place-items-center">
        <span className="col-start-1 row-start-1">{children}</span>
        <span
          className="invisible col-start-1 row-start-1 font-semibold"
          aria-hidden="true"
        >
          {children}
        </span>
      </span>
    </NavButton>
  );
}
