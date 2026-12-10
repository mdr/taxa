import { formatDay } from "@taxa/shared/dates/date-format"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { ClearableField } from "@taxa/shared/tasks/task-requests"
import { Horizon, TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { When, whenOf } from "@taxa/shared/tasks/when"
import { TaskChangeType, type TaskChange } from "../tasks/changes/task-changes-service.ts"

/** Why it's on Today: back from hiding today, or since a day it's been asking. */
export const backReason = (start: IsoDate, today: IsoDate): string =>
  start === today ? "Back from hiding today" : `Back from hiding since ${formatDay(start, today)}`

/** Takes it up today: scheduled, and asking no more. */
export const takeUpToday = (today: IsoDate): TaskChange => ({
  type: TaskChangeType.UPDATE,
  request: { set: { scheduled: today }, clear: [ClearableField.HORIZON, ClearableField.START] }
})

export interface BackAnswer {
  value: string
  label: string
  change: TaskChange
}

/**
 * The answers besides + Today, each leaving it no longer asking: lined up for
 * soon, kept where it is, or dropped, always last. Hiding it again picks a
 * date first, so isn't here.
 */
export const backAnswers = (task: Task, today: IsoDate): BackAnswer[] => {
  const when = whenOf(task, today)
  const keep = when === When.SOMEDAY ? "Keep in Someday" : when === When.SOON ? "Keep in Soon" : "Keep for any time"
  return [
    ...(when === When.SOON
      ? []
      : [
          {
            value: "SOON",
            label: "Soon",
            change: {
              type: TaskChangeType.UPDATE,
              request: {
                set: { horizon: Horizon.SOON },
                clear: [ClearableField.SCHEDULED, ClearableField.SCHEDULED_TIME, ClearableField.START]
              }
            } satisfies TaskChange
          }
        ]),
    { value: "KEEP", label: keep, change: { type: TaskChangeType.UPDATE, request: { clear: [ClearableField.START] } } },
    {
      value: "DROP",
      label: "Drop",
      change: { type: TaskChangeType.STATUS, request: { status: TaskStatus.CANCELLED } }
    }
  ]
}

/** Hides it again, until the date picked. */
export const hideAgain = (date: IsoDate): TaskChange => ({
  type: TaskChangeType.UPDATE,
  request: { set: { start: date } }
})
