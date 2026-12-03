import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult
} from "@tanstack/react-query"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { Activity } from "@taxa/shared/activity/activity"
import type { CreateEventRequest, Event } from "@taxa/shared/events/event"
import type { EventId } from "@taxa/shared/ids"
import { queryKeys } from "../api/query-keys.ts"
import { taxaApi } from "../api/taxa-api.ts"

/** The events touching any day from `from` to `to`, whole days first on each day, then by time. */
export const useEvents = (from: IsoDate, to: IsoDate): UseQueryResult<Event[]> =>
  useQuery({ queryKey: queryKeys.events(from, to), queryFn: () => taxaApi.events({ from, to }) })

export const useAddEvent = (): UseMutationResult<Event, Error, CreateEventRequest> => {
  const queryClient = useQueryClient()
  return useMutation({
    // A fresh key per event, so a retried request can't add it twice.
    mutationFn: (request) => taxaApi.addEvent(request, crypto.randomUUID()),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.allEvents })
  })
}

/** An event, deleted or not. */
export const useEvent = (id: EventId): UseQueryResult<Event> =>
  useQuery({ queryKey: queryKeys.event(id), queryFn: () => taxaApi.event(id) })

/** Every change to an event, oldest first. */
export const useEventActivity = (id: EventId): UseQueryResult<Activity[]> =>
  useQuery({ queryKey: queryKeys.eventActivity(id), queryFn: () => taxaApi.eventActivity(id) })
