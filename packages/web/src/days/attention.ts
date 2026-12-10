import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { TaskId } from "@taxa/shared/ids"
import { Horizon, Priority, TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { backReason } from "./back-from-hiding.ts"
import { backFromHiding } from "../tasks/hiding.ts"

export interface Attention {
  task: Task
  /** Why: `Soon · urgent`. */
  reason: string
}

/**
 * What isn't planned for today but might want to be, beyond deadlines, which
 * have their own box: those back from hiding, asking whether to take them up,
 * and what's urgent and lined up for soon, not waiting on others.
 * Those back from hiding with a deadline in that box are left to it.
 */
export const needingAttention = (
  tasks: readonly Task[],
  today: IsoDate,
  inDeadlines: ReadonlySet<TaskId>
): { asking: Attention[]; urgent: Attention[] } => {
  const asking = tasks.filter((task) => backFromHiding(task, today) && !inDeadlines.has(task.id))
  const askingIds = new Set(asking.map(({ id }) => id))
  return {
    asking: [...asking]
      .sort((a, b) => a.start!.localeCompare(b.start!))
      .map((task) => ({ task, reason: backReason(task.start!, today) })),
    urgent: tasks
      .filter(
        (task) =>
          !askingIds.has(task.id) &&
          task.status !== TaskStatus.WAITING &&
          task.horizon === Horizon.SOON &&
          task.priority === Priority.URGENT
      )
      .map((task) => ({ task, reason: "Soon · urgent" }))
  }
}
