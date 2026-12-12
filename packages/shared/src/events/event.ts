import { z } from "zod"
import { IsoDateSchema, IsoTimeSchema, type IsoDate } from "../dates/plain-date.ts"
import { VersionSchema } from "../domains/domain.ts"
import { ActorSchema } from "../identity/actor.ts"
import { DomainIdSchema, EventIdSchema } from "../ids.ts"
import { EventRefSchema } from "./event-ref.ts"

export const EVENTS_PATH = "/api/events"

/** How sure it is: something you're committed to, or something that might happen. */
export enum Firmness {
  /** You're committed: a talk you're giving, a booking. */
  FIRM = "FIRM",
  /** Might happen, good to know: a delivery window, a call that may come. */
  LOOSE = "LOOSE"
}

/** The shapes an event's when can take. More may come (repeats, approximate dates), so clients should expect others. */
export enum WhenKind {
  /** At a time on a day, perhaps until a later time that day. */
  TIME = "TIME",
  /** One or more whole days. */
  DAYS = "DAYS"
}

const AtTimeSchema = z
  .object({
    kind: z.literal(WhenKind.TIME),
    date: IsoDateSchema,
    start: IsoTimeSchema,
    /** When it ends, the same day; none if it has no set end. */
    end: IsoTimeSchema.optional()
  })
  .refine(({ start, end }) => end === undefined || end > start, {
    error: "It should end after it starts, on the same day.",
    path: ["end"]
  })

const WholeDaysSchema = z
  .object({
    kind: z.literal(WhenKind.DAYS),
    from: IsoDateSchema,
    /** The last day, the same as `from` for a single day. */
    to: IsoDateSchema
  })
  .refine(({ from, to }) => to >= from, { error: "The last day should be on or after the first.", path: ["to"] })

/** When an event is: at a time, or across whole days. */
export const EventWhenSchema = z.discriminatedUnion("kind", [AtTimeSchema, WholeDaysSchema])

export type EventWhen = z.infer<typeof EventWhenSchema>

/** Strict for requests only: responses keep accepting fields a newer server adds. */
const EventWhenRequestSchema = z.discriminatedUnion("kind", [AtTimeSchema.strict(), WholeDaysSchema.strict()])

/** The first and last days an event touches. */
export const daysOf = (when: EventWhen): { first: IsoDate; last: IsoDate } =>
  when.kind === WhenKind.TIME ? { first: when.date, last: when.date } : { first: when.from, last: when.to }

const TitleSchema = z.string().trim().min(1).max(500)
const PlaceSchema = z.string().trim().min(1).max(1000)
const SourceSchema = z.string().trim().min(1).max(2000)

/**
 * Something happening at a time or on some days: not something to do, so
 * it has no status; it's found by its date, or by its ref.
 */
export const EventSchema = z.object({
  id: EventIdSchema,
  /** How it's named to people: `H-E7`, from its domain's prefix and its number. */
  ref: EventRefSchema,
  domainId: DomainIdSchema,
  title: z.string(),
  /** Markdown. */
  notes: z.string(),
  /** Where it is: an address, a room, or a link to join. */
  place: z.string().optional(),
  when: EventWhenSchema,
  firmness: z.enum(Firmness),
  /** Where it came from, as whoever added it said: an email's subject, a link. */
  source: z.string().optional(),
  addedBy: ActorSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** When it was deleted, if it has been: it can be restored. */
  deletedAt: z.iso.datetime().optional(),
  version: VersionSchema
})

export type Event = z.infer<typeof EventSchema>

/** The fields that can be set on an event. */
const EditableFieldsSchema = z.strictObject({
  title: TitleSchema,
  notes: z.string().max(100_000),
  place: PlaceSchema,
  when: EventWhenRequestSchema,
  firmness: z.enum(Firmness),
  source: SourceSchema,
  /** The domain it's in, by prefix or id: who can see it. */
  domain: z.string()
})

export const CreateEventRequestSchema = EditableFieldsSchema.partial().extend({
  /** Chosen by the client (a UUIDv7), so it can show the event at once. */
  id: EventIdSchema.optional(),
  title: TitleSchema,
  when: EventWhenRequestSchema
})

export type CreateEventRequest = z.input<typeof CreateEventRequestSchema>

/** Fields of an event that can be emptied. */
export enum ClearableEventField {
  PLACE = "place",
  SOURCE = "source"
}

/** Sets some fields and empties others; fields it doesn't mention stay as they are. */
export const UpdateEventRequestSchema = z.strictObject({
  set: EditableFieldsSchema.partial().default({}),
  clear: z.array(z.enum(ClearableEventField)).default([])
})

export type UpdateEventRequest = z.input<typeof UpdateEventRequestSchema>

export const UndoEventRequestSchema = z.strictObject({
  /** The version the change to undo brought the event to. */
  version: z.number().int().min(1)
})

/** Events touching any day from `from` to `to`, both included: the next seven days from today if not given. */
export const ListEventsQuerySchema = z
  .object({
    from: IsoDateSchema.optional(),
    to: IsoDateSchema.optional(),
    /** A domain's prefix or id. */
    domain: z.string().optional()
  })
  .refine(({ from, to }) => from === undefined || to === undefined || to >= from, {
    error: "`to` should be on or after `from`.",
    path: ["to"]
  })

export type ListEventsQuery = z.input<typeof ListEventsQuerySchema>
