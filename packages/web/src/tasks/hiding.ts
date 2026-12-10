import { addDays, type IsoDate } from "@taxa/shared/dates/plain-date"
import { TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { hideShortcuts, type DateShortcut } from "../dates/date-shortcuts.ts"

/** Hidden until a day still to come: out of its lists, but for the line that says how many are. */
export const hiddenUntilLater = (task: Task, today: IsoDate): boolean => task.start !== undefined && task.start > today

/**
 * Back from hiding: its hidden-until date has come, and it's asking on Today
 * whether to take it up. Not one with a day (a repeating one always has),
 * which comes round on that day anyway, nor one finished or waiting.
 */
export const backFromHiding = (task: Task, today: IsoDate): boolean =>
  task.start !== undefined &&
  task.start <= today &&
  task.scheduled === undefined &&
  (task.status === TaskStatus.OPEN || task.status === TaskStatus.IN_PROGRESS)

/** The picker for a hidden-until date: how long for, from tomorrow on, and what happens when it comes. */
export const hidePicker = (today: IsoDate): { shortcuts: DateShortcut[]; earliest: IsoDate; hint: string } => ({
  shortcuts: hideShortcuts(today),
  earliest: addDays(today, 1),
  hint: "Comes back on Today for you to decide."
})
