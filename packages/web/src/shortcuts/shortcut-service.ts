import type { Ms } from "@taxa/shared/units"
import { useEffect, useLayoutEffect, useRef } from "react"
import { keyName } from "./key-press.ts"
import type { ShortcutSettingsStore } from "./shortcut-settings.ts"
import { AbstractService } from "../services/abstract-service.ts"
import type { Scheduler } from "../services/scheduler.ts"
import { createServiceContext, useService, useServiceState } from "../services/service-hooks.ts"
import type { Analytics } from "../telemetry/analytics.ts"
import { ANALYTICS_CODES } from "../telemetry/codes.ts"

/** How long the app waits to see whether `G H` goes on to `G H O`, before taking `G H`. */
export const SEQUENCE_MS: Ms = 1200

export enum ShortcutGroup {
  GENERAL = "GENERAL",
  GO = "GO",
  TASKS = "TASKS"
}

/** Who set a shortcut: a page's own beat the app's, so `C` on a task's page can file into its domain. */
export enum ShortcutScope {
  APP = "APP",
  PAGE = "PAGE"
}

/** Somewhere a shortcut puts the cursor, once the page with it is showing. */
export enum FocusTarget {
  CAPTURE = "CAPTURE",
  TITLE = "TITLE",
  NOTES = "NOTES"
}

export interface Shortcut {
  /** Pressed in turn, named as `keyName` names them. */
  keys: readonly string[]
  description: string
  group: ShortcutGroup
  run: () => void
  /** Whether there's anything for it to do now; if not, the key is left to the browser. */
  available?: () => boolean
}

/** A key that does one thing, such as opening a picker. */
export interface KeyShortcut {
  key: string
  description: string
}

interface Layer {
  scope: ShortcutScope
  shortcuts: () => readonly Shortcut[]
}

export interface ShortcutState {
  layers: readonly Layer[]
  /** Keys pressed so far of a sequence. */
  pending: readonly string[]
  helpOpen: boolean
  settingsOpen: boolean
  menuOpen: boolean
  /** Shortcuts without ⌘ or Ctrl, which can clash with a screen reader's keys: each person can turn them off. */
  singleKeys: boolean
  focusRequest: FocusTarget | undefined
}

export interface ShortcutActions {
  /** Adds shortcuts, read afresh at each press; returns how to take them away. */
  register: (scope: ShortcutScope, shortcuts: () => readonly Shortcut[]) => () => void
  /** Whether the key did something, so the browser shouldn't. */
  press: (key: string) => boolean
  /** The shortcuts that work now, one for each sequence. */
  active: () => readonly Shortcut[]
  openHelp: () => void
  closeHelp: () => void
  openSettings: () => void
  closeSettings: () => void
  openMenu: () => void
  closeMenu: () => void
  setSingleKeys: (on: boolean) => void
  /** Forgets the keys pressed so far of a sequence. */
  cancelSequence: () => void
  requestFocus: (target: FocusTarget) => void
  focusTaken: () => void
  dispose: () => void
}

const SCOPE_RANK: Record<ShortcutScope, number> = { [ShortcutScope.PAGE]: 0, [ShortcutScope.APP]: 1 }

/** Starts with a key that types a character, without ⌘ or Ctrl: what WCAG 2.1.4 lets people turn off. */
const isSingleKey = (shortcut: Shortcut): boolean => (shortcut.keys[0] ?? "").length === 1

const startsWith = (keys: readonly string[], start: readonly string[]): boolean =>
  start.every((key, index) => keys[index] === key)

/** A key that can come next in a sequence, and what the shortest through it does. */
export interface NextKey {
  key: string
  description: string
}

/** The keys that can follow those pressed so far, each once. */
export const nextKeys = (active: readonly Shortcut[], pending: readonly string[]): NextKey[] => {
  const next = new Map<string, NextKey>()
  const going = active
    .filter((shortcut) => shortcut.keys.length > pending.length && startsWith(shortcut.keys, pending))
    .sort((a, b) => a.keys.length - b.keys.length)
  for (const { keys, description } of going) {
    const key = keys[pending.length]
    if (key !== undefined && !next.has(key)) next.set(key, { key, description })
  }
  return [...next.values()]
}

/** The keyboard shortcuts, wherever they're set, and the list of them. */
export class ShortcutService extends AbstractService<ShortcutState> implements ShortcutActions {
  readonly #scheduler: Scheduler
  readonly #settings: ShortcutSettingsStore
  readonly #analytics: Analytics
  #cancelWait: (() => void) | undefined

  constructor(scheduler: Scheduler, settings: ShortcutSettingsStore, analytics: Analytics) {
    super({
      layers: [],
      pending: [],
      helpOpen: false,
      settingsOpen: false,
      menuOpen: false,
      singleKeys: settings.loadSingleKeys(),
      focusRequest: undefined
    })
    this.#scheduler = scheduler
    this.#settings = settings
    this.#analytics = analytics
  }

  #run(shortcut: Shortcut): void {
    this.#analytics.track(ANALYTICS_CODES.shortcut.used, "used a shortcut", {
      keys: shortcut.keys.join(" "),
      description: shortcut.description
    })
    shortcut.run()
  }

  readonly register = (scope: ShortcutScope, shortcuts: () => readonly Shortcut[]): (() => void) => {
    const layer: Layer = { scope, shortcuts }
    this.updateState((state) => ({ ...state, layers: [...state.layers, layer] }))
    return () => this.updateState((state) => ({ ...state, layers: state.layers.filter((each) => each !== layer) }))
  }

  readonly active = (): readonly Shortcut[] => {
    const layers = this.state.layers.map(({ scope, shortcuts }) => ({
      scope,
      shortcuts: shortcuts().filter((shortcut) => this.state.singleKeys || !isSingleKey(shortcut))
    }))
    // For the same keys, a page's beat the app's, and the latest set beat earlier ones.
    const winners = new Map<string, Shortcut>()
    for (const layer of [...layers].reverse().sort((a, b) => SCOPE_RANK[a.scope] - SCOPE_RANK[b.scope])) {
      for (const shortcut of layer.shortcuts) {
        const sequence = shortcut.keys.join(" ")
        if (!winners.has(sequence)) winners.set(sequence, shortcut)
      }
    }
    // Listed the app's first, each in the order they were set, one that beats another in that one's place.
    const listed = new Set<Shortcut>()
    return [...layers]
      .sort((a, b) => SCOPE_RANK[b.scope] - SCOPE_RANK[a.scope])
      .flatMap((layer) => layer.shortcuts)
      .flatMap((shortcut) => {
        const winner = winners.get(shortcut.keys.join(" "))
        if (!winner || listed.has(winner)) return []
        listed.add(winner)
        return [winner]
      })
  }

  readonly press = (key: string): boolean => {
    if (this.state.helpOpen || this.state.menuOpen || this.state.settingsOpen) return false
    if (key === "Escape" && this.state.pending.length > 0) {
      this.cancelSequence()
      return true
    }
    this.#stopWaiting()
    const pending = this.state.pending
    const sequence = [...pending, key]
    const active = this.active()
    const exact = active.find(
      (shortcut) => shortcut.keys.length === sequence.length && startsWith(shortcut.keys, sequence)
    )
    if (active.some((shortcut) => shortcut.keys.length > sequence.length && startsWith(shortcut.keys, sequence))) {
      this.setState({ pending: sequence })
      // `G H` could be the start of `G H O`: wait, then take the shorter. With nothing shorter, wait for the next key.
      if (exact)
        this.#cancelWait = this.#scheduler.after(SEQUENCE_MS, () => {
          this.#cancelWait = undefined
          this.setState({ pending: [] })
          this.#run(exact)
        })
      return true
    }
    if (pending.length > 0) this.setState({ pending: [] })
    if (exact && exact.available?.() !== false) {
      this.#run(exact)
      return true
    }
    // A key that doesn't go on from the keys before it starts afresh.
    return pending.length > 0 ? this.press(key) : false
  }

  readonly openHelp = (): void => {
    this.#stopWaiting()
    this.setState({ helpOpen: true, pending: [] })
    this.#analytics.track(ANALYTICS_CODES.shortcutsHelp.opened, "opened the list of shortcuts")
  }

  readonly closeHelp = (): void => this.setState({ helpOpen: false })

  readonly openSettings = (): void => {
    this.#stopWaiting()
    this.setState({ settingsOpen: true, pending: [] })
    this.#analytics.track(ANALYTICS_CODES.settings.opened, "opened settings")
  }

  readonly closeSettings = (): void => this.setState({ settingsOpen: false })

  readonly openMenu = (): void => {
    this.#stopWaiting()
    this.setState({ menuOpen: true, pending: [] })
    this.#analytics.track(ANALYTICS_CODES.commandMenu.opened, "opened the command menu")
  }

  readonly closeMenu = (): void => this.setState({ menuOpen: false })

  readonly cancelSequence = (): void => {
    if (this.state.pending.length === 0) return
    this.#stopWaiting()
    this.setState({ pending: [] })
    this.#analytics.track(ANALYTICS_CODES.shortcut.sequenceCancelled, "cancelled a sequence of keys")
  }

  readonly setSingleKeys = (on: boolean): void => {
    this.setState({ singleKeys: on })
    this.#settings.saveSingleKeys(on)
    this.#analytics.track(ANALYTICS_CODES.shortcut.singleKeysSet, `turned single-key shortcuts ${on ? "on" : "off"}`, {
      on
    })
  }

  readonly requestFocus = (target: FocusTarget): void => this.setState({ focusRequest: target })

  readonly focusTaken = (): void => this.setState({ focusRequest: undefined })

  readonly dispose = (): void => this.#stopWaiting()

  #stopWaiting(): void {
    this.#cancelWait?.()
    this.#cancelWait = undefined
  }
}

export const ShortcutContext = createServiceContext<ShortcutService>()

export const useShortcutActions = (): ShortcutActions => useService(ShortcutContext)

export const useHelpOpen = (): boolean => useServiceState(useService(ShortcutContext), (state) => state.helpOpen)

export const useSettingsOpen = (): boolean =>
  useServiceState(useService(ShortcutContext), (state) => state.settingsOpen)

export const useMenuOpen = (): boolean => useServiceState(useService(ShortcutContext), (state) => state.menuOpen)

export const usePendingKeys = (): readonly string[] =>
  useServiceState(useService(ShortcutContext), (state) => state.pending)

export const useSingleKeys = (): boolean => useServiceState(useService(ShortcutContext), (state) => state.singleKeys)

export const useFocusRequested = (target: FocusTarget): boolean =>
  useServiceState(useService(ShortcutContext), (state) => state.focusRequest === target)

/** Shortcuts for as long as the component is showing; each press sees the latest given. */
export const useShortcuts = (scope: ShortcutScope, shortcuts: readonly Shortcut[]): void => {
  const service = useService(ShortcutContext)
  const latest = useRef(shortcuts)
  useLayoutEffect(() => {
    latest.current = shortcuts
  })
  // Registered as the page commits, not after it paints: a key pressed the moment rows show must act on them.
  useLayoutEffect(() => service.register(scope, () => latest.current), [service, scope])
}

const TYPED_IN = new Set(["INPUT", "TEXTAREA", "SELECT"])
const NOT_TYPED_IN = new Set(["checkbox", "radio", "button", "submit", "reset"])

/** Whether a key pressed here is someone typing, or belongs to an open dialog: shortcuts leave it alone. */
const isTaken = (target: EventTarget | undefined): boolean => {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || target.closest("dialog, [role='dialog']")) return true
  if (!TYPED_IN.has(target.tagName)) return false
  return !(target instanceof HTMLInputElement && NOT_TYPED_IN.has(target.type))
}

/**
 * Sends the page's key presses to the service. On the window, so it hears
 * a key last: anything on the page that handles it first (a picker's
 * Escape) prevents its default, and the shortcut stands aside.
 */
export const useKeyboardShortcuts = (service: ShortcutService): void =>
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || isTaken(event.target ?? undefined)) return
      const key = keyName(event)
      if (key !== undefined && service.press(key)) event.preventDefault()
    }
    window.addEventListener("keydown", listener)
    return () => window.removeEventListener("keydown", listener)
  }, [service])
