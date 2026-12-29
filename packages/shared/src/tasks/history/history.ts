import { z } from "zod"
import { daysBetween, IsoDateSchema, weekdayOf, type IsoDate } from "../../dates/plain-date.ts"
import type { Occurrence } from "../occurrence.ts"
import { OccurrenceOutcome } from "../repeat.ts"
import { TaskStatus, type Task } from "../task.ts"
import { daysMissed } from "../when.ts"

/** A time a repeating task came round, and what became of it. */
export interface HistoryEntry {
  /** The date it was for. */
  date: IsoDate
  outcome: OccurrenceOutcome
  /** As recorded; none for a day it's missed that its next change will record. */
  occurrence?: Occurrence
}

/**
 * A repeating task's history, oldest first: its recorded occurrences, then
 * the days it's missed since that its next change will record.
 */
export const historyOf = (
  task: Pick<Task, "scheduled" | "repeat" | "status">,
  occurrences: readonly Occurrence[],
  today: IsoDate
): HistoryEntry[] => {
  const recorded = occurrences
    .map((occurrence) => ({ date: occurrence.date, outcome: occurrence.outcome, occurrence }))
    .sort((a, b) => a.date.localeCompare(b.date))
  const missed = (daysMissed(task, today)?.missed ?? []).map((date) => ({ date, outcome: OccurrenceOutcome.MISSED }))
  return [...recorded, ...missed]
}

/** How many times it was done, skipped and missed. */
export const TallySchema = z.object({
  done: z.number().int(),
  skipped: z.number().int(),
  missed: z.number().int()
})

export type Tally = z.infer<typeof TallySchema>

/** Done this many times running, from one date to another. */
export const StreakSchema = z.object({
  done: z.number().int(),
  from: IsoDateSchema,
  to: IsoDateSchema
})

export type Streak = z.infer<typeof StreakSchema>

const OUTCOME_KEY = {
  [OccurrenceOutcome.DONE]: "done",
  [OccurrenceOutcome.SKIPPED]: "skipped",
  [OccurrenceOutcome.MISSED]: "missed"
} as const

/** What became of the entries for `from` onwards (all of them, without it), up to but not including `before`. */
export const tallyOf = (entries: readonly HistoryEntry[], from?: IsoDate, before?: IsoDate): Tally => {
  const tally = { done: 0, skipped: 0, missed: 0 }
  for (const { date, outcome } of entries)
    if ((from === undefined || date >= from) && (before === undefined || date < before)) tally[OUTCOME_KEY[outcome]]++
  return tally
}

/** The share done, 0 to 1, of the times it was done or missed: skipping is a choice, so isn't counted. Undefined with neither. */
export const shareDone = ({ done, missed }: Tally): number | undefined =>
  done + missed === 0 ? undefined : done / (done + missed)

/** The share done as a whole percentage, `87%`; a dash with nothing to count. */
export const percentDone = (tally: Tally): string => {
  const share = shareDone(tally)
  return share === undefined ? "–" : `${Math.round(share * 100)}%`
}

/** What became of the entries on each day of the week, Monday first. */
export const tallyByWeekday = (entries: readonly HistoryEntry[]): Tally[] =>
  Array.from({ length: 7 }, (_, weekday) => tallyOf(entries.filter(({ date }) => weekdayOf(date) === weekday)))

/** The streaks it's had, in order: runs of times done, which a skip doesn't break and a miss does. */
const streaksOf = (entries: readonly HistoryEntry[]): Streak[] => {
  const streaks: Streak[] = []
  let current: Streak | undefined
  for (const { date, outcome } of entries) {
    if (outcome === OccurrenceOutcome.MISSED) current = undefined
    else if (outcome === OccurrenceOutcome.DONE && current) {
      current.done++
      current.to = date
    } else if (outcome === OccurrenceOutcome.DONE) {
      current = { done: 1, from: date, to: date }
      streaks.push(current)
    }
  }
  return streaks
}

/** How many times running it's been done, up to its latest entry: none if that was missed. */
export const currentStreak = (entries: readonly HistoryEntry[]): number => {
  let done = 0
  for (const { outcome } of [...entries].reverse()) {
    if (outcome === OccurrenceOutcome.MISSED) break
    if (outcome === OccurrenceOutcome.DONE) done++
  }
  return done
}

/** Its longest streak, the latest of equals; none if it's never been done. */
export const longestStreak = (entries: readonly HistoryEntry[]): Streak | undefined =>
  streaksOf(entries).reduce<Streak | undefined>(
    (best, streak) => (best && best.done > streak.done ? best : streak),
    undefined
  )

/** How many days after its date it was done: 0 on the day, and for anything not done. */
export const daysLate = ({ outcome, occurrence }: HistoryEntry): number =>
  outcome === OccurrenceOutcome.DONE && occurrence ? Math.max(0, daysBetween(occurrence.date, occurrence.on)) : 0

/** The day it's due, if it's open and that's today or before: the latest it's come round, for one that skips missed days; today, for one some times a week. */
export const dueOf = (task: Pick<Task, "scheduled" | "repeat" | "status">, today: IsoDate): IsoDate | undefined => {
  const due = daysMissed(task, today)?.next ?? task.scheduled
  if (!task.repeat || task.status !== TaskStatus.OPEN || due === undefined || due > today) return undefined
  // Some times a week, any day will do: it's today's.
  return task.repeat.times === undefined ? due : today
}
