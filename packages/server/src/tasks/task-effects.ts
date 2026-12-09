import { KindName } from "@taxa/shared/kinds/kind"
import { eq } from "drizzle-orm"
import { ProblemType } from "@taxa/shared/api/problem"
import type { DomainId, TaskId } from "@taxa/shared/ids"
import { Deletion } from "@taxa/shared/kinds/operation"
import type { LoggedChange } from "@taxa/shared/kinds/revert"
import { ChecklistChangeType, type ChecklistRequestSchema } from "@taxa/shared/tasks/checklist"
import { CoreOp, isOp } from "@taxa/shared/kinds/kind"
import type { TaskState } from "@taxa/shared/tasks/kind/task-fields"
import type { Task } from "@taxa/shared/tasks/task"
import { TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import type { z } from "zod"
import type { Db } from "../database/database.ts"
import { domains } from "../database/schema.ts"
import { ProblemError } from "../http/problem-error.ts"
import { applyWithin } from "../kinds/apply-op.ts"
import type { Change, OpRun, ServerKind } from "../kinds/server-kind.ts"
import { logStopped, stopDeletedTask } from "../sessions/deleted-tasks.ts"
import { sessionsShowingChanged } from "../sessions/sessions-showing.ts"
import { commentWithChange } from "./change-comments.ts"
import { linkedItemsChanged } from "./linked-items.ts"
import { madeTasksReverted } from "./made-tasks.ts"
import { occurrencesRecorded, occurrencesReverted } from "./occurrence-effects.ts"

export type TaskServerKind = ServerKind<TaskState, Task, TaskId>

type TaskChange = Change<TaskState, TaskId>

/**
 * Makes a checklist's item a task of its own, beside this one and following
 * on from it, as the change that linked the item asked.
 */
const itemMadeTask = async (
  run: OpRun,
  { id, before, request }: TaskChange,
  taskKind: TaskServerKind
): Promise<void> => {
  const asked = request as z.infer<typeof ChecklistRequestSchema>
  if (asked.type !== ChecklistChangeType.MAKE_TASK || !before || asked.taskId === undefined) return
  const item = before.state.checklist.find((each) => each.id === asked.item)
  if (!item) return
  await applyWithin(run, taskKind, {
    id: undefined,
    type: TaskOp.CREATE,
    record: asked.taskId,
    request: { title: item.text, followsOn: id, domain: before.state.domainId },
    ifMatch: undefined,
    seen: undefined
  })
}

/** What changing a task does besides: occurrences kept, an item's task made, a deleted task stopped in its session. */
export const taskEffects = async (run: OpRun, change: TaskChange, taskKind: TaskServerKind): Promise<void> => {
  const { tx, caller, now } = run
  const { id, outcome, version, reverts } = change
  if (reverts) {
    // Items made tasks go with them, or come back; and so do the occurrences recorded.
    // Whoever undoes it may not see what was made of it, which is in its maker's Inbox.
    const change = async (type: CoreOp, record: TaskId): Promise<void> => {
      const op = { id: undefined, type, record, request: {}, ifMatch: undefined, seen: undefined }
      await applyWithin(run, taskKind, op, { unseen: true })
    }
    await madeTasksReverted(tx, reverts.changes, {
      uncreate: (made) => change(CoreOp.UNCREATE, made),
      restore: (made) => change(CoreOp.RESTORE, made)
    })
    await occurrencesReverted(tx, now, version, reverts.changes)
  } else {
    await occurrencesRecorded(run, id, version, outcome.changes)
    await commentWithChange(run, id, version, change.request)
    if (isOp(change.type, TaskOp.CHECKLIST)) await itemMadeTask(run, change, taskKind)
  }
  await linkedItemsChanged(run, change)
  await sessionsShowingChanged(run, change)
  if (outcome.deletion === Deletion.DELETE || outcome.deletion === Deletion.UNCREATE)
    for (const stopped of await stopDeletedTask(tx, id, now)) {
      // Not through the core, so the change log is told here: its person's copy of the session must hear of it.
      run.changed.push({
        kind: KindName.SESSION,
        recordId: stopped.id,
        version: stopped.version,
        fields: ["current"],
        userId: stopped.userId
      })
      run.committed.push((log) => logStopped(log, caller, stopped, id))
    }
}

/** Refuses to move a task back into a domain that's been deleted since it left. */
export const refuseDeletedDomain = async (tx: Db, { changes }: LoggedChange, name: string): Promise<void> => {
  const from = changes["domainId"]?.from
  if (typeof from !== "string") return
  const [domain] = await tx
    .select({ name: domains.name, deletedAt: domains.deletedAt })
    .from(domains)
    .where(eq(domains.id, from as DomainId))
  if (domain?.deletedAt)
    throw new ProblemError(
      ProblemType.VERSION_CONFLICT,
      `That would put ${name} back in ${domain.name}, which has been deleted since.`
    )
}
