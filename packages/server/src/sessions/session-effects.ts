import { ActivityType } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import { TaskStatus } from "@taxa/shared/tasks/task"
import { ProblemError } from "../http/problem-error.ts"
import { CoreOp } from "@taxa/shared/kinds/kind"
import { statusMoves, type SessionState } from "@taxa/shared/sessions/kind/session-state"
import { TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import type { TaskId } from "@taxa/shared/ids"
import { changeTo } from "../activity/activity-store.ts"
import { applyWithin } from "../kinds/apply-op.ts"
import type { Change, OpRun } from "../kinds/server-kind.ts"
import { TASK_SERVER_KIND } from "../tasks/task-server-kind.ts"
import { findLiveTaskForUpdate } from "../tasks/task-store.ts"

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
  for (const { taskId, to, from, takesBack } of statusMoves(before?.state, outcome.state)) {
    // Locked before its status is looked at, so one being finished elsewhere right now is seen as done.
    const task = (await findLiveTaskForUpdate(run.tx, run.caller.user.id, taskId))?.row
    // Started just as it was deleted, or moved out of sight: it can't be under way.
    if (!task && to === TaskStatus.IN_PROGRESS && outcome.state.current?.taskId === taskId)
      throw new ProblemError(ProblemType.NOT_FOUND, "That task's been deleted, or you can no longer see it.")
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
