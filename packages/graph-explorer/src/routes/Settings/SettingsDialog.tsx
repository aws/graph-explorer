import {
  CogIcon,
  InfoIcon,
  type LucideIcon,
  SettingsIcon,
  SwatchBookIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, Suspense, useState } from "react";

import {
  Button,
  Dialog,
  DialogClose,
  DialogOverlay,
  DialogPortal,
  DialogSurface,
  DialogTitle,
  PersistenceStatusIndicator,
} from "@/components";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/Sidebar";
import AppLoadingPage from "@/core/AppLoadingPage";
import {
  type SettingsPageId,
  settingsPageSchema,
  useSettingsDialog,
} from "@/hooks/useSettingsDialog";

import SettingsAbout from "./SettingsAbout";
import SettingsGeneral from "./SettingsGeneral";
import SettingsStyles from "./SettingsStyles";

type SettingsPageEntry = {
  title: string;
  icon: LucideIcon;
  element: ReactNode;
};

const settingsPages: Record<SettingsPageId, SettingsPageEntry> = {
  general: { title: "General", icon: CogIcon, element: <SettingsGeneral /> },
  styles: {
    title: "Styles",
    icon: SwatchBookIcon,
    element: <SettingsStyles />,
  },
  about: { title: "About", icon: InfoIcon, element: <SettingsAbout /> },
};

/**
 * The settings dialog, open on any route while the URL has `?settings=<page>`.
 * Mounted once in the default layout.
 */
export default function SettingsDialog() {
  const { page, selectPage, close } = useSettingsDialog();

  return (
    <Dialog
      open={page != null}
      onOpenChange={open => {
        if (!open) {
          close();
        }
      }}
    >
      {page != null ? (
        <SettingsDialogContent page={page} onSelectPage={selectPage} />
      ) : null}
    </Dialog>
  );
}

function SettingsDialogContent({
  page,
  onSelectPage,
}: {
  page: SettingsPageId;
  onSelectPage: (page: SettingsPageId) => void;
}) {
  const activePage = settingsPages[page];
  // The URL opens the dialog, so Radix has no trigger to refocus on close.
  // Remember what had focus when it opened, such as the gear button.
  const [returnFocus] = useState(() => document.activeElement);

  return (
    <DialogPortal>
      <DialogOverlay />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2 md:p-10">
        <DialogSurface
          aria-describedby={undefined}
          className="h-[760px] max-h-full w-[1120px] max-w-full flex-row"
          // A toast raised from a settings page sits outside the dialog.
          // Clicking it dismisses the toast, not the dialog.
          onInteractOutside={event => {
            if (
              event.target instanceof Element &&
              event.target.closest("[data-sonner-toaster]")
            ) {
              event.preventDefault();
            }
          }}
          onCloseAutoFocus={event => {
            // The opener may be gone or hidden by now, such as the gear after
            // the window narrowed, so fall back to whichever opener shows.
            const target = [
              returnFocus,
              ...document.querySelectorAll("[data-settings-opener]"),
            ].find(canTakeFocus);
            if (target) {
              event.preventDefault();
              target.focus();
            }
          }}
        >
          <SidebarProvider>
            <Sidebar>
              <SidebarHeader className="h-14 justify-center border-b">
                <div className="flex items-center gap-2 overflow-hidden ps-1.5">
                  <div
                    aria-hidden
                    className="bg-primary-subtle text-primary-foreground grid size-7 shrink-0 place-items-center rounded-md [&_svg]:size-4"
                  >
                    <SettingsIcon />
                  </div>
                  <span className="text-foreground truncate font-semibold whitespace-nowrap group-data-[collapsible=icon]:hidden">
                    Settings
                  </span>
                </div>
              </SidebarHeader>
              <SidebarContent>
                <SidebarGroup>
                  <SidebarGroupContent>
                    <nav aria-label="Settings pages">
                      <SidebarMenu>
                        {settingsPageSchema.options.map(id => {
                          const entry = settingsPages[id];
                          return (
                            <SidebarMenuItem key={id}>
                              <SidebarMenuButton
                                isActive={id === page}
                                tooltip={entry.title}
                                onClick={() => onSelectPage(id)}
                              >
                                <entry.icon />
                                <span>{entry.title}</span>
                              </SidebarMenuButton>
                            </SidebarMenuItem>
                          );
                        })}
                      </SidebarMenu>
                    </nav>
                  </SidebarGroupContent>
                </SidebarGroup>
              </SidebarContent>
            </Sidebar>
            <SidebarInset>
              <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3">
                <SidebarTrigger />
                <DialogTitle className="text-foreground text-base">
                  <span className="sr-only">Settings: </span>
                  {activePage.title}
                </DialogTitle>
                <div className="ms-auto flex items-center gap-2">
                  <PersistenceStatusIndicator />
                  <DialogClose asChild>
                    <Button variant="ghost" size="icon-small" tooltip="Close">
                      <XIcon />
                    </Button>
                  </DialogClose>
                </div>
              </header>
              <div className="min-h-0 flex-1 overflow-y-auto px-10 py-6 max-md:px-4">
                <Suspense fallback={<AppLoadingPage />}>
                  {activePage.element}
                </Suspense>
              </div>
            </SidebarInset>
          </SidebarProvider>
        </DialogSurface>
      </div>
    </DialogPortal>
  );
}

function canTakeFocus(element: Element | null): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    element.isConnected &&
    element.checkVisibility()
  );
}
