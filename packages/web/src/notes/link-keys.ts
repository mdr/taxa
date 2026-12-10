const APPLE = /Mac|iPhone|iPad/.test(navigator.userAgent)

/** The keys that follow the link the cursor is on, as shown: `⌥↵`. */
export const OPEN_KEYS = APPLE ? "⌥↵" : "Alt+Enter"
/** The keys that open the link box: `⌘K`. */
export const EDIT_KEYS = APPLE ? "⌘K" : "Ctrl+K"
/** The click that places the cursor in a link, to edit it. */
export const EDIT_CLICK = APPLE ? "⌥-click" : "Alt-click"
/** As a screen reader says them. */
export const OPEN_KEYS_SPOKEN = APPLE ? "Option Enter" : "Alt Enter"
export const EDIT_KEYS_SPOKEN = APPLE ? "Command K" : "Control K"
