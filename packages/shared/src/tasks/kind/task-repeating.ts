import { z } from "zod"
import { ProblemType } from "../../api/problem.ts"
import { formatDay } from "../../dates/date-format.ts"
import { IsoDateSchema, type IsoDate } from "../../dates/plain-date.ts"
import { occurrenceId, OccurrenceIdSchema } from "../../ids.ts"
import { Refusal, type OpContext } from "../../kinds/operation.ts"
import {
  caughtUp,
  firstOccurrence,
  nextOccurrence,
  OccurrenceOutcome,
  repeatOf,
  type RepeatRequest
} from "../repeat.ts"
import { TaskStatus } from "../task.ts"
import { changesAcross, movedOn, type TaskOutcome } from "./task-state.ts"
import type { TaskState } from "./task-fields.ts"

const FINISHED: ReadonlySet<TaskStatus> = new Set([TaskStatus.DONE, TaskStatus.CANCELLED])

/**
 * A task as an edit leaves it, made to repeat as asked: a repeating task
 * always has a day it's next for, the first it comes round from today if it
 * had none, and that date beats a horizon. Clearing that day is refused.
 */
export const repeating = (
  before: TaskState,
  after: TaskState,
  request: RepeatRequest | undefined,
  today: IsoDate
): TaskState => {
  const repeat = request ? repeatOf(request, after.scheduled ?? today) : after.repeat
  if (!repeat) return after
  if (FINISHED.has(after.status))
    throw new Refusal(ProblemType.INVALID_REQUEST, "A finished task can't repeat: reopen it first.")
  if (after.scheduled === undefined && before.repeat && before.scheduled !== undefined)
    throw new Refusal(
      ProblemType.INVALID_REQUEST,
      "A repeating task always has a day it's next for: move it to another day, or stop it repeating."
    )
  return {
    ...after,
    repeat,
    scheduled: after.scheduled ?? firstOccurrence(repeat, today),
    horizon: undefined
  }
}

/** Refuses to cancel a repeating task, which would only skip a day of it. */
export const refuseCancelling = (state: TaskState, name: string): void => {
  if (state.repeat)
    throw new Refusal(
      ProblemType.INVALID_REQUEST,
      `${name} repeats: skip this one (taxa skip ${name}), or stop it repeating (--clear repeat) before cancelling it.`
    )
}

/** An occurrence as the activity log keeps it, so the server can store it and undo can find it again. */
export const LoggedOccurrenceSchema = z.object({
  id: OccurrenceIdSchema,
  date: IsoDateSchema,
  outcome: z.enum(OccurrenceOutcome),
  on: IsoDateSchema
})

type LoggedOccurrence = z.infer<typeof LoggedOccurrenceSchema>

/** A missed day as the log keeps it. */
export const LoggedMissedSchema = z.object({ id: OccurrenceIdSchema, date: IsoDateSchema })

type LoggedMissed = z.infer<typeof LoggedMissedSchema>

export interface Recording {
  outcome: OccurrenceOutcome.DONE | OccurrenceOutcome.SKIPPED
  /** The date it's for: refused unless it's the task's scheduled date. */
  date?: IsoDate | undefined
}

/**
 * Does or skips a repeating task's occurrence, for the date the task's at,
 * and moves the task on to its next; the occurrence is logged beside the
 * fields, for the server to record. Refused if the task doesn't repeat, or
 * has moved on from the date asked for. `asSeen` is the task before missed
 * days were caught up in the same change: as whoever asked saw it.
 */
export const occurrenceRecorded = (
  state: TaskState,
  asSeen: TaskState,
  name: string,
  { outcome, date }: Recording,
  { today, newId }: OpContext
): TaskOutcome => {
  const { repeat, scheduled } = state
  if (!repeat || scheduled === undefined) throw new Refusal(ProblemType.INVALID_REQUEST, `${name} doesn't repeat.`)
  if (date !== undefined && date !== scheduled && date !== asSeen.scheduled)
    throw new Refusal(
      ProblemType.VERSION_CONFLICT,
      `${name} has moved on to ${formatDay(scheduled, today)}: ${formatDay(date, today)}'s has been done or skipped already.`
    )
  const moved = movedOn(state, nextOccurrence(repeat, { scheduled, today, outcome }))
  const logged: LoggedOccurrence = { id: occurrenceId(newId()), date: scheduled, outcome, on: today }
  return { ...moved, changes: { ...moved.changes, occurrence: { to: logged } } }
}

/**
 * A repeating task that skips missed days, caught up as of today: each day
 * it came round and went by logged as missed, and the task moved on.
 * Undefined if there's nothing to catch up, or it's in progress or waiting.
 */
const missedCaughtUp = (state: TaskState, { today, newId }: OpContext): TaskOutcome | undefined => {
  const { repeat, scheduled } = state
  if (!repeat || scheduled === undefined || state.status !== TaskStatus.OPEN) return undefined
  const caught = caughtUp(repeat, scheduled, today)
  if (!caught) return undefined
  const missed: LoggedMissed[] = caught.missed.map((date) => ({ id: occurrenceId(newId()), date }))
  const moved = movedOn(state, caught.next)
  return { ...moved, changes: { ...moved.changes, missed: { to: missed } } }
}

/** A change to a task, with any missed days caught up first, as one change: so do edits, not undo. */
export const catchingUp = (
  state: TaskState,
  context: OpContext,
  change: (caughtUp: TaskState) => TaskOutcome
): TaskOutcome => {
  const caught = missedCaughtUp(state, context)
  if (!caught) return change(state)
  const applied = change(caught.state)
  return { ...applied, changes: changesAcross(state, caught, applied) }
}
