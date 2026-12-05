import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import type { Event, UpdateEventRequest } from "@taxa/shared/events/event"
import { EventOp } from "@taxa/shared/events/kind/event-operations"
import { CoreOp, KindName } from "@taxa/shared/kinds/kind"
import type { Logger } from "@taxa/shared/telemetry/log"
import type { Version } from "@taxa/shared/units"
import type { Made, StoreChanges } from "../../store/store-service.ts"
import type { EventCache } from "./event-cache.ts"
import { problemMessage } from "../../api/problem-message.ts"
import { AbstractService } from "../../services/abstract-service.ts"
import type { Analytics } from "../../telemetry/analytics.ts"
import { ANALYTICS_CODES, LOG_CODES, type WebLogCode } from "../../telemetry/codes.ts"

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
  /** Text fields as the writer had them when they began: what the change is merged from. */
  base?: Record<string, string>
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

export interface EventPageState {
  /** Why the last change didn't happen, until the next. */
  problem: string | undefined
}

interface EventPageActions {
  /** Makes the change, after any still being made; the event as it then is, or undefined if refused. */
  change: (event: Event, change: EventChange) => Promise<Event | undefined>
}

/**
 * The changes an event's page makes to it, through the store: shown at once,
 * queued on the device, and sent when the server can be reached. They're
 * made one at a time, each on what the one before left; one refused, here
 * or by the server, leaves a problem to show.
 */
export class EventPageService extends AbstractService<EventPageState> implements EventPageActions {
  readonly #store: StoreChanges
  readonly #cache: EventCache
  readonly #analytics: Analytics
  readonly #logger: Logger<WebLogCode>
  #last: Promise<unknown> = Promise.resolve()

  constructor(store: StoreChanges, cache: EventCache, analytics: Analytics, logger: Logger<WebLogCode>) {
    super({ problem: undefined })
    this.#store = store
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
      const made = await this.#send(base, change)
      const latest = made.value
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
      this.#store.answer(made.id).then(
        () => this.#cache.refreshed(latest.id),
        (error: unknown) => {
          if (error instanceof TaxaApiError) this.#refused(event, change, error)
        }
      )
      return latest
    } catch (error) {
      this.#refused(event, change, error)
      return undefined
    }
  }

  #refused(event: Event, change: EventChange, error: unknown): void {
    this.#logger.warn(LOG_CODES.event.changeRefused, "a change to an event was refused", {
      eventId: event.id,
      change: change.type,
      problem: error instanceof TaxaApiError ? error.problem.type : error instanceof Error ? error.name : typeof error
    })
    this.setState({ problem: problemMessage(error) })
  }

  #send(event: Event, change: EventChange): Promise<Made<KindName.EVENT>> {
    const make = (type: string, request: unknown = {}): Promise<Made<KindName.EVENT>> =>
      this.#store.change(KindName.EVENT, type, event.id, request)
    switch (change.type) {
      case EventChangeType.UPDATE:
        return this.#store.change(KindName.EVENT, EventOp.UPDATE, event.id, change.request, { base: change.base })
      case EventChangeType.DELETE:
        return make(CoreOp.DELETE)
      case EventChangeType.RESTORE:
        return make(CoreOp.RESTORE)
      case EventChangeType.UNDO:
        // A change from the timeline: only the server knows what it was, so it needs a connection.
        return make(CoreOp.UNDO, { version: change.version })
    }
  }
}
