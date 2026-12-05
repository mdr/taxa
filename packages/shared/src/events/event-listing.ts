import type { IsoDate } from "../dates/plain-date.ts"
import type { DomainId } from "../ids.ts"
import { daysOf, WhenKind, type Event } from "./event.ts"

/** Each day's whole-day events first, then by when they start; then the order they were added. */
const compareEvents = (a: Event, b: Event): number => {
  const first = daysOf(a.when).first.localeCompare(daysOf(b.when).first)
  if (first !== 0) return first
  const startOf = (event: Event): string => (event.when.kind === WhenKind.TIME ? event.when.start : "")
  return startOf(a).localeCompare(startOf(b)) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
}

/** The live events touching any day from `from` to `to`, in one domain if given, in order. */
export const eventsTouching = (
  events: Iterable<Event>,
  { from, to, domainId }: { from: IsoDate; to: IsoDate; domainId?: DomainId | undefined }
): Event[] =>
  [...events]
    .filter((event) => {
      const { first, last } = daysOf(event.when)
      return (
        event.deletedAt === undefined &&
        first <= to &&
        last >= from &&
        (domainId === undefined || event.domainId === domainId)
      )
    })
    .sort(compareEvents)
