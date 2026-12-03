import { ActivityType, type Activity } from "@taxa/shared/activity/activity"
import type { Version } from "@taxa/shared/units"

/**
 * The versions of an event whose changes its timeline offers to undo: each
 * edit still in effect, an undo among them (undoing it redoes what it
 * undid). Not one already undone, nor adding, deleting or restoring it, which
 * the page does itself; and none while it's deleted.
 */
export const undoableVersions = (activity: readonly Activity[], deleted: boolean): ReadonlySet<Version> => {
  const undone = new Set<Version>()
  const offered = new Set<Version>()
  // Latest first: a change undone by one still in effect is itself no longer in effect.
  for (const change of [...activity].sort((a, b) => b.version - a.version)) {
    if (undone.has(change.version)) continue
    if (change.undoesVersion !== undefined) undone.add(change.undoesVersion)
    if (change.type === ActivityType.EVENT_CHANGED && !deleted) offered.add(change.version)
  }
  return offered
}
