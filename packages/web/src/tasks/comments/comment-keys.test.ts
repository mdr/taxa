import { describe, expect, it } from "vite-plus/test"
import { commentKeyAction, CommentKeyAction, type CommentKey } from "./comment-keys.ts"

const key = (pressed: Partial<CommentKey>): CommentKey => ({
  key: "Enter",
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  isComposing: false,
  ...pressed
})

describe("commentKeyAction", () => {
  it("sends on Enter, with or without ⌘ or Ctrl, and starts a new line on Shift+Enter", () => {
    expect(commentKeyAction(key({}), false)).toBe(CommentKeyAction.SEND)
    expect(commentKeyAction(key({ metaKey: true }), false)).toBe(CommentKeyAction.SEND)
    expect(commentKeyAction(key({ ctrlKey: true }), false)).toBe(CommentKeyAction.SEND)
    expect(commentKeyAction(key({ shiftKey: true }), false)).toBe(CommentKeyAction.NEW_LINE)
  })

  it("leaves Enter to a list or code block, where only ⌘ or Ctrl+Enter sends", () => {
    expect(commentKeyAction(key({}), true)).toBe(CommentKeyAction.NONE)
    expect(commentKeyAction(key({ shiftKey: true }), true)).toBe(CommentKeyAction.NEW_LINE)
    expect(commentKeyAction(key({ metaKey: true }), true)).toBe(CommentKeyAction.SEND)
    expect(commentKeyAction(key({ ctrlKey: true }), true)).toBe(CommentKeyAction.SEND)
  })

  it("leaves other keys alone, and Enter picking a character being composed", () => {
    expect(commentKeyAction(key({ key: "a" }), false)).toBe(CommentKeyAction.NONE)
    expect(commentKeyAction(key({ isComposing: true }), false)).toBe(CommentKeyAction.NONE)
    expect(commentKeyAction(key({ isComposing: true, metaKey: true }), false)).toBe(CommentKeyAction.NONE)
  })
})
