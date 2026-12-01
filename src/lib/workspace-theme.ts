export type WorkspaceTheme = "dark" | "light";

const key = "mousefy.workspace-theme";
type BrowserStorage = { localStorage?: Pick<Storage, "getItem" | "setItem"> };

export function readWorkspaceTheme(browser: BrowserStorage): WorkspaceTheme {
  try {
    return browser.localStorage?.getItem(key) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function nextWorkspaceTheme(theme: WorkspaceTheme): WorkspaceTheme {
  return theme === "dark" ? "light" : "dark";
}

export function saveWorkspaceTheme(browser: BrowserStorage, theme: WorkspaceTheme) {
  try {
    browser.localStorage?.setItem(key, theme);
  } catch {
    // The theme still applies to the current session.
  }
}
