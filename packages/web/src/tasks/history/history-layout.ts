import { addDays, daysBetween, weekdayOf, type IsoDate } from "@taxa/shared/dates/plain-date"
import { tallyOf, type HistoryEntry, type Tally } from "@taxa/shared/tasks/history/history"
import { OccurrenceOutcome, RepeatFrom, RepeatUnit, type Repeat } from "@taxa/shared/tasks/repeat"

/** How a task's history is drawn. */
export enum HistoryView {
  /** A row per week: for one that comes round every day, or on days of the week. */
  WEEKS = "WEEKS",
  /** A mark per time it came round: for one further apart. */
  OCCURRENCES = "OCCURRENCES",
  /** The days between each time it was done: for one counted from when it's done. */
  GAPS = "GAPS"
}

export const historyView = (repeat: Repeat): HistoryView => {
  if (repeat.from === RepeatFrom.COMPLETION) return HistoryView.GAPS
  const weekly = repeat.unit === RepeatUnit.DAY || repeat.unit === RepeatUnit.WEEK
  return weekly && repeat.every === 1 ? HistoryView.WEEKS : HistoryView.OCCURRENCES
}

/** What a day in a grid of weeks shows. */
export enum DayMark {
  DONE = "DONE",
  SKIPPED = "SKIPPED",
  MISSED = "MISSED",
  DUE = "DUE",
  /** Nothing came round that day. */
  NOT_DUE = "NOT_DUE",
  /** Some times a week, a day gone by with nothing recorded: it can still be. */
  OPEN = "OPEN",
  /** Before it began. */
  BEFORE = "BEFORE",
  TO_COME = "TO_COME"
}

const OUTCOME_MARK: Record<OccurrenceOutcome, DayMark> = {
  [OccurrenceOutcome.DONE]: DayMark.DONE,
  [OccurrenceOutcome.SKIPPED]: DayMark.SKIPPED,
  [OccurrenceOutcome.MISSED]: DayMark.MISSED
}

export const markOf = (outcome: OccurrenceOutcome): DayMark => OUTCOME_MARK[outcome]

interface MarkedDay {
  date: IsoDate
  mark: DayMark
  entry?: HistoryEntry
}

export interface MarkedWeek {
  monday: IsoDate
  /** Monday first. */
  days: MarkedDay[]
}

export interface Around {
  today: IsoDate
  /** The day it's due, if that's today or before. */
  due: IsoDate | undefined
  /** Some times a week, any day will do: one with nothing recorded is open, not not due. */
  anyDay?: boolean
}

/** The last `weeks` weeks, this one included, each day marked with what became of it. */
export const markedWeeks = (
  entries: readonly HistoryEntry[],
  weeks: number,
  { today, due, anyDay = false }: Around
): MarkedWeek[] => {
  const byDate = new Map(entries.map((entry) => [entry.date, entry]))
  const began = entries[0]?.date ?? due ?? today
  const firstMonday = addDays(today, -weekdayOf(today) - 7 * (weeks - 1))
  return Array.from({ length: weeks }, (_, week) => {
    const monday = addDays(firstMonday, 7 * week)
    const days = Array.from({ length: 7 }, (_, day): MarkedDay => {
      const date = addDays(monday, day)
      const entry = byDate.get(date)
      if (entry) return { date, mark: markOf(entry.outcome), entry }
      if (date === due) return { date, mark: DayMark.DUE }
      if (date > today) return { date, mark: DayMark.TO_COME }
      if (date < began) return { date, mark: DayMark.BEFORE }
      return { date, mark: anyDay ? DayMark.OPEN : DayMark.NOT_DUE }
    })
    return { monday, days }
  })
}

/** The weeks, by their place, in which a month begins, for labelling a grid of weeks. */
export const monthStarts = (weeks: readonly MarkedWeek[]): { week: number; first: IsoDate }[] =>
  weeks.flatMap(({ days }, week) => {
    const first = days.find(({ date }) => date.endsWith("-01"))
    return first ? [{ week, first: first.date }] : []
  })

export interface Gap {
  /** The time it was done. */
  entry: HistoryEntry
  /** Days since the time before. */
  days: number
}

const doneOn = ({ date, occurrence }: HistoryEntry): IsoDate => occurrence?.on ?? date

/** The days between each time it was done and the time before, by the days it was actually done. */
export const gapsOf = (entries: readonly HistoryEntry[]): Gap[] => {
  const done = entries.filter(({ outcome }) => outcome === OccurrenceOutcome.DONE)
  return done.slice(1).map((entry, i) => ({ entry, days: daysBetween(doneOn(done[i]!), doneOn(entry)) }))
}

const UNIT_DAYS: Record<RepeatUnit, number> = {
  [RepeatUnit.DAY]: 1,
  [RepeatUnit.WEEK]: 7,
  [RepeatUnit.MONTH]: 30,
  [RepeatUnit.YEAR]: 365
}

/** About how many days it asks for between times. */
export const targetDays = (repeat: Repeat): number => repeat.every * UNIT_DAYS[repeat.unit]

/** How many times the task page shows, for a task not drawn by the week. */
export const RECENT_TIMES = 12

const RECENT_DAYS = 30

export interface RecentTally {
  /** What it's counted over: `Last 30 days`. */
  label: string
  tally: Tally
}

/** What became of it lately: over the last 30 days if it's drawn by the week, otherwise its last few times. */
export const recentTally = (view: HistoryView, entries: readonly HistoryEntry[], today: IsoDate): RecentTally =>
  view === HistoryView.WEEKS
    ? { label: `Last ${RECENT_DAYS} days`, tally: tallyOf(entries, addDays(today, 1 - RECENT_DAYS)) }
    : { label: `Last ${RECENT_TIMES} times`, tally: tallyOf(entries.slice(-RECENT_TIMES)) }

/** `26 of 29 done`, or `Nothing yet`. */
export const doneText = ({ done, missed }: Tally): string =>
  done + missed === 0 ? "Nothing yet" : `${done} of ${done + missed} done`

/** The nearest day `step` days at a time from `from` that can be chosen, within `first` to `last`; `from` if there's none. */
export const stepChoice = (
  choosable: ReadonlySet<IsoDate>,
  from: IsoDate,
  step: number,
  { first, last }: { first: IsoDate; last: IsoDate }
): IsoDate => {
  for (let date = addDays(from, step); date >= first && date <= last; date = addDays(date, step))
    if (choosable.has(date)) return date
  return from
}
