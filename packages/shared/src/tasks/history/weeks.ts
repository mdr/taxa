import { addDays, weekdayOf, type IsoDate } from "../../dates/plain-date.ts"
import { OccurrenceOutcome } from "../repeat.ts"

/** Where this week stands, for a task repeating some times a week. */
export enum WeekState {
  /** Still to do, with days to spare. */
  OPEN = "OPEN",
  /** Done or skipped today: it's back tomorrow. */
  RESTING = "RESTING",
  /** As many still to do as days left, today included: it needs every one. */
  TIGHT = "TIGHT",
  /** More still to do than days left. */
  OUT_OF_REACH = "OUT_OF_REACH",
  /** Done as many times as it asks. */
  MET = "MET"
}

/** A day recorded: what happened to it. */
interface DayRecorded {
  date: IsoDate
  outcome: OccurrenceOutcome
}

export interface WeekProgress {
  /** The week's Monday. */
  starts: IsoDate
  /** How many times it asks for. */
  target: number
  done: number
  /** Today and the days after it, to Sunday. */
  daysLeft: number
  state: WeekState
}

/** The Monday of a date's week. */
const weekStarting = (date: IsoDate): IsoDate => addDays(date, -weekdayOf(date))

const DAYS_IN_WEEK = 7

const doneDays = (recorded: readonly DayRecorded[], from: IsoDate, to: IsoDate): number =>
  new Set(
    recorded
      .filter(({ date, outcome }) => outcome === OccurrenceOutcome.DONE && date >= from && date <= to)
      .map(({ date }) => date)
  ).size

/** Where this week stands, from what's been recorded lately. */
export const weekProgress = (target: number, recorded: readonly DayRecorded[], today: IsoDate): WeekProgress => {
  const starts = weekStarting(today)
  const done = doneDays(recorded, starts, today)
  const daysLeft = DAYS_IN_WEEK - weekdayOf(today)
  const toGo = target - done
  const state =
    toGo <= 0
      ? WeekState.MET
      : recorded.some(({ date }) => date === today)
        ? WeekState.RESTING
        : toGo > daysLeft
          ? WeekState.OUT_OF_REACH
          : toGo === daysLeft
            ? WeekState.TIGHT
            : WeekState.OPEN
  return { starts, target, done, daysLeft, state }
}

/** The day it's next for: next Monday once the week's met, tomorrow once today's recorded, otherwise today. */
export const nextForWeek = ({ starts, state }: WeekProgress, today: IsoDate): IsoDate => {
  if (state === WeekState.MET) return addDays(starts, DAYS_IN_WEEK)
  return state === WeekState.RESTING ? addDays(today, 1) : today
}

/** What became of a week gone by, or this one. */
export enum WeekOutcome {
  MET = "MET",
  MISSED = "MISSED",
  /** The week it began, from a day after Monday, short of what it asks: not counted. */
  PART = "PART",
  /** This week, not yet met. */
  GOING = "GOING"
}

export interface WeekTally {
  /** Its Monday. */
  starts: IsoDate
  done: number
  /** How many times it asked for that week. */
  target: number
  outcome: WeekOutcome
}

/** An occurrence as the weeks count it: with the target it was done towards, if it was recorded. */
interface Counted extends DayRecorded {
  target?: number | undefined
}

const outcomeOf = (
  tally: Omit<WeekTally, "outcome">,
  { first, current }: { first: boolean; current: boolean }
): WeekOutcome => {
  if (tally.done >= tally.target) return WeekOutcome.MET
  if (current) return WeekOutcome.GOING
  return first ? WeekOutcome.PART : WeekOutcome.MISSED
}

/**
 * Its weeks, the latest first, from the one it began (or its first
 * occurrence, if earlier) to this one. A week asked for what it was done
 * towards then (its latest), or with none done, what it asks now.
 */
export const weeksOf = (
  { times, starts }: { times: number; starts: IsoDate },
  occurrences: readonly Counted[],
  today: IsoDate
): WeekTally[] => {
  const earliest = occurrences.reduce((min, { date }) => (date < min ? date : min), starts)
  const first = weekStarting(earliest)
  const current = weekStarting(today)
  const weeks: WeekTally[] = []
  for (let monday = current; monday >= first; monday = addDays(monday, -DAYS_IN_WEEK)) {
    const sunday = addDays(monday, DAYS_IN_WEEK - 1)
    const inWeek = occurrences
      .filter(({ date, outcome }) => outcome === OccurrenceOutcome.DONE && date >= monday && date <= sunday)
      .sort((a, b) => b.date.localeCompare(a.date))
    const tally = { starts: monday, done: doneDays(inWeek, monday, sunday), target: inWeek[0]?.target ?? times }
    const partWeek = monday === first && earliest > monday
    weeks.push({ ...tally, outcome: outcomeOf(tally, { first: partWeek, current: monday === current }) })
  }
  return weeks
}

export interface WeeksMet {
  /** Weeks met running, up to the last one counted. */
  streak: number
  met: number
  /** Weeks met or missed: not this one still going, nor a part week. */
  counted: number
}

/** How many of its weeks were met, and how many running. */
export const weeksMet = (weeks: readonly WeekTally[]): WeeksMet => {
  const counted = weeks.filter(({ outcome }) => outcome === WeekOutcome.MET || outcome === WeekOutcome.MISSED)
  const missed = counted.findIndex(({ outcome }) => outcome === WeekOutcome.MISSED)
  return {
    streak: missed === -1 ? counted.length : missed,
    met: counted.filter(({ outcome }) => outcome === WeekOutcome.MET).length,
    counted: counted.length
  }
}

/** This week, for a task repeating some times a week; undefined for any other. */
export const thisWeek = (
  task: { repeat?: { times?: number | undefined } | undefined; recentOccurrences?: readonly DayRecorded[] | undefined },
  today: IsoDate
): WeekProgress | undefined => {
  const times = task.repeat?.times
  return times === undefined ? undefined : weekProgress(times, task.recentOccurrences ?? [], today)
}

/** Whether it sits quietly to one side this week, rather than among what's for today: not tight, nor met. */
export const isQuietThisWeek = (week: WeekProgress | undefined): boolean =>
  week !== undefined && week.state !== WeekState.TIGHT && week.state !== WeekState.MET

/** How this week stands, in a few words: `1 of 3 this week`, `1 of 3: 2 to go, 2 days left`, `3 of 3 this week: met`. */
export const weekText = ({ done, target, daysLeft, state }: WeekProgress): string => {
  const count = `${done} of ${target}`
  switch (state) {
    case WeekState.TIGHT:
      return `${count}: ${target - done} to go, ${daysLeft === 1 ? "last day" : `${daysLeft} days left`}`
    case WeekState.OUT_OF_REACH:
      return `${count}: ${target} is out of reach this week`
    case WeekState.MET:
      return `${count} this week: met`
    case WeekState.OPEN:
    case WeekState.RESTING:
      return `${count} this week`
  }
}
