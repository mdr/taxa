import type { EditorKeyContext } from "../../notes/editor/MarkdownEditor.tsx"

/** A key pressed in a comment's field, as far as sending it goes. */
export interface CommentKey {
  key: string
  shiftKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  /** Mid-way through composing a character with an input method, whose Enter picks it. */
  isComposing: boolean
}

export enum CommentKeyAction {
  SEND = "SEND",
  NEW_LINE = "NEW_LINE",
  /** Left to the field it was pressed in. */
  NONE = "NONE"
}

/**
 * What a key does to a comment being written. Enter sends it, as in a chat,
 * and Shift+Enter starts a new line. In a list or a code block Enter carries
 * it on instead, as it does in notes, and ⌘Enter sends from anywhere.
 */
export const commentKeyAction = (
  { key, shiftKey, metaKey, ctrlKey, isComposing }: CommentKey,
  inListOrCode: boolean
): CommentKeyAction => {
  if (key !== "Enter" || isComposing) return CommentKeyAction.NONE
  if (metaKey || ctrlKey) return CommentKeyAction.SEND
  if (shiftKey) return CommentKeyAction.NEW_LINE
  return inListOrCode ? CommentKeyAction.NONE : CommentKeyAction.SEND
}

const CARRIED_ON_BY_ENTER = ["listItem", "taskItem", "codeBlock"]

/** Handles a key pressed in a comment's editor: sending it, a new line, or Escape. */
export const handleCommentKey = (
  event: KeyboardEvent,
  { editor, pressEnter }: EditorKeyContext,
  send: () => void,
  escape: () => void
): boolean => {
  if (event.key === "Escape") {
    escape()
    return true
  }
  const inListOrCode = CARRIED_ON_BY_ENTER.some((name) => editor?.isActive(name) ?? false)
  switch (commentKeyAction(event, inListOrCode)) {
    case CommentKeyAction.SEND:
      event.preventDefault()
      send()
      return true
    case CommentKeyAction.NEW_LINE:
      // The Markdown field's own Shift+Enter is a new line already.
      if (!editor) return false
      pressEnter()
      return true
    case CommentKeyAction.NONE:
      return false
  }
}
