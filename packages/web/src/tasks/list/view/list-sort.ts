import { compareTasks } from "@taxa/shared/tasks/task-order"
import type { Task } from "@taxa/shared/tasks/task"
import { SortKey } from "./list-view.ts"

const byDue = (a: Task, b: Task): number => {
  if (a.due === b.due) return 0
  if (a.due === undefined) return 1
  if (b.due === undefined) return -1
  return a.due < b.due ? -1 : 1
}

const COMPARERS: Record<SortKey, ((a: Task, b: Task) => number) | undefined> = {
  // As they come, which the server already has in the default order, and ticked tasks keep their places in.
  [SortKey.DEFAULT]: undefined,
  [SortKey.DUE]: (a, b) => byDue(a, b) || compareTasks(a, b),
  [SortKey.TITLE]: (a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" }) || compareTasks(a, b),
  [SortKey.REF]: (a, b) => a.ref.localeCompare(b.ref, "en", { numeric: true }),
  [SortKey.UPDATED]: (a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : compareTasks(a, b))
}

/** The tasks in the order asked for; the default leaves them as they are. */
export const sortTasks = (tasks: readonly Task[], sort: SortKey): Task[] => {
  const compare = COMPARERS[sort]
  return compare ? [...tasks].sort(compare) : [...tasks]
}
