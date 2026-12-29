import { formatDay } from "@taxa/shared/dates/date-format"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { Task } from "@taxa/shared/tasks/task"
import { repeatText } from "@taxa/shared/tasks/repeat"
import { Repeat, Timer } from "lucide-react"
import { thisWeek, WeekState, weekText } from "@taxa/shared/tasks/history/weeks"
import { carriedOverText, isCarriedOver, weeksInSoon, When, whenOf } from "@taxa/shared/tasks/when"
import { WHEN_ICONS } from "./when-choices.tsx"

/** What a row says of when its task's meant for. */
const whenText = (task: Task, when: When, today: IsoDate): string | undefined => {
  switch (when) {
    case When.TODAY:
      return carriedOverText(task, today) ?? "Today"
    case When.ON_A_DAY:
      return task.scheduled && formatDay(task.scheduled, today)
    case When.SOON: {
      const weeks = weeksInSoon(task, today)
      return weeks === undefined ? "Soon" : `In Soon for ${weeks} weeks`
    }
    case When.SOMEDAY:
      return "Someday"
    case When.ANY_TIME:
      return undefined
  }
}

/**
 * When a task's meant for, on its row, with the time if it has one; nothing
 * for any time, nor what the list it's in already says, beyond the time. A
 * repeating task has the repeat icon after it, naming its rule.
 */
export const WhenTag = ({
  task,
  today,
  listedBy,
  className,
  repeatTestId
}: {
  task: Task
  today: IsoDate
  listedBy: When | undefined
  className: string | undefined
  repeatTestId: string
}) => {
  const when = whenOf(task, today)
  const week = thisWeek(task, today)
  // A list says what it's made of, but not that a task's been carried over into it, nor sat in it for weeks.
  const sayable = when !== listedBy || isCarriedOver(task, today) || weeksInSoon(task, today) !== undefined
  // Some times a week, how the week stands says more than the day it's at, until it's met.
  const counted = week !== undefined && week.state !== WeekState.MET
  const text = counted ? weekText(week) : sayable ? whenText(task, when, today) : undefined
  const shown = [text, task.scheduled && task.scheduledTime].filter(Boolean).join(" ")
  if (shown === "" && !task.repeat) return undefined
  const tight = week?.state === WeekState.TIGHT
  const Icon = tight ? Timer : WHEN_ICONS[when]
  const rule = task.repeat && repeatText(task.repeat)
  return (
    <span className={className} data-week={week?.state}>
      {shown !== "" && (
        <>
          <Icon size={14} aria-hidden />
          {shown}
        </>
      )}
      {rule && (
        <span title={rule} role="img" aria-label={`Repeats: ${rule}`} data-testid={repeatTestId}>
          <Repeat size={14} aria-hidden />
        </span>
      )}
    </span>
  )
}
