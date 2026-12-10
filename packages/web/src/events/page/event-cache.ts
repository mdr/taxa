import type { QueryClient } from "@tanstack/react-query"
import type { Event } from "@taxa/shared/events/event"
import type { EventId } from "@taxa/shared/ids"
import { queryKeys } from "../../api/query-keys.ts"

/** What the page knows of an event: the latest version it has seen, and how to show a newer one. */
export interface EventCache {
  latest: (id: EventId) => Event | undefined
  show: (event: Event) => Promise<void>
}

/** The cache over TanStack Query's: the event on its page, its timeline, and the lists it's in. */
export const queryEventCache = (queryClient: QueryClient): EventCache => ({
  latest: (id) => queryClient.getQueryData<Event>(queryKeys.event(id)),
  show: async (event) => {
    // Never an older version over a newer: answers can come back out of order.
    queryClient.setQueryData<Event>(queryKeys.event(event.id), (shown) =>
      shown === undefined || shown.version <= event.version ? event : shown
    )
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.eventActivity(event.id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.allEvents })
    ])
  }
})
