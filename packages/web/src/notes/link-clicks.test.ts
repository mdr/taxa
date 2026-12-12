import { getSchema } from "@tiptap/core"
import { Node } from "@tiptap/pm/model"
import { EditorState, TextSelection } from "@tiptap/pm/state"
import { describe, expect, it } from "vite-plus/test"
import { linkAtCursor } from "./link-clicks.ts"
import { NOTES_EXTENSIONS, notesToDocument } from "./notes-markdown.ts"

const SHOP = "https://shop.example.com/dave"

/** "Shop: Dave's shop for the new album", "Dave's shop" a link, selected from `from` to `to`. */
const selecting = (from: number, to = from): EditorState => {
  const schema = getSchema(NOTES_EXTENSIONS)
  const doc = Node.fromJSON(schema, notesToDocument(`Shop: [Dave's shop](${SHOP}) for the new album`))
  return EditorState.create({ doc, selection: TextSelection.create(doc, from, to) })
}

describe("linkAtCursor", () => {
  it("finds the link the cursor is in", () => {
    expect(linkAtCursor(selecting(9))).toEqual({ href: SHOP, task: false })
  })

  it("finds the link a selection starts on, from its first letter, as a double-click on its first word makes", () => {
    expect(linkAtCursor(selecting(7, 13))).toEqual({ href: SHOP, task: false })
  })

  it("finds none for a cursor or selection before the link", () => {
    expect(linkAtCursor(selecting(3))).toBeUndefined()
    expect(linkAtCursor(selecting(1, 5))).toBeUndefined()
  })
})
