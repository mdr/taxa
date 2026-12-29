import { formatDay } from "@taxa/shared/dates/date-format"
import { addDays, weekdayOf, type IsoDate } from "@taxa/shared/dates/plain-date"
import { OccurrenceOutcome } from "@taxa/shared/tasks/repeat"
import type { Task } from "@taxa/shared/tasks/task"
import {
  currentStreak,
  longestStreak,
  percentDone,
  tallyOf,
  type HistoryEntry
} from "@taxa/shared/tasks/history/history"
import { streakText } from "@taxa/shared/tasks/history/history-text"
import { WeekOutcome, weeksMet, weeksOf, type WeekTally } from "@taxa/shared/tasks/history/weeks"
import { repeatsText } from "./task-format.ts"

const OUTCOME_TEXT: Record<OccurrenceOutcome, string> = {
  [OccurrenceOutcome.DONE]: "done",
  [OccurrenceOutcome.SKIPPED]: "skipped",
  [OccurrenceOutcome.MISSED]: "missed"
}

const MARK: Record<OccurrenceOutcome, string> = {
  [OccurrenceOutcome.DONE]: "✓",
  [OccurrenceOutcome.SKIPPED]: "–",
  [OccurrenceOutcome.MISSED]: "✗"
}

const DUE_MARK = "○"

export interface HistoryShown {
  task: Pick<Task, "ref" | "title" | "repeat">
  /** All of its history, oldest first, for its streaks. */
  entries: readonly HistoryEntry[]
  /** The first date to list and count. */
  since: IsoDate | undefined
  /** The day it's due, if that's today or before. */
  due: IsoDate | undefined
  today: IsoDate
}

const padded = (lines: [string, string][]): string[] => {
  const width = Math.max(...lines.map(([left]) => left.length))
  return lines.map(([left, right]) => `${left.padEnd(width)}  ${right}`)
}

const WEEK_OUTCOME_TEXT: Record<WeekOutcome, string> = {
  [WeekOutcome.MET]: "met",
  [WeekOutcome.MISSED]: "missed",
  [WeekOutcome.PART]: "part week",
  [WeekOutcome.GOING]: "this week"
}

/** Its weeks, for one repeating some times a week; undefined for any other. */
const weeksShown = ({ task, entries, today }: HistoryShown): WeekTally[] | undefined => {
  const times = task.repeat?.times
  if (times === undefined || !task.repeat) return undefined
  const counted = entries.map(({ date, outcome, occurrence }) => ({ date, outcome, target: occurrence?.target }))
  return weeksOf({ times, starts: task.repeat.starts }, counted, today)
}

const weeksText = (n: number): string => (n === 1 ? "1 week" : `${n} weeks`)

/** What's above the list or the grid: the task, how it repeats, its streak, and what it came to since `since`. */
const heading = (shown: HistoryShown): string[] => {
  const { task, entries, since, today } = shown
  const weeks = weeksShown(shown)
  if (weeks) {
    const { streak, met, counted } = weeksMet(weeks)
    return [
      `${task.ref}  ${task.title}`,
      ...(task.repeat ? [repeatsText(task.repeat)] : []),
      "",
      `Streak    ${weeksText(streak)} met running`,
      `Weeks     ${counted === 0 ? "none counted yet" : `${met} of ${counted} met`}`
    ]
  }
  const counted = tallyOf(entries, since)
  const longest = longestStreak(entries)
  const best = longest
    ? `; longest ${streakText(longest.done, task.repeat)} (${formatDay(longest.from, today)} – ${formatDay(longest.to, today)})`
    : ""
  const from = since ?? entries[0]?.date
  const skipped = counted.skipped > 0 ? `, ${counted.skipped} skipped` : ""
  const tally =
    counted.done + counted.missed + counted.skipped === 0
      ? "nothing yet"
      : `${counted.done} of ${counted.done + counted.missed} done (${percentDone(counted)})${skipped}`
  return [
    `${task.ref}  ${task.title}`,
    ...(task.repeat ? [repeatsText(task.repeat)] : []),
    "",
    `Streak    ${streakText(currentStreak(entries), task.repeat)}${best}`,
    `Since     ${from === undefined ? "" : `${formatDay(from, today)}: `}${tally}`
  ]
}

/** A repeating task's history, the latest first, from `since`, under its streak and what it came to. */
export const historyLines = (shown: HistoryShown): string => {
  const { entries, since, due, today } = shown
  const listed = entries.filter(({ date }) => since === undefined || date >= since).reverse()
  const lines = padded([
    ...(due === undefined ? [] : [[formatDay(due, today), "due"] as [string, string]]),
    ...listed.map(({ date, outcome, occurrence }): [string, string] => {
      const on = occurrence && occurrence.on !== date ? ` (on ${formatDay(occurrence.on, today)})` : ""
      return [formatDay(date, today), `${OUTCOME_TEXT[outcome]}${on}`]
    })
  ])
  return [...heading(shown), ...(lines.length > 0 ? ["", ...lines] : [])].join("\n")
}

/** The Monday `weeks` weeks back, counting this week as the first. */
export const weeksSince = (weeks: number, today: IsoDate): IsoDate =>
  addDays(today, -weekdayOf(today) - 7 * (weeks - 1))

/** A repeating task's history as a grid of weeks from `since` (a Monday), a mark for each day it came round. */
export const weekGrid = (shown: HistoryShown & { since: IsoDate }): string => {
  const { entries, since, due, today } = shown
  const byDate = new Map(entries.map((entry) => [entry.date, entry]))
  const weeks = weeksShown(shown)
  const doneText = (monday: IsoDate): string => {
    const week = weeks?.find(({ starts }) => starts === monday)
    if (week) return `${week.done}/${week.target} ${WEEK_OUTCOME_TEXT[week.outcome]}`
    const tally = tallyOf(entries, monday, addDays(monday, 7))
    return tally.done + tally.missed === 0 ? "" : `${tally.done} of ${tally.done + tally.missed}`
  }
  const rows: [string, string][] = []
  for (let monday = since; monday <= today; monday = addDays(monday, 7)) {
    const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
    const marks = week.map((date) => {
      const entry = byDate.get(date)
      if (entry) return MARK[entry.outcome]
      return date === due ? DUE_MARK : " "
    })
    rows.push([formatDay(monday, today).slice(4), `${marks.join(" ")}   ${doneText(monday)}`.trimEnd()])
  }
  const width = Math.max(7, ...rows.map(([label]) => label.length))
  return [
    ...heading(shown),
    "",
    `${"Week of".padEnd(width)}  M T W T F S S   Done`,
    ...rows.map(([label, marks]) => `${label.padEnd(width)}  ${marks}`),
    "",
    `${MARK[OccurrenceOutcome.DONE]} done   ${MARK[OccurrenceOutcome.SKIPPED]} skipped   ${MARK[OccurrenceOutcome.MISSED]} missed   ${DUE_MARK} due`
  ].join("\n")
}
