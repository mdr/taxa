import { ProblemType } from "@taxa/shared/api/problem"
import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import { EventSchema, type Event, type UpdateEventRequest } from "@taxa/shared/events/event"
import type { EventId } from "@taxa/shared/ids"
import type { Logger } from "@taxa/shared/telemetry/log"
import type { Version } from "@taxa/shared/units"
import type { EventCache } from "./event-cache.ts"
import { problemMessage } from "../../api/problem-message.ts"
import { AbstractService } from "../../services/abstract-service.ts"
import type { Analytics } from "../../telemetry/analytics.ts"
import { ANALYTICS_CODES, LOG_CODES, type WebLogCode } from "../../telemetry/codes.ts"

export const EVENT_CONFLICT_NOTICE =
  "This event was changed elsewhere just now (by an agent, someone else or another tab), so your change wasn't saved. This is the event as it is now: make your change again if you still want it."

export enum EventChangeType {
  UPDATE = "UPDATE",
  DELETE = "DELETE",
  RESTORE = "RESTORE",
  /** Takes back the change that brought it to a version. */
  UNDO = "UNDO"
}

interface EventUpdate {
  type: EventChangeType.UPDATE
  request: UpdateEventRequest
}

interface EventDeletion {
  type: EventChangeType.DELETE
}

interface EventRestoration {
  type: EventChangeType.RESTORE
}

interface EventUndo {
  type: EventChangeType.UNDO
  version: Version
}

export type EventChange = EventUpdate | EventDeletion | EventRestoration | EventUndo

/** The API's event changes, as TaxaClient makes them. */
export interface EventChangesApi {
  updateEvent: (id: EventId, request: UpdateEventRequest, ifMatch?: Version) => Promise<Event>
  deleteEvent: (id: EventId, ifMatch?: Version) => Promise<Event>
  restoreEvent: (id: EventId) => Promise<Event>
  undoEvent: (id: EventId, version: Version) => Promise<Event>
  event: (id: EventId) => Promise<Event>
}

export interface EventPageState {
  /** Why the last change didn't happen, until the next. */
  problem: string | undefined
}

interface EventPageActions {
  /** Makes the change, after any still being made; the event as it then is, or undefined if refused. */
  change: (event: Event, change: EventChange) => Promise<Event | undefined>
}

/**
 * The changes an event's page makes to it. They go one at a time, each based
 * on the latest version the page has seen, so none silently overwrites one
 * it hasn't; a refused change leaves a problem to show.
 */
export class EventPageService extends AbstractService<EventPageState> implements EventPageActions {
  readonly #api: EventChangesApi
  readonly #cache: EventCache
  readonly #analytics: Analytics
  readonly #logger: Logger<WebLogCode>
  #last: Promise<unknown> = Promise.resolve()

  constructor(api: EventChangesApi, cache: EventCache, analytics: Analytics, logger: Logger<WebLogCode>) {
    super({ problem: undefined })
    this.#api = api
    this.#cache = cache
    this.#analytics = analytics
    this.#logger = logger
  }

  readonly change = (event: Event, change: EventChange): Promise<Event | undefined> => {
    const made = this.#last.then(() => this.#make(event, change))
    this.#last = made
    return made
  }

  /** Never rejects, so a refused change doesn't stop the ones queued behind it. */
  async #make(event: Event, change: EventChange): Promise<Event | undefined> {
    this.setState({ problem: undefined })
    const base = this.#cache.latest(event.id) ?? event
    try {
      const latest = await this.#send(base, change)
      this.#analytics.track(
        change.type === EventChangeType.UNDO ? ANALYTICS_CODES.event.undone : ANALYTICS_CODES.event.changed,
        `changed the event ${latest.id}`,
        {
          eventId: latest.id,
          change: change.type,
          ...(change.type === EventChangeType.UPDATE && {
            fields: [...Object.keys(change.request.set ?? {}), ...(change.request.clear ?? [])].join(",")
          })
        }
      )
      await this.#cache.show(latest)
      return latest
    } catch (error) {
      this.#logger.warn(LOG_CODES.event.changeRefused, "a change to an event was refused", {
        eventId: event.id,
        change: change.type,
        problem: error instanceof TaxaApiError ? error.problem.type : error instanceof Error ? error.name : typeof error
      })
      // A change based on an old version comes back with the event as it is; an undo refused says why itself.
      const current =
        error instanceof TaxaApiError && error.problem.type === ProblemType.VERSION_CONFLICT
          ? EventSchema.safeParse(error.problem.current)
          : undefined
      if (current?.success) {
        this.setState({ problem: EVENT_CONFLICT_NOTICE })
        await this.#cache.show(current.data)
        return undefined
      }
      this.setState({ problem: problemMessage(error) })
      // It may have been made all the same, or the page be behind: look again, for the next change to build on.
      await this.#refresh(event.id)
      return undefined
    }
  }

  async #refresh(id: EventId): Promise<void> {
    try {
      await this.#cache.show(await this.#api.event(id))
    } catch {
      // Still unreachable: the page shows what it last knew.
    }
  }

  #send(event: Event, change: EventChange): Promise<Event> {
    switch (change.type) {
      case EventChangeType.UPDATE:
        return this.#api.updateEvent(event.id, change.request, event.version)
      case EventChangeType.DELETE:
        return this.#api.deleteEvent(event.id, event.version)
      case EventChangeType.RESTORE:
        return this.#api.restoreEvent(event.id)
      case EventChangeType.UNDO:
        return this.#api.undoEvent(event.id, change.version)
    }
  }
}
