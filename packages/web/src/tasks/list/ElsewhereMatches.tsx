import type { Domain } from "@taxa/shared/domains/domain"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { Task } from "@taxa/shared/tasks/task"
import { ChevronDown, ChevronRight } from "lucide-react"
import { useState } from "react"
import styles from "./TaskListPage.module.css"
import { taskListPageTestIds } from "./TaskListPageTestIds.ts"
import { TaskRow } from "./row/TaskRow.tsx"
import { appAnalytics } from "../../telemetry/app-telemetry.ts"
import { ANALYTICS_CODES } from "../../telemetry/codes.ts"
import { useFoundTasks } from "../task-queries.ts"
import { foundElsewhere } from "./list-search.ts"
import { searchEverywhere } from "./task-list.ts"

/**
 * What a search finds beyond the list, folded away until asked for: in the Inbox or other lists, not
 * started yet, or finished.
 */
export const ElsewhereMatches = ({
  search,
  inList,
  today,
  domains,
  onDelete
}: {
  /** As typed. */
  search: string
  /** All the list has, shown or not. */
  inList: readonly Task[]
  today: IsoDate
  domains: readonly Domain[]
  onDelete: (task: Task) => void
}) => {
  const [open, setOpen] = useState(false)
  const typed = search.trim()
  const everywhere = useFoundTasks(searchEverywhere(typed), typed !== "")
  const tasks = typed === "" ? [] : foundElsewhere(everywhere.data, inList)
  if (tasks.length === 0) return undefined
  return (
    <div className={styles.completed}>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        onClick={() => {
          if (!open) appAnalytics.track(ANALYTICS_CODES.list.elsewhereShown, "showed matches beyond the list")
          setOpen(!open)
        }}
        data-testid={taskListPageTestIds.showElsewhere}
        data-track="TaskListPage.showElsewhere"
      >
        {open ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
        {tasks.length} more {tasks.length === 1 ? "match" : "matches"} elsewhere
      </button>
      {open && (
        <ul className={styles.tasks} data-testid={taskListPageTestIds.elsewhere}>
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} today={today} domains={domains} onDelete={onDelete} />
          ))}
        </ul>
      )}
    </div>
  )
}
