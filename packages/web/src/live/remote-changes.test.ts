import { describe, expect, it } from "vite-plus/test"
import { NO_CHANGES, remoteChanges, shownOf, type Ownership, type Tracked } from "./remote-changes.ts"

/** This page made these versions: `["a", 2]`. */
const ownership = (...made: [string, number][]): Ownership => ({
  made: (id, version) => made.some(([madeId, madeVersion]) => madeId === id && madeVersion === version),
  madeSince: (id, version) => made.some(([madeId, madeVersion]) => madeId === id && madeVersion > version)
})

const item = (id: string, version: number, of?: string): Tracked => ({ id, version, of })

const changes = (
  before: Tracked[] | undefined,
  after: Tracked[],
  own = ownership()
): { added: string[]; changed: string[]; removed: string[] } => {
  const found = remoteChanges(before && shownOf(before), after, own)
  return { added: [...found.added], changed: [...found.changed], removed: [...found.removed] }
}

describe("changes made elsewhere", () => {
  it("are nothing when nothing was shown before", () => {
    expect(remoteChanges(undefined, [item("a", 1)], ownership())).toBe(NO_CHANGES)
  })

  it("are nothing when nothing's changed", () => {
    expect(remoteChanges(shownOf([item("a", 1)]), [item("a", 1)], ownership())).toBe(NO_CHANGES)
  })

  it("are what was added, changed or removed", () => {
    expect(changes([item("a", 1), item("b", 1), item("c", 1)], [item("b", 2), item("a", 1), item("d", 1)])).toEqual({
      added: ["d"],
      changed: ["b"],
      removed: ["c"]
    })
  })

  it("leave out what this page did itself", () => {
    const own = ownership(["b", 2], ["c", 2], ["d", 1])
    expect(
      remoteChanges(
        shownOf([item("a", 1), item("b", 1), item("c", 1)]),
        [item("a", 1), item("b", 2), item("d", 1)],
        own
      )
    ).toBe(NO_CHANGES)
  })

  it("go by the versions of what something's of, as a timeline's changes are of their task", () => {
    const own = ownership(["task", 2])
    expect(
      changes([item("1", 1, "task")], [item("1", 1, "task"), item("2", 2, "task"), item("3", 3, "task")], own)
    ).toEqual({
      added: ["3"],
      changed: [],
      removed: []
    })
  })
})
