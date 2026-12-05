import { describe, expect, it } from "vite-plus/test"
import { Drafts, memoryDraftStore } from "./drafts.ts"

describe("Drafts", () => {
  it("keeps what's written until it's saved, across a new page on the same store", async () => {
    const store = memoryDraftStore()
    const drafts = new Drafts(store)
    drafts.keep("comment:H-1", "Rang the plumber")
    expect(drafts.editing).toBe(true)
    await drafts.flush()

    const afterReload = new Drafts(store)
    expect(await afterReload.recall("comment:H-1")).toBe("Rang the plumber")
    expect(afterReload.editing).toBe(false)
    afterReload.forget("comment:H-1")
    await afterReload.flush()
    expect(await new Drafts(store).recall("comment:H-1")).toBeUndefined()
  })

  it("treats nothing written as nothing to keep", async () => {
    const drafts = new Drafts(memoryDraftStore())
    drafts.keep("notes:H-1", "Washer")
    drafts.keep("notes:H-1", "  ")
    expect(drafts.editing).toBe(false)
    expect(await drafts.recall("notes:H-1")).toBeUndefined()
  })

  it("recalls the latest text before it's been written", async () => {
    const drafts = new Drafts(memoryDraftStore())
    drafts.keep("notes:H-1", "Washer")
    drafts.keep("notes:H-1", "Washer, probably")
    expect(await drafts.recall("notes:H-1")).toBe("Washer, probably")
  })
})
