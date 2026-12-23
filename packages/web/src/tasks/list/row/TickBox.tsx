import { Priority, TaskStatus } from "@taxa/shared/tasks/task"
import { useId, type CSSProperties } from "react"
import { STATUS_TEXT } from "@taxa/shared/tasks/task-text"
import { capitalised } from "../../../ui/capitalised.ts"
import styles from "./TickBox.module.css"
import { taskRowTestIds } from "./TaskRowTestIds.ts"

const RING: Record<Priority, string> = {
  [Priority.URGENT]: "var(--priority-urgent)",
  [Priority.HIGH]: "var(--priority-high)",
  [Priority.NORMAL]: "var(--border-strong)",
  [Priority.LOW]: "var(--priority-low)"
}

/** Statuses the circle draws: half filled for in progress, a pause for waiting. */
const STATUS_RING: Partial<Record<TaskStatus, string>> = {
  [TaskStatus.IN_PROGRESS]: "var(--status-in-progress)",
  [TaskStatus.WAITING]: "var(--status-waiting)"
}

const SPARKS = 8

interface TickBoxProps {
  checked: boolean
  /** Ticked just now, by you: the moment to celebrate. */
  celebrate: boolean
  priority: Priority
  /** Drawn in the circle, when it says more than open or done. */
  status: TaskStatus
  label: string
  /** Why it can't be ticked, when it can't: a repeating task's next, before it comes round. */
  notYet?: string | undefined
  onChange: () => void
  testId: string
}

/** A round tick box that fills, ticks and sparkles, and shows the task's status: ticking it completes the task. */
export const TickBox = ({ checked, celebrate, priority, status, label, notYet, onChange, testId }: TickBoxProps) => {
  const described = useId()
  const statusRing = STATUS_RING[status]
  const text = notYet ?? (status === TaskStatus.CANCELLED || statusRing ? capitalised(STATUS_TEXT[status]) : undefined)
  return (
    <span
      className={styles.tick}
      data-celebrate={celebrate && checked}
      data-status={statusRing && !checked ? status : undefined}
      title={text}
      style={{ "--ring": statusRing ?? RING[priority] } as CSSProperties}
    >
      <input
        type="checkbox"
        className={styles.input}
        checked={checked}
        disabled={notYet !== undefined}
        onChange={onChange}
        aria-label={label}
        aria-describedby={text ? described : undefined}
        data-testid={testId}
        data-track={testId}
      />
      <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden>
        <circle className={styles.ring} cx="12" cy="12" r="9.25" />
        <circle className={styles.fill} cx="12" cy="12" r="10.25" />
        <path className={styles.check} d="M7.6 12.4l3 3 5.9-6.3" pathLength={1} />
        <path className={styles.progress} d="M12 6.25a5.75 5.75 0 0 1 0 11.5z" />
        <path className={styles.pause} d="M9.6 8.6v6.8M14.4 8.6v6.8" />
      </svg>
      {text && (
        <span id={described} className={styles.status} data-testid={taskRowTestIds.status}>
          {text}
        </span>
      )}
      {celebrate && checked && (
        <span className={styles.sparks} aria-hidden>
          {Array.from({ length: SPARKS }, (_, index) => (
            <i key={index} style={{ "--angle": `${(360 / SPARKS) * index}deg` } as CSSProperties} />
          ))}
        </span>
      )}
    </span>
  )
}
