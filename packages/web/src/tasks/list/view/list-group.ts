import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { STATUS_TEXT } from "@taxa/shared/tasks/task-text"
import { When, whenOf } from "@taxa/shared/tasks/when"
import { isQuietThisWeek, thisWeek } from "@taxa/shared/tasks/history/weeks"
import { deadlineGroups } from "../../../deadlines/deadlines.ts"
import { capitalised } from "../../../ui/capitalised.ts"
import { WHEN_TEXT } from "../../when/when-text.ts"
import { GroupKey } from "./list-view.ts"

/** Tasks under a heading. */
export interface TaskGroup {
  name: string
  /** Late, so the heading says so. */
  overdue: boolean
  tasks: Task[]
}

/** On Today, what's for today, then what repeats some times a week with days to spare. */
const TODAY_GROUP = "Today"
const THIS_WEEK_GROUP = "This week"

/**
 * Today's tasks, those repeating some times a week with days to spare under
 * This week, after the rest: any day will do for them, so they wait quietly.
 * Undefined with none of them.
 */
export const withThisWeek = (tasks: readonly Task[], today: IsoDate): TaskGroup[] | undefined => {
  const quiet = tasks.filter((task) => isQuietThisWeek(thisWeek(task, today)))
  if (quiet.length === 0) return undefined
  const rest = tasks.filter((task) => !quiet.includes(task))
  return [
    ...(rest.length > 0 ? [{ name: TODAY_GROUP, overdue: false, tasks: rest }] : []),
    { name: THIS_WEEK_GROUP, overdue: false, tasks: quiet }
  ]
}

/** The headings under which tasks without a tag go. */
const NO_TAG_GROUP = "No tag"

const STATUS_ORDER: readonly TaskStatus[] = [
  TaskStatus.IN_PROGRESS,
  TaskStatus.WAITING,
  TaskStatus.OPEN,
  TaskStatus.DONE,
  TaskStatus.CANCELLED
]

const WHEN_ORDER: readonly When[] = [When.TODAY, When.ON_A_DAY, When.SOON, When.ANY_TIME, When.SOMEDAY]

/** Gathers tasks under the names `nameOf` gives them, the names in `order`, others after them as they come. */
const gathered = (tasks: readonly Task[], nameOf: (task: Task) => string, order: readonly string[]): TaskGroup[] => {
  const groups = new Map<string, Task[]>()
  for (const task of tasks) {
    const name = nameOf(task)
    groups.set(name, [...(groups.get(name) ?? []), task])
  }
  const names = [...groups.keys()].sort((a, b) => rank(order, a) - rank(order, b) || a.localeCompare(b))
  return names.map((name) => ({ name, overdue: false, tasks: groups.get(name) ?? [] }))
}

const rank = (order: readonly string[], name: string): number => {
  const found = order.indexOf(name)
  return found === -1 ? order.length : found
}

/** A task's first tag: it goes under one heading, however many tags it has. */
const firstTag = (task: Task): string => task.tags[0] ?? NO_TAG_GROUP

/** The tasks in their order, under headings; none for no grouping. */
export const groupTasks = (tasks: readonly Task[], group: GroupKey, today: IsoDate): TaskGroup[] => {
  switch (group) {
    case GroupKey.NONE:
      return []
    case GroupKey.DUE:
      return deadlineGroups(tasks, today)
    case GroupKey.STATUS:
      return gathered(
        tasks,
        (task) => capitalised(STATUS_TEXT[task.status]),
        STATUS_ORDER.map((status) => capitalised(STATUS_TEXT[status]))
      )
    case GroupKey.WHEN:
      return gathered(
        tasks,
        (task) => WHEN_TEXT[whenOf(task, today)],
        WHEN_ORDER.map((when) => WHEN_TEXT[when])
      )
    case GroupKey.TAG: {
      const groups = gathered(tasks, firstTag, [])
      return [
        ...groups.filter(({ name }) => name !== NO_TAG_GROUP),
        ...groups.filter(({ name }) => name === NO_TAG_GROUP)
      ]
    }
  }
}
