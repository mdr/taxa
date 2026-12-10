import { ActivityType } from "@taxa/shared/activity/activity"
import { CoreOp } from "@taxa/shared/kinds/kind"
import { statusMoves, type SessionState } from "@taxa/shared/sessions/kind/session-state"
import { TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import type { TaskId } from "@taxa/shared/ids"
import { changeTo } from "../activity/activity-store.ts"
import { applyWithin } from "../kinds/apply-op.ts"
import type { Change, OpRun } from "../kinds/server-kind.ts"
import { TASK_SERVER_KIND } from "../tasks/task-server-kind.ts"
import { findTasksWithIds } from "../tasks/task-store.ts"

const taskOp = async (run: OpRun, type: TaskOp | CoreOp, taskId: TaskId, request: unknown): Promise<void> => {
  await applyWithin(run, TASK_SERVER_KIND, {
    id: undefined,
    type,
    record: taskId,
    request,
    ifMatch: undefined,
    seen: undefined
  })
}

/**
 * Moves the session's tasks on as its change asks, through the tasks' own
 * operations in the session's transaction: started ones in progress,
 * finished ones done, the rest back to open. Tasks its person can no longer
 * see are left as they are.
 */
export const moveTasks = async (run: OpRun, { before, outcome }: Change<SessionState, string>): Promise<void> => {
  const moves = statusMoves(before?.state, outcome.state)
  const found = await findTasksWithIds(
    run.tx,
    run.caller.user.id,
    moves.map(({ taskId }) => taskId)
  )
  const tasks = new Map(found.map(({ row }) => [row.id, row]))
  for (const { taskId, to, from, takesBack } of moves) {
    const task = tasks.get(taskId)
    if (!task) continue
    // A repeating task done in the session moved on, still open: taking that back undoes it, if nothing's changed it since.
    if (
      takesBack &&
      task.repeat &&
      (await changeTo(run.tx, task.id, task.version))?.type === ActivityType.TASK_OCCURRENCE_RECORDED
    )
      await taskOp(run, CoreOp.UNDO, taskId, { version: task.version })
    if (from.includes(task.status)) await taskOp(run, TaskOp.STATUS, taskId, { status: to })
  }
}
