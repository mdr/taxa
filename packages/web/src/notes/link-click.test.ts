import { describe, expect, it } from "vite-plus/test"
import { linkClick, LinkClick, type ClickKeys } from "./link-click.ts"

const click = (keys: Partial<ClickKeys> = {}): ClickKeys => ({
  button: 0,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...keys
})

describe("linkClick", () => {
  it("follows a link on a plain click", () => {
    expect(linkClick(click())).toBe(LinkClick.FOLLOW)
  })

  it("opens one in a new tab with ⌘ or Ctrl, or the middle button", () => {
    expect(linkClick(click({ metaKey: true }))).toBe(LinkClick.NEW_TAB)
    expect(linkClick(click({ ctrlKey: true }))).toBe(LinkClick.NEW_TAB)
    expect(linkClick(click({ button: 1 }))).toBe(LinkClick.NEW_TAB)
  })

  it("places the cursor in it with ⌥ or Alt, to edit it", () => {
    expect(linkClick(click({ altKey: true }))).toBe(LinkClick.EDIT)
    expect(linkClick(click({ altKey: true, metaKey: true }))).toBe(LinkClick.EDIT)
  })

  it("leaves a shift-click, extending a selection, and other buttons to the editor", () => {
    expect(linkClick(click({ shiftKey: true }))).toBe(LinkClick.NONE)
    expect(linkClick(click({ button: 2 }))).toBe(LinkClick.NONE)
  })
})
