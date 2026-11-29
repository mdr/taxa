import { useSyncExternalStore } from "react"

/** Light or dark: as the system has it, or chosen whatever it says. */
export enum Theme {
  SYSTEM = "system",
  LIGHT = "light",
  DARK = "dark"
}

const KEY = "taxa.theme"

const isTheme = (value: unknown): value is Theme => Object.values(Theme).includes(value as Theme)

/** The theme chosen in this browser: the system's unless they chose otherwise. */
const loadTheme = (): Theme => {
  try {
    const saved = localStorage.getItem(KEY)
    return isTheme(saved) ? saved : Theme.SYSTEM
  } catch {
    return Theme.SYSTEM
  }
}

/**
 * The bar above the page, in an installed app or a phone's browser, in the sidebar's colour: as the system has it
 * (index.html's colours for light and dark), or the chosen theme's, whatever the system says.
 */
const colourBar = (theme: Theme, root: HTMLElement): void => {
  const sidebar = getComputedStyle(root).getPropertyValue("--sidebar").trim()
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = theme === Theme.SYSTEM || sidebar === "" ? (meta.dataset["system"] ?? meta.content) : sidebar
  }
}

/** Shows the page in it: global.css takes `data-theme` over the system's choice. */
const applyTheme = (theme: Theme, root: HTMLElement = document.documentElement): void => {
  if (theme === Theme.SYSTEM) delete root.dataset["theme"]
  else root.dataset["theme"] = theme
  colourBar(theme, root)
}

const listeners = new Set<() => void>()
let current = Theme.SYSTEM

/** On starting: the theme as last chosen, shown at once. */
export const startTheme = (): void => {
  current = loadTheme()
  applyTheme(current)
}

/** Chooses a theme, shows it, and remembers it in this browser. */
export const chooseTheme = (theme: Theme): void => {
  current = theme
  applyTheme(theme)
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // Not remembered, then; it still applies to this page.
  }
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useTheme = (): Theme => useSyncExternalStore(subscribe, () => current)
