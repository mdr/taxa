import type { EventId } from "@taxa/shared/ids"

/** Where an event's page is. */
export const eventPath = (id: EventId): string => `/events/${id}`
