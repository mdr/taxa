import { formatDay } from "../dates/date-format.ts"
import type { IsoDate } from "../dates/plain-date.ts"
import { Priority, TaskStatus, type Task } from "./task.ts"
import { PRIORITY_TEXT, STATUS_TEXT } from "./task-text.ts"
import { checklistProgress, progressText } from "./checklist.ts"
import { thisWeek, weekText } from "./history/weeks.ts"

/** Some times a week, how this week stands: any day will do, so not the day it's at. */
const weekHighlight = (task: Task, today: IsoDate): string[] => {
  const week = thisWeek(task, today)
  return week ? [weekText(week)] : []
}

/** What sets a task apart at a glance in a list: status if not open, priority if not normal, dates, checklist progress. */
export const taskHighlights = (task: Task, today: IsoDate): string[] => [
  ...(task.status === TaskStatus.OPEN ? [] : [STATUS_TEXT[task.status]]),
  ...(task.waitingOn ? [`on ${task.waitingOn}`] : []),
  ...(task.priority === Priority.NORMAL ? [] : [PRIORITY_TEXT[task.priority]]),
  ...(task.due ? [`due ${formatDay(task.due, today)}`] : []),
  ...weekHighlight(task, today),
  ...(task.scheduled && !(task.repeat?.times !== undefined && task.scheduled <= today)
    ? [`scheduled ${formatDay(task.scheduled, today)}${task.scheduledTime ? ` ${task.scheduledTime}` : ""}`]
    : []),
  ...(task.checklist.length > 0 ? [`checklist ${progressText(checklistProgress(task.checklist))}`] : []),
  ...(task.inbox ? ["inbox"] : [])
]
