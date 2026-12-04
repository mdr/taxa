import { addDays, type IsoDate } from "@taxa/shared/dates/plain-date"
import { hasTag, sameTag } from "@taxa/shared/tasks/tags"
import { TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { whenOf } from "@taxa/shared/tasks/when"
import { DueFilter, type ListFilter } from "./list-view.ts"

/** Days from today a deadline counts as this week's, today included. */
const WEEK_DAYS = 6

const FINISHED: readonly TaskStatus[] = [TaskStatus.DONE, TaskStatus.CANCELLED]

/** Whether the filter asks for finished tasks, which a list doesn't show unless asked for. */
export const wantsFinished = (filter: ListFilter): boolean =>
  filter.statuses.some((status) => FINISHED.includes(status))

const dueMatches = (task: Task, due: DueFilter, today: IsoDate): boolean => {
  if (task.due === undefined) return false
  switch (due) {
    case DueFilter.OVERDUE:
      return task.due < today
    case DueFilter.THIS_WEEK:
      return task.due >= today && task.due <= addDays(today, WEEK_DAYS)
    case DueFilter.ANY:
      return true
  }
}

const passes = (task: Task, filter: ListFilter, today: IsoDate): boolean =>
  (filter.statuses.length === 0 || filter.statuses.includes(task.status)) &&
  (filter.whens.length === 0 || filter.whens.includes(whenOf(task, today))) &&
  (!filter.untagged && filter.tags.length === 0
    ? true
    : (filter.untagged && task.tags.length === 0) || filter.tags.some((tag) => hasTag(task.tags, tag))) &&
  (filter.due === undefined || dueMatches(task, filter.due, today)) &&
  (!filter.hasChecklist || task.checklist.length > 0) &&
  (!filter.repeating || task.repeat !== undefined)

/** The tasks that pass a filter, in their order. */
export const filterTasks = (tasks: readonly Task[], filter: ListFilter, today: IsoDate): Task[] =>
  tasks.filter((task) => passes(task, filter, today))

/** A tag and how many of the tasks have it. */
export interface TagCount {
  name: string
  count: number
}

/** The tags on these tasks, with how many each is on, most used first; and how many have none. */
export const tagCounts = (tasks: readonly Task[], leaveOut?: string): { tags: TagCount[]; untagged: number } => {
  const counts: TagCount[] = []
  let untagged = 0
  for (const task of tasks) {
    const names = task.tags.filter((name) => leaveOut === undefined || !sameTag(name, leaveOut))
    if (task.tags.length === 0) untagged++
    for (const name of names) {
      const found = counts.find((each) => sameTag(each.name, name))
      if (found) found.count++
      else counts.push({ name, count: 1 })
    }
  }
  return { tags: counts.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)), untagged }
}
