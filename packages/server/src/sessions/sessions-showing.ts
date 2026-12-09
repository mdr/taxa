import { sql } from "drizzle-orm"
import type { TaskId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import type { TaskState } from "@taxa/shared/tasks/kind/task-fields"
import { sessions } from "../database/schema.ts"
import type { Change, OpRun } from "../kinds/server-kind.ts"

/** Whether a change to a task alters who can see it: deleted, restored, or moved to another domain or Inbox. */
const seenDifferently = ({ before, outcome }: Change<TaskState, TaskId>): boolean =>
  before !== undefined &&
  (outcome.deletion !== undefined ||
    before.state.domainId !== outcome.state.domainId ||
    before.state.inboxUserId !== outcome.state.inboxUserId)

/**
 * Tells the change log of the sessions a task's planned in when who can see
 * it changes: a session shows only the tasks its person can see, so it's
 * shown differently now, though it hasn't changed.
 */
export const sessionsShowingChanged = async (run: OpRun, change: Change<TaskState, TaskId>): Promise<void> => {
  if (!seenDifferently(change)) return
  const planning = await run.tx
    .select({ id: sessions.id, version: sessions.version, userId: sessions.userId })
    .from(sessions)
    .where(sql`${sessions.items} @> ${JSON.stringify([{ taskId: change.id }])}::jsonb`)
  for (const { id, version, userId } of planning)
    run.changed.push({ kind: KindName.SESSION, recordId: id, version, fields: ["items"], userId })
}
