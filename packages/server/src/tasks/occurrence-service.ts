import { desc, and, eq, isNull } from "drizzle-orm"
import type { Occurrence } from "@taxa/shared/tasks/occurrence"
import { actorsNamed } from "../activity/actor-names.ts"
import type { Caller } from "../auth/caller.ts"
import type { Db } from "../database/database.ts"
import { occurrences } from "../database/schema.ts"
import { occurrenceActorIds, occurrenceOf } from "./occurrence-rows.ts"
import { lookupOf } from "./task-lookup.ts"
import { findTask } from "./task-store.ts"

/** A repeating task's occurrences, the latest first, leaving out those taken back. */
export const listOccurrences = async (db: Db, caller: Caller, ref: string): Promise<Occurrence[]> => {
  const { row: task } = await findTask(db, caller.user.id, lookupOf(ref))
  const rows = await db
    .select()
    .from(occurrences)
    .where(and(eq(occurrences.taskId, task.id), isNull(occurrences.voidedAt)))
    .orderBy(desc(occurrences.date))
  const actorOf = await actorsNamed(db, occurrenceActorIds(rows))
  return rows.map((row) => occurrenceOf(row, actorOf))
}
