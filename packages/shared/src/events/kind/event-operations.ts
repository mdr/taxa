import type { z } from "zod"
import { ActivityType } from "../../activity/activity.ts"
import type { DomainId } from "../../ids.ts"
import { changesBetween, changesFromNothing } from "../../kinds/changes.ts"
import type { ChangingOperation, CreatingOperation } from "../../kinds/operation.ts"
import { CreateEventRequestSchema, Firmness, UpdateEventRequestSchema } from "../event.ts"
import { EVENT_FIELDS, normalWhen, type EventState } from "./event-fields.ts"

export enum EventOp {
  CREATE = "CREATE",
  UPDATE = "UPDATE"
}

type CreateEvent = z.infer<typeof CreateEventRequestSchema>
type UpdateEvent = z.infer<typeof UpdateEventRequestSchema>

/** A new event with its domain found: by id, not as typed. */
type ResolvedCreate = Omit<CreateEvent, "id" | "domain"> & { domainId: DomainId }

type ResolvedUpdate = Omit<UpdateEvent, "set"> & {
  set: Omit<UpdateEvent["set"], "domain"> & { domainId: DomainId | undefined }
}

const create: CreatingOperation<EventState, CreateEvent, ResolvedCreate> = {
  request: CreateEventRequestSchema,
  creates: true,
  activity: ActivityType.EVENT_ADDED,
  effects: false,
  offline: true,
  apply: ({ domainId, title, notes, place, when, firmness, source }) => {
    const state: EventState = {
      domainId,
      title,
      notes: notes ?? "",
      place,
      when: normalWhen(when),
      firmness: firmness ?? Firmness.FIRM,
      source
    }
    return { state, changes: changesFromNothing(EVENT_FIELDS, state) }
  }
}

const update: ChangingOperation<EventState, UpdateEvent, ResolvedUpdate> = {
  request: UpdateEventRequestSchema,
  creates: false,
  activity: ActivityType.EVENT_CHANGED,
  effects: false,
  offline: true,
  apply: ({ state }, { set: { domainId, when, ...fields }, clear }) => {
    const after: EventState = {
      ...state,
      ...fields,
      ...(domainId && { domainId }),
      ...(when && { when: normalWhen(when) }),
      ...Object.fromEntries(clear.map((field) => [field, undefined]))
    }
    return { state: after, changes: changesBetween(EVENT_FIELDS, state, after) }
  }
}

/** What can be done to an event, besides what the core does to anything: delete, restore, undo. */
export const EVENT_OPERATIONS = { [EventOp.CREATE]: create, [EventOp.UPDATE]: update }
