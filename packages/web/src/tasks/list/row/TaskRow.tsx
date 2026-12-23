import { formatDay, formatNearDay } from "@taxa/shared/dates/date-format"
import { RowTags } from "./RowTags.tsx"
import { sameTag } from "@taxa/shared/tasks/tags"
import type { Domain } from "@taxa/shared/domains/domain"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { Priority, TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { PRIORITY_TEXT } from "@taxa/shared/tasks/task-text"
import { CalendarClock, Eye, EyeOff, ListChecks } from "lucide-react"
import { checklistProgress, progressText } from "@taxa/shared/tasks/checklist"
import { useEffect, useRef } from "react"
import { Link } from "wouter"
import styles from "./TaskRow.module.css"
import { taskRowTestIds } from "./TaskRowTestIds.ts"
import { TickBox } from "./TickBox.tsx"
import { PriorityIcon } from "../../PriorityIcon.tsx"
import { capitalised } from "../../../ui/capitalised.ts"
import {
  useCelebrated,
  useHighlighted,
  useListSession,
  useRenaming,
  useShownDone,
  useTickable
} from "../list-session-service.ts"
import { TaskChangeType, useTaskChanges, useTaskProblem } from "../../changes/task-changes-service.ts"
import { RowTitleField } from "./RowTitleField.tsx"
import { FileButton } from "../../filing/FileButton.tsx"
import { TaskRowMenu } from "./TaskRowMenu.tsx"
import type { When } from "@taxa/shared/tasks/when"
import { WhenTag } from "../../when/WhenTag.tsx"
import { countdown } from "../../../deadlines/deadlines.ts"
import { SelectBox } from "../../select/SelectBox.tsx"
import { backFromHiding, hiddenUntilLater } from "../../hiding.ts"
import { useSelected, useSelecting, useSelection } from "../../select/selection-service.ts"

/** The quiet line under the title: why a task is waiting, in full, or that it was cancelled. */
const noteOf = (task: Task): string | undefined => {
  if (task.status === TaskStatus.WAITING) return task.waitingOn
  if (task.status === TaskStatus.CANCELLED) return "Cancelled"
  return undefined
}

const dueClass = (due: IsoDate, today: IsoDate): string | undefined =>
  due < today ? styles.overdue : due === today ? styles.dueToday : styles.meta

/** Hidden until a day to come, and which; or back from hiding, asking on Today whether to take it up. */
const Hiding = ({ task, today }: { task: Task; today: IsoDate }) => {
  if (task.start !== undefined && hiddenUntilLater(task, today))
    return (
      <span className={styles.meta} data-testid={taskRowTestIds.hiding}>
        <EyeOff size={14} aria-hidden />
        Hidden until {formatDay(task.start, today)}
      </span>
    )
  if (backFromHiding(task, today))
    return (
      <span className={styles.meta} data-testid={taskRowTestIds.hiding}>
        <Eye size={14} aria-hidden />
        Back from hiding
      </span>
    )
  return undefined
}

/** Why a repeating task's next can't be ticked yet: done or not for now, and when it comes round. */
const notYetText = (task: Task, done: boolean, today: IsoDate): string => {
  const next = formatNearDay(task.scheduled ?? today, today)
  return done ? `Done for now: next ${next}` : `Comes round ${next}`
}

export const TaskRow = ({
  task,
  today,
  domains,
  onFile,
  listedBy,
  listedTag,
  countdown: withCountdown,
  onDelete
}: {
  task: Task
  today: IsoDate
  /** Where it can be moved to, from its menu. */
  domains: readonly Domain[]
  /** In the Inbox: files it, sorted out, from its own button. */
  onFile?: (task: Task) => void
  /** The When the list is made of, which its rows needn't say. */
  listedBy?: When
  /** The tag the list is made of, which its rows needn't show. */
  listedTag?: string
  /** Says how long until it's due, or how late it is, as the Deadlines list does. */
  countdown?: boolean
  /** Deletes it from its menu, with a chance to undo it. */
  onDelete: (task: Task) => void
}) => {
  const { toggle, highlight, rememberOpened, rename } = useListSession()
  const { change } = useTaskChanges()
  const highlighted = useHighlighted(task.id)
  const renaming = useRenaming(task.id)
  const row = useRef<HTMLLIElement>(null)
  const wasRenaming = useRef(false)
  // Renamed, the keyboard goes back to the row.
  useEffect(() => {
    if (wasRenaming.current && !renaming && highlighted) row.current?.querySelector("a")?.focus()
    wasRenaming.current = renaming
  }, [renaming, highlighted])
  // The highlight is the keyboard's focus, so Enter opens the task and screen readers follow it.
  useEffect(() => {
    if (highlighted && !row.current?.contains(document.activeElement)) row.current?.querySelector("a")?.focus()
  }, [highlighted])
  // Clicking or tabbing into the row highlights it too; leaving it lets go.
  useEffect(() => {
    const element = row.current
    if (!element) return undefined
    const entered = (): void => highlight(task.id)
    const left = (event: FocusEvent): void => {
      if (!(event.relatedTarget instanceof Node && element.contains(event.relatedTarget))) highlight(undefined)
    }
    element.addEventListener("focusin", entered)
    element.addEventListener("focusout", left)
    return () => {
      element.removeEventListener("focusin", entered)
      element.removeEventListener("focusout", left)
    }
  }, [highlight, task.id])
  const selection = useSelection()
  const selecting = useSelecting()
  const selected = useSelected(task.id)
  /** Shift chooses the tasks between the last one chosen and this, as in a mail app. */
  const choose = (shift: boolean): void => (shift ? selection.extend(task.id) : selection.toggle(task.id))
  const problem = useTaskProblem(task.id)
  const done = useShownDone(task)
  const tickable = useTickable(task)
  const celebrate = useCelebrated(task.id)
  const shownTags = task.tags.filter((name) => listedTag === undefined || !sameTag(name, listedTag))
  const note = noteOf(task)
  return (
    <li
      ref={row}
      className={styles.row}
      data-done={done}
      data-cancelled={task.status === TaskStatus.CANCELLED}
      data-hidden={hiddenUntilLater(task, today)}
      data-celebrate={done && celebrate}
      data-highlighted={highlighted}
      data-selected={selecting && selected}
      data-testid={taskRowTestIds.row}
      data-motion-id={task.id}
    >
      {selecting ? (
        <SelectBox
          checked={selected}
          label={`Select: ${task.title}`}
          onChange={choose}
          testId={taskRowTestIds.select}
        />
      ) : (
        <TickBox
          checked={done}
          celebrate={celebrate}
          priority={task.priority}
          status={task.status}
          label={`Done: ${task.title}`}
          notYet={tickable ? undefined : notYetText(task, done, today)}
          onChange={() => void toggle(task)}
          testId={taskRowTestIds.done}
        />
      )}
      <span className={styles.ref} data-testid={taskRowTestIds.ref}>
        {task.ref}
      </span>
      <div className={styles.main}>
        {renaming ? (
          <RowTitleField
            title={task.title}
            onRename={(title) => void change(task, { type: TaskChangeType.UPDATE, request: { set: { title } } })}
            onDone={() => rename(undefined)}
          />
        ) : (
          <Link
            href={`/tasks/${task.ref}`}
            className={styles.title}
            // Before the link's own click, which ignores shift: selecting, a click chooses it; shift-click starts selecting.
            // ⌘-click still opens it in a new tab.
            onClickCapture={(event) => {
              if (!(selecting || event.shiftKey) || event.metaKey || event.ctrlKey) return
              event.preventDefault()
              event.stopPropagation()
              choose(event.shiftKey && selecting)
            }}
            onClick={() => rememberOpened(task)}
            data-testid={taskRowTestIds.title}
          >
            {task.title}
          </Link>
        )}
        <RowTags names={shownTags} className={styles.tags} testId={taskRowTestIds.tags} />
        {task.priority !== Priority.NORMAL && (
          <span className={styles.priority} data-testid={taskRowTestIds.priority}>
            <PriorityIcon priority={task.priority} size={13} />
            {capitalised(PRIORITY_TEXT[task.priority])}
          </span>
        )}
        {note && (
          <span className={styles.note} data-testid={taskRowTestIds.note}>
            {note}
          </span>
        )}
      </div>
      <span className={styles.aside} data-testid={taskRowTestIds.highlights}>
        <span className={styles.refInline} data-testid={taskRowTestIds.refInline}>
          {task.ref}
        </span>
        {task.checklist.length > 0 && (
          <span className={styles.checklist} title="Checklist" data-testid={taskRowTestIds.checklist}>
            <ListChecks size={14} aria-hidden />
            {progressText(checklistProgress(task.checklist))}
          </span>
        )}
        <span className={styles.when} data-testid={taskRowTestIds.when}>
          <WhenTag
            task={task}
            today={today}
            listedBy={listedBy}
            className={styles.meta}
            repeatTestId={taskRowTestIds.repeat}
          />
          {task.due && (
            <span className={dueClass(task.due, today)} data-testid={taskRowTestIds.due}>
              <CalendarClock size={14} aria-hidden />
              Due {formatDay(task.due, today)}
              {withCountdown && <span className={styles.countdown}> · {countdown(task.due, today)}</span>}
            </span>
          )}
          <Hiding task={task} today={today} />
        </span>
        <RowTags names={shownTags} className={styles.tagsInline} testId={taskRowTestIds.tagsInline} />
      </span>
      <span className={styles.actions}>
        {onFile && task.inbox && !selecting && (
          <FileButton task={task} testId={taskRowTestIds.file} track="TaskRow.file" onFile={() => onFile(task)} />
        )}
        {!selecting && (
          <span className={styles.menu}>
            <TaskRowMenu task={task} today={today} domains={domains} onDelete={() => onDelete(task)} />
          </span>
        )}
      </span>
      {problem && (
        <span className={styles.problem} role="alert" data-testid={taskRowTestIds.problem}>
          {problem}
        </span>
      )}
    </li>
  )
}
