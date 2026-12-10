import { addDays, daysBetween, weekdayOf, type IsoDate } from "@taxa/shared/dates/plain-date"
import { daysOf, WhenKind, type Event } from "@taxa/shared/events/event"
import { actorText } from "@taxa/shared/identity/actor-text"
import type { EventId } from "@taxa/shared/ids"
import type { Task } from "@taxa/shared/tasks/task"

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

/** How many days after today the strip on Today looks ahead. */
export const DAYS_AHEAD = 6

/** `day 2 of 3`, for an event of several days, on one of them; nothing for one of a single day. */
const dayOfText = (event: Event, day: IsoDate): string | undefined => {
  const { first, last } = daysOf(event.when)
  return first === last ? undefined : `day ${daysBetween(first, day) + 1} of ${daysBetween(first, last) + 1}`
}

/** What's worth knowing besides its title and time, each part there if it has one. */
export interface EventDetail {
  /** `day 2 of 3`. */
  dayOf?: string
  place?: string
  /** `added by Claude Code for Matt`, when not added by you. */
  addedBy?: string
}

/** What's worth knowing besides its title and time: which of its days, where it is, and who added it if not you. */
export const eventDetail = (event: Event, day: IsoDate): EventDetail => {
  const dayOf = dayOfText(event, day)
  return {
    ...(dayOf !== undefined && { dayOf }),
    ...(event.place !== undefined && { place: event.place }),
    ...(event.addedBy.agent !== undefined && { addedBy: `added by ${actorText(event.addedBy)}` })
  }
}

/** An event as the strip says it: `Botany talk 19:00`, or the title alone for whole days. */
const briefly = (event: Event): string =>
  event.when.kind === WhenKind.TIME ? `${event.title} ${event.when.start}` : event.title

/** Something on a day ahead, in brief. */
export interface AheadItem {
  text: string
  due: boolean
  /** The event it is, to go to its page; none for a deadline. */
  eventId: EventId | undefined
}

export interface DayAhead {
  date: IsoDate
  /** `Thu`. */
  weekday: string
  /** What's on: events, then what's due. */
  items: AheadItem[]
}

/**
 * The days after today, up to `DAYS_AHEAD`, that have anything on: events
 * starting that day (one of several days only on its first), and deadlines.
 */
export const daysAhead = (events: readonly Event[], tasks: readonly Task[], today: IsoDate): DayAhead[] =>
  Array.from({ length: DAYS_AHEAD }, (_, index) => addDays(today, index + 1))
    .map((date) => ({
      date,
      weekday: WEEKDAYS[weekdayOf(date)]!,
      items: [
        ...events
          .filter((event) => {
            const { first } = daysOf(event.when)
            // One already under way today isn't news tomorrow.
            return first === date
          })
          .map((event): AheadItem => ({ text: briefly(event), due: false, eventId: event.id })),
        ...tasks
          .filter((task) => task.due === date)
          .map((task): AheadItem => ({ text: `${task.title} due`, due: true, eventId: undefined }))
      ]
    }))
    .filter(({ items }) => items.length > 0)

/** Today's events, whole days first, then by when they start: as the API gives them. */
export const todaysEvents = (events: readonly Event[], today: IsoDate): Event[] =>
  events.filter((event) => {
    const { first, last } = daysOf(event.when)
    return first <= today && today <= last
  })
