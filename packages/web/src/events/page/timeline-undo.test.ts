import { ActivityType, type Activity } from "@taxa/shared/activity/activity"
import { userId } from "@taxa/shared/ids"
import { describe, expect, it } from "vite-plus/test"
import { undoableVersions } from "./timeline-undo.ts"

const MATT = { user: { id: userId("0190a000-0000-7000-8000-000000000001"), name: "Matt" } }

const makeChange = (version: number, type = ActivityType.EVENT_CHANGED, undoesVersion?: number): Activity => ({
  sequence: version,
  at: "2026-01-05T09:00:00.000Z",
  actor: MATT,
  type,
  version,
  ...(undoesVersion !== undefined && { undoesVersion }),
  changes: {}
})

const offered = (activity: Activity[], deleted = false): number[] =>
  [...undoableVersions(activity, deleted)].sort((a, b) => a - b)

describe("undoableVersions", () => {
  it("offers each edit, but not adding it", () => {
    expect(offered([makeChange(1, ActivityType.EVENT_ADDED), makeChange(2), makeChange(3)])).toEqual([2, 3])
  })

  it("offers the undo of an edit, to redo it, in place of the edit it undid", () => {
    const activity = [makeChange(1, ActivityType.EVENT_ADDED), makeChange(2), makeChange(3, undefined, 2)]
    expect(offered(activity)).toEqual([3])
  })

  it("offers an edit again once its undo is undone", () => {
    const activity = [
      makeChange(1, ActivityType.EVENT_ADDED),
      makeChange(2),
      makeChange(3, undefined, 2),
      makeChange(4, undefined, 3)
    ]
    expect(offered(activity)).toEqual([2, 4])
  })

  it("leaves deleting and restoring to the page", () => {
    const activity = [
      makeChange(1, ActivityType.EVENT_ADDED),
      makeChange(2),
      makeChange(3, ActivityType.EVENT_DELETED),
      makeChange(4, ActivityType.EVENT_RESTORED)
    ]
    expect(offered(activity)).toEqual([2])
  })

  it("offers nothing while it's deleted", () => {
    expect(
      offered([makeChange(1, ActivityType.EVENT_ADDED), makeChange(2), makeChange(3, ActivityType.EVENT_DELETED)], true)
    ).toEqual([])
  })
})
