import { DATE_INPUT_HELP, parseDateInput } from "@taxa/shared/dates/date-input"
import { addDays, daysBetween, isIsoTime, type IsoDate, type IsoTime } from "@taxa/shared/dates/plain-date"
import { WhenKind, type EventWhen } from "@taxa/shared/events/event"
import { stringOption, UsageError, type OptionValues } from "../command.ts"

/** The options that say when an event is, for adding or moving one. */
export const WHEN_OPTIONS = {
  on: { type: "string" },
  at: { type: "string" },
  until: { type: "string" },
  "all-day": { type: "boolean" }
} as const

export const WHEN_HELP = `  --on DATE             The day it's on, or its first day: ${DATE_INPUT_HELP}
  --at TIME[-TIME]      At a time that day, perhaps until a later one: 19:00, 10:00-14:00
  --until DATE          Whole days, from --on to this day: a trip, a week away
  --all-day             Whole days, not at a time`

export const dateOption = (values: OptionValues, name: string, today: IsoDate): IsoDate | undefined => {
  const text = stringOption(values, name)
  if (text === undefined) return undefined
  const date = parseDateInput(text, today)
  if (date === undefined)
    throw new UsageError(`--${name} must be a date (${DATE_INPUT_HELP}), not ${JSON.stringify(text)}.`)
  return date
}

/** `9:00` as `09:00`. */
const timeFrom = (text: string): IsoTime => {
  const padded = text.trim().padStart(5, "0")
  if (!isIsoTime(padded)) throw new UsageError(`--at must be a time written HH:MM, not ${JSON.stringify(text)}.`)
  return padded
}

/** `19:00`, or `10:00-14:00` (an en dash works too). */
const timesFrom = (text: string): { start: IsoTime; end?: IsoTime } => {
  const [start, end, ...rest] = text.split(/[-–]/)
  if (rest.length > 0 || start === undefined) throw new UsageError(`--at must be like 19:00 or 10:00-14:00.`)
  return { start: timeFrom(start), ...(end !== undefined && { end: timeFrom(end) }) }
}

/** When a new event is, from its options: --on is needed. */
export const newWhenFrom = (values: OptionValues, today: IsoDate): EventWhen => {
  const on = dateOption(values, "on", today)
  if (on === undefined) throw new UsageError("Say which day it's on with --on.")
  const when = movedWhen(values, today, { kind: WhenKind.DAYS, from: on, to: on })
  return when ?? { kind: WhenKind.DAYS, from: on, to: on }
}

/**
 * An event's when, moved as the options say, or undefined if they don't
 * mention it. Moving whole days keeps how many there are, unless --until says.
 */
export const movedWhen = (values: OptionValues, today: IsoDate, current: EventWhen): EventWhen | undefined => {
  const on = dateOption(values, "on", today)
  const until = dateOption(values, "until", today)
  const at = stringOption(values, "at")
  const allDay = values["all-day"] === true
  if (at !== undefined && (until !== undefined || allDay))
    throw new UsageError("It's either at a time (--at) or whole days (--until, --all-day), not both.")
  if (on === undefined && until === undefined && at === undefined && !allDay) return undefined
  const first = on ?? (current.kind === WhenKind.TIME ? current.date : current.from)
  if (at !== undefined) return { kind: WhenKind.TIME, date: first, ...timesFrom(at) }
  if (until !== undefined || allDay || current.kind === WhenKind.DAYS) {
    const length = current.kind === WhenKind.DAYS ? daysBetween(current.from, current.to) : 0
    const last = until ?? addDays(first, allDay && current.kind === WhenKind.TIME ? 0 : length)
    if (last < first) throw new UsageError("--until should be on or after the first day.")
    return { kind: WhenKind.DAYS, from: first, to: last }
  }
  return { ...current, date: first }
}
