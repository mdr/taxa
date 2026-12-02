import { formatDay } from "../dates/date-format.ts"
import type { IsoDate } from "../dates/plain-date.ts"
import type { FieldChange } from "../activity/activity.ts"
import { EventWhenSchema, Firmness, WhenKind, type EventWhen } from "./event.ts"

/** `Thu 3 Dec, 19:00–20:30`, `Thu 3 Dec`, or `Wed 9 Dec – Fri 11 Dec`. */
export const whenText = (when: EventWhen, today: IsoDate): string => {
  switch (when.kind) {
    case WhenKind.TIME:
      return `${formatDay(when.date, today)}, ${when.start}${when.end === undefined ? "" : `–${when.end}`}`
    case WhenKind.DAYS:
      return when.from === when.to
        ? formatDay(when.from, today)
        : `${formatDay(when.from, today)} – ${formatDay(when.to, today)}`
  }
}

/** `19:00–20:30`, or `all day` for whole days: when on a day it's already clear which. */
export const timeOfDayText = (when: EventWhen): string =>
  when.kind === WhenKind.TIME ? `${when.start}${when.end === undefined ? "" : `–${when.end}`}` : "all day"

export const FIRMNESS_TEXT: Record<Firmness, string> = {
  [Firmness.FIRM]: "firm",
  [Firmness.LOOSE]: "might happen"
}

const quoted = (value: unknown): string => {
  const text = String(value)
  return `“${text.length > 60 ? `${text.slice(0, 59)}…` : text}”`
}

interface EventTextContext {
  today: IsoDate
  domainName: (id: string) => string | undefined
}

type Phrase = (change: FieldChange, context: EventTextContext) => string | undefined

/** In the order they're said, whatever order a change lists them in. */
const PHRASES: Record<string, Phrase> = {
  title: ({ to }) => `renamed it ${quoted(to)}`,
  when: ({ to }, { today }) => {
    const when = EventWhenSchema.safeParse(to)
    return when.success ? `moved it to ${whenText(when.data, today)}` : "moved it"
  },
  firmness: ({ to }) => (to === Firmness.LOOSE ? "marked it as might happen" : "made it firm"),
  place: ({ to }) => (typeof to === "string" ? `set the place to ${quoted(to)}` : "took out the place"),
  domainId: ({ to }, { domainName }) => {
    const name = typeof to === "string" ? domainName(to) : undefined
    return name ? `moved it to ${name}` : "moved it to another domain"
  },
  notes: () => "changed the notes",
  source: ({ to }) => (typeof to === "string" ? "changed where it came from" : "took out where it came from")
}

/** What a change to an event did, a phrase per field: `moved it to Thu 3 Dec, 19:00`. */
export const eventChangePhrases = (changes: Record<string, FieldChange>, context: EventTextContext): string[] =>
  Object.entries(PHRASES)
    .map(([field, phrase]) => (changes[field] ? phrase(changes[field], context) : undefined))
    .filter((text) => text !== undefined)
