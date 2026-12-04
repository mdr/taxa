import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { TaskStatus } from "@taxa/shared/tasks/task"
import type { UseQueryResult } from "@tanstack/react-query"
import type { Task } from "@taxa/shared/tasks/task"
import { useTasks } from "../../task-queries.ts"
import { listSearch, type ListSearchResult } from "../list-search.ts"
import type { TickedTasks } from "../list-session-service.ts"
import { listQuery, ListType, type TaskList } from "../task-list.ts"
import { withTicked } from "../with-ticked.ts"
import { type TagCount, tagCounts, wantsFinished } from "./list-filter.ts"
import { groupTasks, type TaskGroup } from "./list-group.ts"
import { applyView } from "./list-view-apply.ts"
import { GroupKey, isFiltering, type ListView } from "./list-view.ts"
import { useListView } from "./use-list-view.ts"
import type { TaskId } from "@taxa/shared/ids"

export interface ViewedList {
  view: ListView
  changeView: (view: ListView) => void
  /** The address's search, for what changes when the view does. */
  viewSearch: string
  tasks: UseQueryResult<Task[]>
  found: ListSearchResult
  /** The tasks under headings, if the view groups them. */
  groups: TaskGroup[] | undefined
  /** The tasks still to do, in the order they're shown, groups flattened. */
  inOrder: Task[]
  tagsHere: { tags: TagCount[]; untagged: number }
  filtering: boolean
  /** Every task fetched, open or finished, to tell which a search finds are elsewhere. */
  inList: Task[]
}

/** A list's tasks as its view in the address has them: fetched, filtered, sorted, searched and grouped. */
export const useViewedTasks = (
  list: TaskList,
  shown: {
    /** Whether tasks live in the list, so finished ones are always fetched. */
    home: boolean
    ticked: TickedTasks
    lastShown: readonly TaskId[]
    search: string
    showCompleted: boolean
    today: IsoDate
  }
): ViewedList => {
  const { view, change: changeView, search: viewSearch } = useListView(list)
  const query = listQuery(list)
  const tasks = useTasks(query)
  // Finished: done or cancelled, out of the way until asked for, or asked for by the filter.
  const completed = useTasks(
    { ...query, status: `${TaskStatus.DONE},${TaskStatus.CANCELLED}` },
    shown.home || wantsFinished(view.filter)
  )
  const everyOpen = tasks.data ? withTicked(tasks.data, shown.ticked, shown.lastShown) : undefined
  const viewed = applyView(
    everyOpen,
    (completed.data ?? []).filter(({ id }) => shown.ticked[id] === undefined),
    view,
    shown.today
  )
  const found = listSearch(viewed.open, viewed.finished, shown.search, shown.showCompleted)
  // Deadlines is grouped by due date, but not when searched.
  const groupKey = shown.search && view.group === GroupKey.DUE ? GroupKey.NONE : view.group
  const groups = found.open && groupKey !== GroupKey.NONE ? groupTasks(found.open, groupKey, shown.today) : undefined
  return {
    view,
    changeView,
    viewSearch,
    tasks,
    found,
    groups,
    inOrder: groups ? groups.flatMap((group) => group.tasks) : (found.open ?? []),
    tagsHere: tagCounts(everyOpen ?? [], list.type === ListType.TAG ? list.name : undefined),
    filtering: isFiltering(view.filter),
    inList: [...(tasks.data ?? []), ...(completed.data ?? [])]
  }
}
