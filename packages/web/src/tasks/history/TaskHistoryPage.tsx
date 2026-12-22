import { repeatText } from "@taxa/shared/tasks/repeat"
import { ChevronRight } from "lucide-react"
import { Link, useLocation } from "wouter"
import { problemMessage } from "../../api/problem-message.ts"
import { ShortcutGroup, ShortcutScope, useShortcuts } from "../../shortcuts/shortcut-service.ts"
import { useUndo } from "../../undo/undo-service.ts"
import { useTask } from "../task-queries.ts"
import { HistoryOverview } from "./HistoryOverview.tsx"
import styles from "./TaskHistoryPage.module.css"
import { taskHistoryPageTestIds } from "./TaskHistoryPageTestIds.ts"

/** All of a repeating task's history, from "Show all history" on its page. */
export const TaskHistoryPage = ({ taskRef }: { taskRef: string }) => {
  const query = useTask(taskRef)
  const [, navigate] = useLocation()
  const { undo } = useUndo()
  const taskPath = `/tasks/${query.data?.ref ?? taskRef}`
  useShortcuts(ShortcutScope.PAGE, [
    { keys: ["Escape"], description: "Back to the task", group: ShortcutGroup.GO, run: () => navigate(taskPath) },
    { keys: ["mod+z"], description: "Undo the last change", group: ShortcutGroup.GENERAL, run: () => void undo() }
  ])
  if (query.isPending) return undefined
  if (query.isError) {
    return (
      <p className={styles.problem} role="alert" data-testid={taskHistoryPageTestIds.error}>
        {problemMessage(query.error)}
      </p>
    )
  }
  const task = query.data
  return (
    <article className={styles.page} aria-labelledby="task-history-heading">
      <nav className={styles.crumbs} aria-label="Breadcrumb">
        <Link href={taskPath} className={styles.crumb} data-testid={taskHistoryPageTestIds.task}>
          <span className={styles.ref}>{task.ref}</span> {task.title}
        </Link>
        <ChevronRight size={14} className={styles.separator} aria-hidden />
        <span>History</span>
      </nav>
      <div>
        <h1 id="task-history-heading" className={styles.title}>
          History
        </h1>
        <p className={styles.rule}>{task.repeat ? repeatText(task.repeat) : "It doesn't repeat any more"}</p>
      </div>
      <HistoryOverview task={task} repeat={task.repeat} />
    </article>
  )
}
