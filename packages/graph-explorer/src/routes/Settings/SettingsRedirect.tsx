import { Navigate, useParams } from "react-router";

import { parseSettingsPage } from "./settingsDialogUrl";

/**
 * Settings used to be its own route. Sends `/settings` and `/settings/<page>`
 * to the graph view with the settings dialog open at that page, so old
 * bookmarks still land on the right page.
 */
export default function SettingsRedirect() {
  const { page } = useParams();
  const settingsPage = parseSettingsPage(page ?? null) ?? "general";
  return <Navigate to={`/graph-explorer?settings=${settingsPage}`} replace />;
}
