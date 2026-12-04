import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { Domain } from "@taxa/shared/domains/domain"
import type { Task } from "@taxa/shared/tasks/task"
import { ChevronDown, ChevronRight } from "lucide-react"
import styles from "./TaskListPage.module.css"
import { taskListPageTestIds } from "./TaskListPageTestIds.ts"
import { TaskRow } from "./row/TaskRow.tsx"

/** The done and cancelled tasks, behind a button that says how many. */
export const FinishedTasks = ({
  tasks,
  open,
  onToggle,
  today,
  domains,
  onFile,
  onDelete
}: {
  tasks: readonly Task[]
  open: boolean
  onToggle: () => void
  today: IsoDate
  domains: readonly Domain[]
  onFile: ((task: Task) => void) | undefined
  onDelete: (task: Task) => void
}) =>
  tasks.length > 0 && (
    <div className={styles.completed}>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        onClick={onToggle}
        data-testid={taskListPageTestIds.showCompleted}
        data-track="TaskListPage.showCompleted"
      >
        {open ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
        {tasks.length} finished
      </button>
      {open && (
        <ul className={styles.tasks} data-testid={taskListPageTestIds.completed}>
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} today={today} domains={domains} onFile={onFile} onDelete={onDelete} />
          ))}
        </ul>
      )}
    </div>
  )
