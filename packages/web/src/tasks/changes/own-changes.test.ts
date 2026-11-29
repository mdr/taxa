import { describe, expect, it } from "vite-plus/test"
import { OwnChanges } from "./own-changes.ts"

describe("the changes a page made itself", () => {
  it("are the versions its changes were answered with, of what they changed", () => {
    const own = new OwnChanges()
    own.note({ id: "task-1", version: 3, title: "Fix the tap" })
    own.note([{ id: "task-2", version: 1 }])
    own.note("nothing")

    expect(own.made("task-1", 3)).toBe(true)
    expect(own.made("task-1", 4)).toBe(false)
    expect(own.made("task-2", 1)).toBe(true)
    expect(own.made("task-4", 1)).toBe(false)
  })

  it("aren't what an answer holds, as a session holds tasks others changed", () => {
    const own = new OwnChanges()
    own.note({ id: "session-1", version: 2, items: [{ task: { id: "task-1", version: 5 } }] })
    expect(own.made("session-1", 2)).toBe(true)
    expect(own.made("task-1", 5)).toBe(false)
  })

  it("say whether it made a version of something since another", () => {
    const own = new OwnChanges()
    own.note({ id: "task-1", version: 3 })
    expect(own.madeSince("task-1", 2)).toBe(true)
    expect(own.madeSince("task-1", 3)).toBe(false)
    expect(own.madeSince("task-2", 0)).toBe(false)
  })
})
