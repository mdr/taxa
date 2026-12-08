import { and, isNull, sql } from "drizzle-orm"
import type { TaskId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import { TaskStatus } from "@taxa/shared/tasks/task"
import type { TaskState } from "@taxa/shared/tasks/kind/task-fields"
import { changeRow } from "../changes/change-log.ts"
import { tasks } from "../database/schema.ts"
import type { Change, OpRun } from "../kinds/server-kind.ts"

/** Whether a change alters how a checklist shows the item made into this task: its tick, its ref, or whether it's linked. */
const showsDifferently = ({ before, outcome }: Change<TaskState, TaskId>): boolean =>
  before !== undefined &&
  (outcome.deletion !== undefined ||
    before.state.domainId !== outcome.state.domainId ||
    (before.state.status === TaskStatus.DONE) !== (outcome.state.status === TaskStatus.DONE))

/**
 * Tells the change log of the tasks whose checklists have an item made into
 * this one: they're shown differently now, though they haven't changed, so
 * anyone keeping a copy needs them again.
 */
export const linkedItemsChanged = async (run: OpRun, change: Change<TaskState, TaskId>): Promise<void> => {
  if (!showsDifferently(change)) return
  const linking = await run.tx
    .select({ id: tasks.id, version: tasks.version, domainId: tasks.domainId, inboxUserId: tasks.inboxUserId })
    .from(tasks)
    .where(and(isNull(tasks.purgedAt), sql`${tasks.checklist} @> ${JSON.stringify([{ taskId: change.id }])}::jsonb`))
  for (const { id, version, domainId, inboxUserId } of linking)
    run.changed.push(
      changeRow(
        { kind: KindName.TASK, recordId: id, version, fields: ["checklist"] },
        { domainId, userId: inboxUserId ?? undefined },
        undefined
      )
    )
}
