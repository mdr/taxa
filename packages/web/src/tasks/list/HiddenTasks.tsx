import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { Domain } from "@taxa/shared/domains/domain"
import type { Task } from "@taxa/shared/tasks/task"
import type { When } from "@taxa/shared/tasks/when"
import { ChevronDown, ChevronRight } from "lucide-react"
import styles from "./TaskListPage.module.css"
import { taskListPageTestIds } from "./TaskListPageTestIds.ts"
import { TaskRow } from "./row/TaskRow.tsx"

/** The tasks hidden until a day to come, tucked behind a line that says how many, soonest back first. */
export const HiddenTasks = ({
  tasks,
  open,
  onToggle,
  today,
  domains,
  listedBy,
  listedTag,
  onDelete
}: {
  tasks: readonly Task[]
  open: boolean
  onToggle: () => void
  today: IsoDate
  domains: readonly Domain[]
  /** The When and tag the list is made of, which its rows needn't say. */
  listedBy: When | undefined
  listedTag: string | undefined
  onDelete: (task: Task) => void
}) =>
  tasks.length > 0 && (
    <div className={styles.completed}>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        onClick={onToggle}
        data-testid={taskListPageTestIds.showHidden}
        data-track="TaskListPage.showHidden"
      >
        {open ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
        {tasks.length} hidden until later
      </button>
      {open && (
        <ul className={styles.tasks} data-testid={taskListPageTestIds.hidden}>
          {tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              today={today}
              domains={domains}
              listedBy={listedBy}
              listedTag={listedTag}
              onDelete={onDelete}
            />
          ))}
        </ul>
      )}
    </div>
  )
