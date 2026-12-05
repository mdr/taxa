import type { QueryClient } from "@tanstack/react-query"
import type { Event } from "@taxa/shared/events/event"
import type { EventId } from "@taxa/shared/ids"
import { queryKeys } from "../../api/query-keys.ts"
import { KindName } from "@taxa/shared/kinds/kind"
import type { StoreService } from "../../store/store-service.ts"

/** What the page knows of an event: the latest version it has seen, and how to show a newer one. */
export interface EventCache {
  latest: (id: EventId) => Event | undefined
  show: (event: Event) => Promise<void>
}

/** The cache over the page's copy, and the event's timeline, still asked of the server. */
export const storeEventCache = (store: StoreService, queryClient: QueryClient): EventCache => ({
  latest: (id) => store.state.records?.[KindName.EVENT].get(id),
  show: async (event) => {
    // The copy never takes an older version over a newer: answers can come back out of order.
    store.put(KindName.EVENT, event.id, event)
    await queryClient.invalidateQueries({ queryKey: queryKeys.eventActivity(event.id) })
  }
})
