import { Extension } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { isWebAddress } from "./link-address.ts"
import { linkClick, LinkClick } from "./link-click.ts"
import { EDIT_CLICK } from "./link-keys.ts"
import { refAt } from "./task-ref-links.ts"

/** Where a link in the editor goes: an address, or a task in the app. */
export interface FollowedLink {
  href: string
  /** A task's ref, such as `P-52`, opened in the app. */
  task: boolean
}

/** How the app follows links, read when one is followed. */
export interface LinkFollowing {
  /** Opens a path in the app, without reloading it. */
  navigate: (path: string) => void
  onFollow: () => void
}

/** Goes where a link does: a task in the app, a web page in a new tab, an app such as VS Code in place. */
export const followLink = (link: FollowedLink, newTab: boolean, following: LinkFollowing): void => {
  if (link.task && !newTab) following.navigate(link.href)
  else if (link.task || isWebAddress(link.href)) window.open(link.href, "_blank", "noopener,noreferrer")
  else window.location.assign(link.href)
  following.onFollow()
}

/** The link or task ref the cursor is on, if any. */
export const linkAtCursor = (state: EditorState): FollowedLink | undefined => {
  const { $from, empty } = state.selection
  // A selection from a link's first letter, as a double-click on its first word makes, is in it too.
  const marks = empty ? $from.marks() : ($from.nodeAfter?.marks ?? [])
  const link = marks.find((mark) => mark.type.name === "link")
  if (link) return { href: String(link.attrs["href"]), task: false }
  const ref = refAt(state, $from.pos)
  return ref === undefined ? undefined : { href: `/tasks/${ref}`, task: true }
}

/** The link or ref clicked or touched in the editor: links are drawn as `a`, refs too. */
const anchorOf = (view: EditorView, event: Event): HTMLAnchorElement | undefined => {
  const anchor = event.target instanceof Element ? (event.target.closest("a") ?? undefined) : undefined
  return anchor && view.dom.contains(anchor) ? anchor : undefined
}

const linkOf = (anchor: HTMLAnchorElement): FollowedLink | undefined => {
  const href = anchor.getAttribute("href") ?? undefined
  return href === undefined ? undefined : { href, task: anchor.hasAttribute("data-task-ref") }
}

/** Each link's address, and how to edit it, as its tooltip. */
const linkTitles = (doc: ProseMirrorNode): DecorationSet => {
  const decorations: Decoration[] = []
  doc.descendants((node, position) => {
    const link = node.isText ? node.marks.find((mark) => mark.type.name === "link") : undefined
    if (link)
      decorations.push(
        Decoration.inline(position, position + node.nodeSize, {
          title: `${String(link.attrs["href"])} · ${EDIT_CLICK} to edit`
        })
      )
  })
  return DecorationSet.create(doc, decorations)
}

/** How long a touch on a link is held to edit it, rather than follow it. */
const HOLD_MS = 500
/** How far a touch can move, in pixels, and still be held on a link rather than scrolling. */
const STILL_PX = 10

const KEY = new PluginKey<DecorationSet>("linkClicks")

/**
 * Links and task refs in an editor follow a click or tap, as links do; ⌥ or
 * Alt-click, the arrow keys or touch and hold puts the cursor in one, to change it.
 */
export const LinkClicks = Extension.create<{ following: () => LinkFollowing }>({
  name: "linkClicks",
  addOptions: () => ({ following: () => ({ navigate: () => undefined, onFollow: () => undefined }) }),
  addProseMirrorPlugins() {
    const { following } = this.options
    // How the last press began: by touch or not, whether the editor had focus, and a touch held on a link.
    let touch = false
    let focusedAtPress = false
    let hold: { timer: number; x: number; y: number } | undefined
    let held = false
    const stopHolding = (): void => {
      if (hold) window.clearTimeout(hold.timer)
      hold = undefined
    }
    /** Selects all of a link held, which shows its bar, as ⌥-click does with the cursor. */
    const selectLink = (view: EditorView, anchor: HTMLAnchorElement): void => {
      const from = view.posAtDOM(anchor, 0)
      const to = view.posAtDOM(anchor, anchor.childNodes.length)
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)))
      view.focus()
    }
    return [
      new Plugin<DecorationSet>({
        key: KEY,
        state: {
          init: (_config, state) => linkTitles(state.doc),
          apply: (transaction, previous) => (transaction.docChanged ? linkTitles(transaction.doc) : previous)
        },
        props: {
          decorations: (state) => KEY.getState(state),
          // A click, not a drag or shift-click, which ProseMirror leaves to selecting text.
          handleClick: (view, _position, event) => {
            const anchor = anchorOf(view, event)
            const link = anchor && linkOf(anchor)
            const how = linkClick(event)
            if (!link || (how !== LinkClick.FOLLOW && how !== LinkClick.NEW_TAB)) return false
            followLink(link, how === LinkClick.NEW_TAB, following())
            // Reading stays reading: no cursor, toolbar or spelling marks for a link followed.
            if (!focusedAtPress) view.dom.blur()
            return true
          },
          handleDOMEvents: {
            pointerdown: (view, event) => {
              touch = event.pointerType === "touch"
              focusedAtPress = view.hasFocus()
              held = false
              stopHolding()
              const anchor = touch ? anchorOf(view, event) : undefined
              if (anchor)
                hold = {
                  x: event.clientX,
                  y: event.clientY,
                  timer: window.setTimeout(() => {
                    hold = undefined
                    held = true
                    selectLink(view, anchor)
                  }, HOLD_MS)
                }
              return false
            },
            pointermove: (_view, event) => {
              if (hold && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > STILL_PX) stopHolding()
              return false
            },
            pointerup: () => {
              stopHolding()
              return false
            },
            pointercancel: () => {
              stopHolding()
              return false
            },
            // A tap on a link follows it without placing the cursor, which would raise the keyboard.
            mousedown: (view, event) => {
              if (!touch || !anchorOf(view, event)) return false
              event.preventDefault()
              return true
            },
            click: (view, event) => {
              const anchor = touch ? anchorOf(view, event) : undefined
              if (!anchor) return false
              event.preventDefault()
              const link = linkOf(anchor)
              if (!held && link) followLink(link, false, following())
              held = false
              return true
            },
            // Held for its bar, not the browser's menu.
            contextmenu: (_view, event) => {
              if (!held) return false
              event.preventDefault()
              return true
            },
            auxclick: (view, event) => {
              const anchor = anchorOf(view, event)
              const link = anchor && linkOf(anchor)
              if (!link || linkClick(event) !== LinkClick.NEW_TAB) return false
              event.preventDefault()
              followLink(link, true, following())
              return true
            }
          }
        }
      })
    ]
  }
})
