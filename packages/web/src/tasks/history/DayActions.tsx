import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { OccurrenceOutcome } from "@taxa/shared/tasks/repeat"
import type { Task } from "@taxa/shared/tasks/task"
import { Check, SkipForward } from "lucide-react"
import { TaskChangeType, useTaskChanges, useTaskProblem } from "../changes/task-changes-service.ts"
import { DayMark } from "./history-layout.ts"
import styles from "./DayActions.module.css"
import { dayActionsTestIds } from "./DayActionsTestIds.ts"

type Outcome = OccurrenceOutcome.DONE | OccurrenceOutcome.SKIPPED

/** Marks a day it came round done or skipped: one gone by, recorded or corrected, or today's. */
export const DayActions = ({ task, date, mark }: { task: Task; date: IsoDate; mark: DayMark }) => {
  const { change } = useTaskChanges()
  const problem = useTaskProblem(task.id)
  const set = (outcome: Outcome): void => {
    void change(task, { type: TaskChangeType.SET_OCCURRENCE, date, request: { outcome } })
  }
  return (
    <div className={styles.actions}>
      {mark !== DayMark.DONE && (
        <button
          type="button"
          className={styles.primary}
          onClick={() => set(OccurrenceOutcome.DONE)}
          data-testid={dayActionsTestIds.done}
          data-track="DayActions.done"
        >
          <Check size={15} aria-hidden /> Mark done
        </button>
      )}
      {mark !== DayMark.SKIPPED && (
        <button
          type="button"
          className={styles.secondary}
          onClick={() => set(OccurrenceOutcome.SKIPPED)}
          data-testid={dayActionsTestIds.skip}
          data-track="DayActions.skip"
        >
          <SkipForward size={15} aria-hidden /> Mark skipped
        </button>
      )}
      {problem && (
        <p className={styles.problem} role="alert">
          {problem}
        </p>
      )}
    </div>
  )
}
