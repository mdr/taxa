import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { Domain } from "@taxa/shared/domains/domain"
import type { Task } from "@taxa/shared/tasks/task"
import type { When } from "@taxa/shared/tasks/when"
import { TaskRow } from "../row/TaskRow.tsx"
import type { TaskGroup } from "./list-group.ts"
import { groupedTasksTestIds } from "./GroupedTasksTestIds.ts"
import styles from "./GroupedTasks.module.css"

/** A list's tasks under headings, as Deadlines has them under when they're due. */
export const GroupedTasks = ({
  groups,
  today,
  domains,
  listedBy,
  listedTag,
  countdown,
  onFile,
  onDelete
}: {
  groups: readonly TaskGroup[]
  today: IsoDate
  domains: readonly Domain[]
  listedBy: When | undefined
  listedTag: string | undefined
  /** Says how long until each is due, or how late it is. */
  countdown: boolean
  onFile: ((task: Task) => void) | undefined
  onDelete: (task: Task) => void
}) =>
  groups.map((group) => (
    <section key={group.name} data-testid={groupedTasksTestIds.group} data-group={group.name}>
      <h2 className={group.overdue ? styles.overdue : styles.name}>{group.name}</h2>
      <ul className={styles.tasks}>
        {group.tasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            today={today}
            domains={domains}
            onFile={onFile}
            listedBy={listedBy}
            listedTag={listedTag}
            countdown={countdown}
            onDelete={onDelete}
          />
        ))}
      </ul>
    </section>
  ))
