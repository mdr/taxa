import { describe, expect, it } from "vite-plus/test"
import { MergeRule, type FieldRule } from "./kind.ts"
import { replacedBy } from "./replaced.ts"

const FIELDS: Record<string, FieldRule> = {
  due: { rule: MergeRule.VALUE, label: "due date" },
  priority: { rule: MergeRule.VALUE, label: "priority" },
  status: { rule: MergeRule.VALUE, label: "status", group: "status" },
  waitingOn: { rule: MergeRule.VALUE, label: "waiting on", group: "status" },
  notes: { rule: MergeRule.TEXT, label: "notes" },
  tags: { rule: MergeRule.SET, label: "tags" },
  checklist: { rule: MergeRule.LIST, label: "checklist" }
}

const TEA = { id: "a", text: "Tea", done: false }
const MILK = { id: "b", text: "Milk", done: false }

describe("replacedBy", () => {
  it("says a value was replaced when someone else had changed that field since, naming their latest change", () => {
    const ours = { due: { from: "2026-01-09", to: "2026-01-12" } }
    const theirs = [
      { version: 8, changes: { due: { from: "2026-01-07", to: "2026-01-08" } } },
      { version: 9, changes: { due: { from: "2026-01-08", to: "2026-01-09" } } }
    ]
    expect(replacedBy(FIELDS, ours, theirs)).toEqual([{ field: "due", version: 9 }])
  })

  it("says nothing when the two changed different fields", () => {
    expect(
      replacedBy(FIELDS, { priority: { to: "HIGH" } }, [{ version: 8, changes: { due: { to: "2026-01-08" } } }])
    ).toEqual([])
  })

  it("counts fields that change together as one, under their group's name", () => {
    const ours = { status: { from: "WAITING", to: "DONE" }, waitingOn: { from: "the plumber" } }
    const theirs = [{ version: 8, changes: { waitingOn: { to: "the plumber" } } }]
    expect(replacedBy(FIELDS, ours, theirs)).toEqual([{ field: "status", version: 8 }])
  })

  it("lets both add to a set, but not one take out what the other put in", () => {
    const theirs = [{ version: 8, changes: { tags: { from: ["home"], to: ["home", "errand"] } } }]
    const added = { tags: { from: ["home", "errand"], to: ["home", "errand", "garden"] } }
    expect(replacedBy(FIELDS, added, theirs)).toEqual([])
    const removed = { tags: { from: ["home", "errand"], to: ["home"] } }
    expect(replacedBy(FIELDS, removed, theirs)).toEqual([{ field: "tags", version: 8 }])
  })

  it("lets both change a list, unless it's the same part of the same item", () => {
    const theirs = [
      { version: 8, changes: { checklist: { from: [TEA, MILK], to: [{ ...TEA, text: "Green tea" }, MILK] } } }
    ]
    const start = [{ ...TEA, text: "Green tea" }, MILK]
    const ticked = { checklist: { from: start, to: [{ ...TEA, text: "Green tea", done: true }, MILK] } }
    expect(replacedBy(FIELDS, ticked, theirs)).toEqual([])
    const reworded = { checklist: { from: start, to: [{ ...TEA, text: "Black tea" }, MILK] } }
    expect(replacedBy(FIELDS, reworded, theirs)).toEqual([{ field: "checklist", version: 8 }])
  })

  it("lets text be added to, but says when it's rewritten", () => {
    const theirs = [{ version: 8, changes: { notes: { from: "", to: "Washer, probably." } } }]
    const appended = { notes: { from: "Washer, probably.", to: "Washer, probably.\n\nIt was the washer." } }
    expect(replacedBy(FIELDS, appended, theirs)).toEqual([])
    const rewritten = { notes: { from: "Washer, probably.", to: "Call a plumber." } }
    expect(replacedBy(FIELDS, rewritten, theirs)).toEqual([{ field: "notes", version: 8 }])
  })

  it("says a deletion replaced every change it hadn't seen", () => {
    const ours = { deletedAt: { to: "2026-01-07T10:00:00.000Z" } }
    const theirs = [{ version: 8, changes: { notes: { to: "Washer." }, waitingOn: { to: "the plumber" } } }]
    expect(replacedBy(FIELDS, ours, theirs)).toEqual([
      { field: "notes", version: 8 },
      { field: "status", version: 8 }
    ])
  })
})
