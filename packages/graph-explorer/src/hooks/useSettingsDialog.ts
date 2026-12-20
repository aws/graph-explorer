import { type To, useLocation, useNavigate } from "react-router";
import { z } from "zod";

/** The pages of the settings dialog, in sidebar order. */
export const settingsPageSchema = z.enum(["general", "styles", "about"]);

export type SettingsPageId = z.infer<typeof settingsPageSchema>;

/**
 * The search param that opens the settings dialog on whatever route the user
 * is on, such as `#/graph-explorer?settings=styles`.
 */
const SETTINGS_PARAM = "settings";

/**
 * Reads the settings page from the URL. An absent param means the dialog is
 * closed, and a value that names no page opens General.
 */
export function parseSettingsPage(value: string | null): SettingsPageId | null {
  if (value == null) {
    return null;
  }
  const result = settingsPageSchema.safeParse(value);
  return result.success ? result.data : "general";
}

/** The current location with the settings param set to `page`, or removed when null. */
function withSettingsPage(
  location: { pathname: string; search: string },
  page: SettingsPageId | null,
): To {
  const params = new URLSearchParams(location.search);
  if (page == null) {
    params.delete(SETTINGS_PARAM);
  } else {
    params.set(SETTINGS_PARAM, page);
  }
  const search = params.toString();
  return { pathname: location.pathname, search: search ? `?${search}` : "" };
}

/** Where to navigate to show `pathname` with the settings dialog open at `page`. */
export function settingsDialogTo(pathname: string, page: SettingsPageId): To {
  return withSettingsPage({ pathname, search: "" }, page);
}

/**
 * The settings dialog's state, read from and written to the URL. Every other
 * search param on the current route survives opening, switching, and closing.
 */
export function useSettingsDialog() {
  const location = useLocation();
  const navigate = useNavigate();

  return {
    /** The open page, or null when the dialog is closed. */
    page: parseSettingsPage(
      new URLSearchParams(location.search).get(SETTINGS_PARAM),
    ),
    /** Where to navigate to open the dialog at `page`. A normal navigation, so Back closes it. */
    openTo: (page: SettingsPageId): To => withSettingsPage(location, page),
    /** Switches the open dialog to `page` without adding a history entry. */
    selectPage: (page: SettingsPageId) =>
      void navigate(withSettingsPage(location, page), { replace: true }),
    /**
     * Closes the dialog, removing only the settings param. A normal
     * navigation, so Back after closing reopens the dialog instead of landing
     * on the same view.
     */
    close: () => void navigate(withSettingsPage(location, null)),
  };
}
