import { formatDay } from "@taxa/shared/dates/date-format"
import { addDays, dateIn, daysBetween, type IsoDate, type TimeZone } from "@taxa/shared/dates/plain-date"
import { actorText } from "@taxa/shared/identity/actor-text"
import {
  currentStreak,
  longestStreak,
  percentDone,
  tallyOf,
  type HistoryEntry,
  type Tally
} from "@taxa/shared/tasks/history/history"
import { streakText } from "@taxa/shared/tasks/history/history-text"
import type { Repeat } from "@taxa/shared/tasks/repeat"
import { OccurrenceOutcome } from "@taxa/shared/tasks/repeat"
import { clockTime } from "../../dates/relative-time.ts"
import { DayMark, doneText } from "./history-layout.ts"

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

export const MARK_TEXT: Record<DayMark, string> = {
  [DayMark.DONE]: "done",
  [DayMark.SKIPPED]: "skipped",
  [DayMark.MISSED]: "missed",
  [DayMark.DUE]: "due",
  [DayMark.NOT_DUE]: "not due",
  [DayMark.BEFORE]: "before it began",
  [DayMark.TO_COME]: "to come"
}

/** `Fri 9 Jan: done`, for a mark that says it only by its look. */
export const markLabel = (date: IsoDate, mark: DayMark, today: IsoDate): string =>
  `${formatDay(date, today)}: ${MARK_TEXT[mark]}`

/** `9 Jan`. */
export const shortDate = (date: IsoDate): string => `${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`

/** `Jan`. */
export const shortMonth = (date: IsoDate): string => MONTHS[Number(date.slice(5, 7)) - 1]!

/** `+1 day`, `+3 days`: how late it was done. */
export const lateText = (days: number): string => (days === 1 ? "+1 day" : `+${days} days`)

/**
 * What became of a time it came round, and when and by whom: `Done on Fri 9
 * Jan at 08:12, by Matt`; recorded on a later day, `Done on Fri 9 Jan,
 * recorded Sun 11 Jan at 08:12, by Matt`.
 */
export const entryDetail = (entry: HistoryEntry, today: IsoDate, timeZone: TimeZone): string => {
  const { date, outcome, occurrence } = entry
  if (!occurrence) return "It's recorded as missed when it next changes"
  const on = formatDay(occurrence.on, today)
  const recordedAt = Date.parse(occurrence.at)
  const recordedOn = dateIn(timeZone, recordedAt)
  const time = clockTime(recordedAt, timeZone)
  const when =
    recordedOn === occurrence.on ? `${on} at ${time}` : `${on}, recorded ${formatDay(recordedOn, today)} at ${time}`
  const by = actorText(occurrence.by)
  switch (outcome) {
    case OccurrenceOutcome.DONE: {
      const late = daysBetween(date, occurrence.on)
      const lateness = late > 0 ? `, ${late === 1 ? "a day" : `${late} days`} late` : ""
      return `Done on ${when}, by ${by}${lateness}`
    }
    case OccurrenceOutcome.SKIPPED:
      return `Skipped on ${when}, by ${by}`
    case OccurrenceOutcome.MISSED:
      return `Recorded as missed on ${on}, with ${by}'s next change`
  }
}

/** `90% · 1 skipped`: the share done, and how many were skipped. */
export const shareText = (tally: Tally): string =>
  `${percentDone(tally)}${tally.skipped > 0 ? ` · ${tally.skipped} skipped` : ""}`

export interface Figure {
  label: string
  value: string
  detail: string
}

const sharePeriod = (label: string, tally: Tally): Figure => ({
  label,
  value: percentDone(tally),
  detail: `${doneText(tally)}${tally.skipped > 0 ? `, ${tally.skipped} skipped` : ""}`
})

/** The figures at the top of a task's history: its streaks, and the share done lately and since it began. */
export const historyFigures = (
  entries: readonly HistoryEntry[],
  repeat: Repeat | undefined,
  today: IsoDate
): Figure[] => {
  const longest = longestStreak(entries)
  const began = entries[0]?.date
  return [
    { label: "Current streak", value: streakText(currentStreak(entries), repeat), detail: "Skipping doesn't break it" },
    {
      label: "Longest streak",
      value: longest ? streakText(longest.done, repeat) : "None yet",
      detail: longest ? `${formatDay(longest.from, today)} to ${formatDay(longest.to, today)}` : ""
    },
    sharePeriod("Last 30 days", tallyOf(entries, addDays(today, -29))),
    sharePeriod("Last 90 days", tallyOf(entries, addDays(today, -89))),
    sharePeriod(began ? `Since ${formatDay(began, today)}` : "In all", tallyOf(entries))
  ]
}
