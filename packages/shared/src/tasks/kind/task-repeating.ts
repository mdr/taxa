import { z } from "zod"
import { ProblemType } from "../../api/problem.ts"
import { formatDay } from "../../dates/date-format.ts"
import { IsoDateSchema, type IsoDate } from "../../dates/plain-date.ts"
import { occurrenceId, OccurrenceIdSchema, type OccurrenceId } from "../../ids.ts"
import { Refusal, type OpContext } from "../../kinds/operation.ts"
import {
  caughtUp,
  comesRoundLater,
  firstOccurrence,
  isOccurrenceDay,
  nextOccurrence,
  OccurrenceOutcome,
  RepeatFrom,
  repeatOf,
  type Repeat,
  type RepeatRequest
} from "../repeat.ts"
import { TaskStatus, type OccurrenceDay } from "../task.ts"
import { changesAcross, movedOn, type TaskOutcome } from "./task-state.ts"
import { runRecorded, runSet } from "./task-weekly.ts"
import { nextForWeek, weekProgress } from "../history/weeks.ts"
import type { TaskState } from "./task-fields.ts"

const FINISHED: ReadonlySet<TaskStatus> = new Set([TaskStatus.DONE, TaskStatus.CANCELLED])

/**
 * A task as an edit leaves it, made to repeat as asked: a repeating task
 * always has a day it's next for, the first it comes round from today if it
 * had none, and that date beats a horizon. Clearing that day is refused.
 * Made to repeat some times a week, or a different number of times, it's for
 * the day its week as it stands says, counting `recent`, unless the edit
 * moves it too.
 */
export const repeating = (
  before: TaskState,
  after: TaskState,
  request: RepeatRequest | undefined,
  today: IsoDate,
  recent: readonly OccurrenceDay[] = []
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
  const { times } = repeat
  const recounted = times !== undefined && times !== before.repeat?.times && after.scheduled === before.scheduled
  const scheduled = recounted
    ? nextForWeek(weekProgress(times, recent, today), today)
    : (after.scheduled ?? firstOccurrence(repeat, today))
  return { ...after, repeat, scheduled, horizon: undefined }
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
  on: IsoDateSchema,
  /** Repeating some times a week: how many that week asked for. */
  target: z.number().int().optional()
})

type LoggedOccurrence = z.infer<typeof LoggedOccurrenceSchema>

/** A missed day as the log keeps it. */
export const LoggedMissedSchema = z.object({ id: OccurrenceIdSchema, date: IsoDateSchema })

type LoggedMissed = z.infer<typeof LoggedMissedSchema>

export interface Recording {
  outcome: OccurrenceOutcome.DONE | OccurrenceOutcome.SKIPPED
  /** The date it's for: refused unless it's the task's scheduled date. */
  date?: IsoDate | undefined
  /** The day it was done or skipped; by default, today. */
  on?: IsoDate | undefined
}

/** The task moved on past an occurrence done or skipped `on` a day, with it logged. */
const recordedAndMovedOn = (
  state: TaskState,
  { outcome, on }: { outcome: Recording["outcome"]; on: IsoDate },
  { today, newId }: OpContext
): TaskOutcome => {
  const { repeat, scheduled } = state
  if (!repeat || scheduled === undefined) throw new Error("only a repeating task moves on")
  // From completion, the next is counted from the day it was done.
  const counted = repeat.from === RepeatFrom.COMPLETION ? on : today
  const moved = movedOn(state, nextOccurrence(repeat, { scheduled, today: counted, outcome }))
  const logged: LoggedOccurrence = { id: occurrenceId(newId()), date: scheduled, outcome, on }
  return { ...moved, changes: { ...moved.changes, occurrence: { to: logged } } }
}

/**
 * Does or skips a repeating task's occurrence, for the date the task's at,
 * and moves the task on to its next; the occurrence is logged beside the
 * fields, for the server to record. Refused if the task doesn't repeat, has
 * moved on from the date asked for, or its date hasn't come yet. `asSeen` is the task before missed
 * days were caught up in the same change: as whoever asked saw it. Repeating
 * some times a week, it's recorded for today, whatever day it's at: `recent`
 * is what's been recorded lately, to count the week's.
 */
export const occurrenceRecorded = (
  state: TaskState,
  asSeen: TaskState,
  name: string,
  { outcome, date, on }: Recording,
  recent: readonly OccurrenceDay[],
  context: OpContext
): TaskOutcome => {
  const { today } = context
  const { repeat, scheduled } = state
  if (!repeat || scheduled === undefined) throw new Refusal(ProblemType.INVALID_REQUEST, `${name} doesn't repeat.`)
  if (date !== undefined && date !== scheduled && date !== asSeen.scheduled)
    throw new Refusal(
      ProblemType.VERSION_CONFLICT,
      `${name} has moved on to ${formatDay(scheduled, today)}: ${formatDay(date, today)}'s has been done or skipped already.`
    )
  if (repeat.times !== undefined) {
    if (comesRoundLater({ ...state, recentOccurrences: recent }, today))
      throw new Refusal(
        ProblemType.INVALID_REQUEST,
        `${name} has been done or skipped today already: once a day counts. It's next for ${formatDay(scheduled, today)}.`
      )
    return runRecorded(state, { date: today, outcome, on: on ?? today }, recent, context)
  }
  if (comesRoundLater(state, today))
    throw new Refusal(
      ProblemType.INVALID_REQUEST,
      `${name} is next for ${formatDay(scheduled, today)}, which hasn't come round yet: do it on the day.`
    )
  return recordedAndMovedOn(state, { outcome, on: on ?? today }, context)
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

/** An occurrence recorded for a date already, which setting it again replaces. */
export interface Recorded {
  id: OccurrenceId
  outcome: OccurrenceOutcome
  on: IsoDate
}

export interface Setting {
  /** The date it's for. */
  date: IsoDate
  outcome: Recording["outcome"]
  /** The day it was done or skipped; by default, the date it's for. */
  on?: IsoDate | undefined
  /** What's recorded for that date already, if anything. */
  recorded: Recorded | undefined
}

/** `on` with what's refused about it: a day to come. */
const checkedOn = (on: IsoDate | undefined, { today }: OpContext): IsoDate | undefined => {
  if (on !== undefined && on > today)
    throw new Refusal(
      ProblemType.INVALID_REQUEST,
      `${formatDay(on, today)} hasn't come yet: it can't have been done then.`
    )
  return on
}

/** Refuses a date with nothing recorded that can't have one: after the one it's at, before it starts, or not a day it comes round. */
const refuseNewDay = (
  repeat: Repeat,
  name: string,
  { date, scheduled }: { date: IsoDate; scheduled: IsoDate },
  today: IsoDate
): void => {
  if (date > scheduled)
    throw new Refusal(
      ProblemType.INVALID_REQUEST,
      `${name} is still at ${formatDay(scheduled, today)}: do or skip that one first.`
    )
  if (date < repeat.starts)
    throw new Refusal(
      ProblemType.INVALID_REQUEST,
      `${name} repeats from ${formatDay(repeat.starts, today)}: there's no occurrence before then.`
    )
  if (!isOccurrenceDay(repeat, date))
    throw new Refusal(ProblemType.INVALID_REQUEST, `${name} doesn't come round on ${formatDay(date, today)}.`)
}

/**
 * Does or skips a repeating task's occurrence for a date. The date it's at
 * is done as `occurrenceRecorded` does it, and moves it on. A date gone by
 * is recorded, or what was recorded for it corrected (a day missed, done
 * after all), and the task stays where it is; asked again, it changes
 * nothing. Missed days are caught up first, in the same change, so a day
 * missed but not yet recorded is recorded as asked instead. Refused for a
 * day to come, a day it doesn't come round, one before it starts, or one
 * after the one it's still at. Repeating some times a week, any day from
 * its start can be recorded, and the task moves to the day it's next for,
 * counting `recent`, what's been recorded lately.
 */
export const occurrenceSet = (
  state: TaskState,
  name: string,
  { date, outcome, on: asked, recorded }: Setting,
  recent: readonly OccurrenceDay[],
  context: OpContext
): TaskOutcome => {
  const { today, newId } = context
  const { repeat } = state
  if (!repeat || state.scheduled === undefined)
    throw new Refusal(ProblemType.INVALID_REQUEST, `${name} doesn't repeat.`)
  if (date > today)
    throw new Refusal(ProblemType.INVALID_REQUEST, `${formatDay(date, today)} hasn't come round yet: do it on the day.`)
  const on = checkedOn(asked, context)
  if (repeat.times !== undefined) return runSet(state, name, { date, outcome, on, recorded }, recent, context)
  const caught = missedCaughtUp(state, context)
  const current = caught?.state ?? state
  const scheduled = current.scheduled ?? state.scheduled
  if (date === scheduled && !recorded) {
    const applied = recordedAndMovedOn(current, { outcome, on: on ?? date }, context)
    return caught ? { ...applied, changes: changesAcross(state, caught, applied) } : applied
  }
  const missed = z.array(LoggedMissedSchema).parse(caught?.changes["missed"]?.to ?? [])
  const wasMissed = missed.some((day) => day.date === date)
  if (!recorded && !wasMissed) refuseNewDay(repeat, name, { date, scheduled }, today)
  const unchanged = recorded?.outcome === outcome && (on === undefined || on === recorded.on)
  if (unchanged) return caught ?? { state, changes: {} }
  const logged: LoggedOccurrence = { id: occurrenceId(newId()), date, outcome, on: on ?? date }
  const { missed: _missed, ...moved } = caught?.changes ?? {}
  const stillMissed = missed.filter((day) => day.date !== date)
  return {
    state: current,
    changes: {
      ...moved,
      ...(stillMissed.length > 0 && { missed: { to: stillMissed } }),
      occurrence: { ...(recorded && { from: { ...recorded, date } }), to: logged }
    }
  }
}
