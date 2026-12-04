import { formatDay } from "@taxa/shared/dates/date-format"
import { addDays, daysBetween, type IsoDate, type TimeZone } from "@taxa/shared/dates/plain-date"
import { daysOf, Firmness, type Event } from "@taxa/shared/events/event"
import { FIRMNESS_TEXT, timeOfDayText, whenText } from "@taxa/shared/events/event-text"
import { actorText } from "@taxa/shared/identity/actor-text"
import { localTime } from "./local-time.ts"

/** The width of the time column: `10:00–14:00`. */
const TIME_WIDTH = 11

/** `Edinburgh (day 2 of 3) · might happen`. */
const eventLine = (event: Event, day: IsoDate): string => {
  const { first, last } = daysOf(event.when)
  const span = first === last ? "" : ` (day ${daysBetween(first, day) + 1} of ${daysBetween(first, last) + 1})`
  const loose = event.firmness === Firmness.LOOSE ? ` · ${FIRMNESS_TEXT[Firmness.LOOSE]}` : ""
  return `  ${timeOfDayText(event.when).padEnd(TIME_WIDTH)}  ${event.title}${span}${loose}  ${event.ref}`
}

/** Each day from `from` to `to` that has anything on, with what's on it; an event of several days on each. */
export const eventDays = (events: readonly Event[], from: IsoDate, to: IsoDate, today: IsoDate): string => {
  const blocks: string[] = []
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const on = events.filter((event) => {
      const { first, last } = daysOf(event.when)
      return first <= day && day <= last
    })
    if (on.length > 0) blocks.push([formatDay(day, today), ...on.map((event) => eventLine(event, day))].join("\n"))
  }
  return blocks.length === 0
    ? `Nothing on from ${formatDay(from, today)} to ${formatDay(to, today)}.`
    : blocks.join("\n\n")
}

/** Everything about an event, as `taxa event show` shows it. */
export const eventCard = (event: Event, domainName: string | undefined, today: IsoDate, timeZone: TimeZone): string =>
  [
    `${event.ref}  ${event.title}`,
    [whenText(event.when, today), FIRMNESS_TEXT[event.firmness], domainName].filter(Boolean).join(" · "),
    ...(event.place === undefined ? [] : [`Where: ${event.place}`]),
    ...(event.source === undefined ? [] : [`From: ${event.source}`]),
    `Added by ${actorText(event.addedBy)}, ${localTime(event.createdAt, timeZone)}`,
    ...(event.deletedAt === undefined ? [] : [`Deleted: taxa restore ${event.ref} brings it back`]),
    `Id: ${event.id}  version ${event.version}`,
    ...(event.notes === "" ? [] : ["", event.notes])
  ].join("\n")
