import type { QueryClient } from "@tanstack/react-query"
import type { Event } from "@taxa/shared/events/event"
import type { EventId } from "@taxa/shared/ids"
import { queryKeys } from "../../api/query-keys.ts"
import { KindName } from "@taxa/shared/kinds/kind"
import type { StoreService } from "../../store/store-service.ts"

/** What the page knows of an event: each as it's shown, and its timeline, still asked of the server. */
export interface EventCache {
  latest: (id: EventId) => Event | undefined
  /** Asks again for an event's timeline, once the server's taken a change to it. */
  refreshed: (id: EventId) => Promise<void>
}

export const storeEventCache = (store: Pick<StoreService, "state">, queryClient: QueryClient): EventCache => ({
  latest: (id) => store.state.records?.[KindName.EVENT].get(id),
  refreshed: async (id) => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.eventActivity(id) })
  }
})
