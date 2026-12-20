import { Navigate, useParams } from "react-router";

import { parseSettingsPage, settingsDialogTo } from "@/hooks/useSettingsDialog";

/**
 * Settings used to be its own route, matched without regard to case. Sends `/settings` and `/settings/<page>`
 * to the graph view with the settings dialog open at that page, so old
 * bookmarks still land on the right page.
 */
export default function SettingsRedirect() {
  const { page } = useParams();
  const settingsPage =
    parseSettingsPage(page?.toLowerCase() ?? null) ?? "general";
  return (
    <Navigate to={settingsDialogTo("/graph-explorer", settingsPage)} replace />
  );
}
