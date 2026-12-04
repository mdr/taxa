import { z } from "zod"
import type { DomainPrefix } from "../domains/domain.ts"
import { EventIdSchema, type EventId } from "../ids.ts"
import type { EventNumber } from "../units.ts"

/** How an event is named to people: its domain's prefix, `E` and its number, `H-E7`. */
export const EventRefSchema = z
  .string()
  .regex(/^[A-Z]{1,5}-E[1-9]\d*$/)
  .brand<"EventRef">()
export type EventRef = z.infer<typeof EventRefSchema>

/** An event's ref, from its domain's prefix. */
export const formatEventRef = (prefix: DomainPrefix, number: EventNumber): EventRef =>
  EventRefSchema.parse(`${prefix}-E${number}`)

/** How to find an event someone named. */
export type EventLookup = { type: "ID"; id: EventId } | { type: "NUMBER"; number: EventNumber }

const NUMBERED = /^(?:([A-Za-z]{1,5})-)?[Ee](\d+)$/

/** An event named as `H-E7`, `h-e7`, `E7` or its UUID. As with tasks, the number alone is unique. */
export const parseEventLookup = (text: string): EventLookup | undefined => {
  const trimmed = text.trim()
  const id = EventIdSchema.safeParse(trimmed.toLowerCase())
  if (id.success) return { type: "ID", id: id.data }
  const numbered = NUMBERED.exec(trimmed)
  if (!numbered) return undefined
  const number = Number(numbered[2])
  return Number.isSafeInteger(number) && number > 0 ? { type: "NUMBER", number } : undefined
}
