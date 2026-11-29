import { describe, expect, it } from "vite-plus/test"
import { OwnChanges } from "./own-changes.ts"

describe("the changes a page made itself", () => {
  it("are the versions its changes were answered with, of whatever they changed", () => {
    const own = new OwnChanges()
    own.note({ id: "task-1", version: 3, title: "Fix the tap" })
    own.note({ items: [{ id: "task-2", version: 1 }], made: { id: "task-3", version: 2 } })
    own.note("nothing")

    expect(own.made("task-1", 3)).toBe(true)
    expect(own.made("task-1", 4)).toBe(false)
    expect(own.made("task-2", 1)).toBe(true)
    expect(own.made("task-3", 2)).toBe(true)
    expect(own.made("task-4", 1)).toBe(false)
  })

  it("say whether it made a version of something since another", () => {
    const own = new OwnChanges()
    own.note({ id: "task-1", version: 3 })
    expect(own.madeSince("task-1", 2)).toBe(true)
    expect(own.madeSince("task-1", 3)).toBe(false)
    expect(own.madeSince("task-2", 0)).toBe(false)
  })
})
