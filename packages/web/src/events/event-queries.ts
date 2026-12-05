import { useMutation, useQuery, type UseMutationResult, type UseQueryResult } from "@tanstack/react-query"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { Activity } from "@taxa/shared/activity/activity"
import type { CreateEventRequest, Event } from "@taxa/shared/events/event"
import type { EventId } from "@taxa/shared/ids"
import { queryKeys } from "../api/query-keys.ts"
import { taxaApi } from "../api/taxa-api.ts"
import { useMemo } from "react"
import { KindName } from "@taxa/shared/kinds/kind"
import { realClock } from "@taxa/shared/clock"
import { EventOp } from "@taxa/shared/events/kind/event-operations"
import { uuidv7 } from "@taxa/shared/ids"
import { eventsTouching } from "@taxa/shared/events/event-listing"
import { appStore } from "../store/app-store.ts"
import { failed, loaded, LOADING, useRecords, type Loaded } from "../store/store-hooks.ts"

/** The events touching any day from `from` to `to`, whole days first on each day, then by time: from the page's copy. */
export const useEvents = (from: IsoDate, to: IsoDate): Loaded<Event[]> => {
  const events = useRecords(KindName.EVENT)
  return useMemo(() => (events ? loaded(eventsTouching(events.values(), { from, to })) : LOADING), [events, from, to])
}

/** Adds an event: shown at once, with an id chosen here, and sent when the server can be reached. */
export const useAddEvent = (): UseMutationResult<Event, Error, CreateEventRequest> =>
  useMutation({
    mutationFn: async (request) =>
      (await appStore.change(KindName.EVENT, EventOp.CREATE, request.id ?? uuidv7(realClock.now()), request)).value
  })

/** An event, deleted or not, by ref or id: from the page's copy, or asked of the server if it's not there yet. */
export const useEvent = (id: EventId): Loaded<Event> => {
  const events = useRecords(KindName.EVENT)
  const stored = useMemo(() => {
    const wanted = id.toUpperCase()
    return events && [...events.values()].find((event) => event.id === id || event.ref.toUpperCase() === wanted)
  }, [events, id])
  const fetched = useQuery({
    queryKey: queryKeys.event(id),
    queryFn: () => taxaApi.event(id),
    enabled: events !== undefined && stored === undefined
  })
  if (!events) return LOADING
  if (stored) return loaded(stored)
  if (fetched.isError) return failed(fetched.error)
  return fetched.data ? loaded(fetched.data) : LOADING
}

/** Every change to an event, oldest first. */
export const useEventActivity = (id: EventId): UseQueryResult<Activity[]> =>
  useQuery({ queryKey: queryKeys.eventActivity(id), queryFn: () => taxaApi.eventActivity(id) })
