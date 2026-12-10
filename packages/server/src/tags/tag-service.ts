import { sql } from "drizzle-orm"
import { ProblemType } from "@taxa/shared/api/problem"
import { TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import { hasTag, type TagSummary } from "@taxa/shared/tasks/tags"
import { ACTIVE_STATUSES, TaskStatus } from "@taxa/shared/tasks/task"
import type { Instant } from "@taxa/shared/units"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { ProblemError } from "../http/problem-error.ts"
import { applyWithin, inTransaction, type Core } from "../kinds/apply-op.ts"
import { TASK_SERVER_KIND } from "../tasks/task-server-kind.ts"
import { findTasks, type FoundTask } from "../tasks/task-store.ts"

/** Any number no other lock uses: whoever's renaming a tag holds it. */
const TAG_RENAMES_LOCK = 7_340_213

const EVERY_STATUS: readonly TaskStatus[] = Object.values(TaskStatus)

/** Every live task this person can see, whatever its status. */
const everyTask = (db: Db, caller: Caller): Promise<FoundTask[]> =>
  findTasks(db, caller.user.id, { domainId: undefined, statuses: EVERY_STATUS, inbox: undefined })

/**
 * The tags on tasks this person can see, by name, each once whatever its
 * case (spelled as most of its tasks spell it), with how many of its tasks
 * are still to do.
 */
export const listTags = async (db: Db, caller: Caller): Promise<TagSummary[]> => {
  const tags = new Map<string, { spellings: Map<string, number>; openCount: number }>()
  for (const { row } of await everyTask(db, caller)) {
    for (const tag of row.tags) {
      const entry = tags.get(tag.toLowerCase()) ?? { spellings: new Map<string, number>(), openCount: 0 }
      entry.spellings.set(tag, (entry.spellings.get(tag) ?? 0) + 1)
      if (ACTIVE_STATUSES.includes(row.status)) entry.openCount++
      tags.set(tag.toLowerCase(), entry)
    }
  }
  return [...tags.values()]
    .map(({ spellings, openCount }) => ({
      name: [...spellings].reduce((best, next) => (next[1] > best[1] ? next : best))[0],
      openCount
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
}

/**
 * Renames a tag on every task this person can see that has it, all at once
 * or not at all: each change in its task's activity. Renames happen one at
 * a time, each finding the tasks after the last's done: two at once (red to
 * blue, blue to red) would otherwise each find what the other's changing.
 */
export const renameTag = (
  core: Core,
  caller: Caller,
  { from, to }: { from: string; to: string },
  now: Instant
): Promise<{ renamed: number }> =>
  inTransaction(core, caller, now, async (run) => {
    await run.tx.execute(sql`select pg_advisory_xact_lock(${TAG_RENAMES_LOCK})`)
    const tagged = (await everyTask(run.tx, caller)).filter(({ row }) => hasTag(row.tags, from))
    if (tagged.length === 0)
      throw new ProblemError(ProblemType.NOT_FOUND, `No task you can see is tagged ${JSON.stringify(from)}.`)
    for (const { row } of tagged)
      await applyWithin(run, TASK_SERVER_KIND, {
        id: undefined,
        type: TaskOp.RENAME_TAG,
        record: row.id,
        request: { from, to },
        ifMatch: undefined,
        seen: undefined
      })
    return { renamed: tagged.length }
  })
