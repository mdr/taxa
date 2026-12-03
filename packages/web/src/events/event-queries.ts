import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult
} from "@tanstack/react-query"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { CreateEventRequest, Event } from "@taxa/shared/events/event"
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
