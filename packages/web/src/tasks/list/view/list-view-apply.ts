import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { Task } from "@taxa/shared/tasks/task"
import { filterTasks, wantsFinished } from "./list-filter.ts"
import { sortTasks } from "./list-sort.ts"
import type { ListView } from "./list-view.ts"

export interface ViewedTasks {
  /** What's still to do, filtered and sorted; with finished tasks asked for, they're here too. Undefined while fetched. */
  open: Task[] | undefined
  /** The finished tasks, filtered and sorted, for the section that keeps them out of the way. */
  finished: Task[]
}

/** A list's tasks as its view has them: filtered, then sorted. */
export const applyView = (
  open: readonly Task[] | undefined,
  finished: readonly Task[],
  view: ListView,
  today: IsoDate
): ViewedTasks => {
  const keptOpen = open && filterTasks(open, view.filter, today)
  const keptFinished = filterTasks(finished, view.filter, today)
  if (wantsFinished(view.filter))
    return { open: keptOpen && sortTasks([...keptOpen, ...keptFinished], view.sort), finished: [] }
  return { open: keptOpen && sortTasks(keptOpen, view.sort), finished: sortTasks(keptFinished, view.sort) }
}
