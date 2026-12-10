/** What a click on a link in the editor does. */
export enum LinkClick {
  /** Goes there: a web page in a new tab, a task in the app, an app such as VS Code. */
  FOLLOW = "FOLLOW",
  /** Opens it in a new tab, leaving this page as it is. */
  NEW_TAB = "NEW_TAB",
  /** Places the cursor in it, to change or remove it. */
  EDIT = "EDIT",
  /** Left to the editor: extending a selection, or a menu. */
  NONE = "NONE"
}

/** The button and keys of a click. */
export interface ClickKeys {
  button: number
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

const MIDDLE = 1

/** A plain click follows a link; ⌘ or Ctrl-click, or the middle button, opens it in a new tab; ⌥ or Alt-click edits it. */
export const linkClick = (click: ClickKeys): LinkClick => {
  if (click.button === MIDDLE) return LinkClick.NEW_TAB
  if (click.button !== 0 || click.shiftKey) return LinkClick.NONE
  if (click.altKey) return LinkClick.EDIT
  return click.metaKey || click.ctrlKey ? LinkClick.NEW_TAB : LinkClick.FOLLOW
}
