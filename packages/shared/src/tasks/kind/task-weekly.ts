import { ProblemType } from "../../api/problem.ts"
import { formatDay } from "../../dates/date-format.ts"
import type { IsoDate } from "../../dates/plain-date.ts"
import { occurrenceId } from "../../ids.ts"
import { Refusal, type OpContext } from "../../kinds/operation.ts"
import { nextForWeek, weekProgress } from "../history/weeks.ts"
import type { OccurrenceOutcome } from "../repeat.ts"
import type { OccurrenceDay } from "../task.ts"
import type { Recorded } from "./task-repeating.ts"
import { movedOn, type TaskOutcome } from "./task-state.ts"
import type { TaskState } from "./task-fields.ts"

/** A day of a task repeating some times a week, done or skipped, and what was recorded for it before. */
interface Run {
  date: IsoDate
  outcome: OccurrenceOutcome.DONE | OccurrenceOutcome.SKIPPED
  /** The day it was done or skipped. */
  on: IsoDate
  /** What was recorded for that day already, which this replaces. */
  recorded?: Recorded | undefined
}

/**
 * A day of a task repeating some times a week recorded, done or skipped, and
 * the task moved to the day it's next for: tomorrow once today's recorded,
 * next Monday once the week's met, or back to today if a correction makes it
 * short again. `recent` is what was recorded lately, before this.
 */
export const runRecorded = (
  state: TaskState,
  { date, outcome, on, recorded }: Run,
  recent: readonly OccurrenceDay[],
  { today, newId }: OpContext
): TaskOutcome => {
  const times = state.repeat?.times
  if (times === undefined) throw new Error("only a task repeating some times a week has runs")
  const now = [...recent.filter((day) => day.date !== date), { date, outcome }]
  const next = nextForWeek(weekProgress(times, now, today), today)
  const moved = next === state.scheduled ? { state, changes: {} } : movedOn(state, next)
  const logged = { id: occurrenceId(newId()), date, outcome, on, target: times }
  return {
    ...moved,
    changes: { ...moved.changes, occurrence: { ...(recorded && { from: { ...recorded, date } }), to: logged } }
  }
}

/**
 * A day of a task repeating some times a week recorded, or what was recorded
 * for it corrected, as `runRecorded` does it; asked again, it changes
 * nothing. Refused before it began.
 */
export const runSet = (
  state: TaskState,
  name: string,
  { date, outcome, on, recorded }: Omit<Run, "on"> & { on: IsoDate | undefined },
  recent: readonly OccurrenceDay[],
  context: OpContext
): TaskOutcome => {
  const { today } = context
  const starts = state.repeat?.starts
  if (starts !== undefined && date < starts)
    throw new Refusal(
      ProblemType.INVALID_REQUEST,
      `${name} repeats from ${formatDay(starts, today)}: there's no occurrence before then.`
    )
  const unchanged = recorded?.outcome === outcome && (on === undefined || on === recorded.on)
  if (unchanged) return { state, changes: {} }
  return runRecorded(state, { date, outcome, on: on ?? date, recorded }, recent, context)
}
