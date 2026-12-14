import type { EventRef } from "@taxa/shared/events/event-ref"
import type { TaskRef } from "@taxa/shared/tasks/task-ref"

const site = (web: string): string => web.replace(/\/+$/, "")

/** Where a task is in the web app at `web`. */
export const taskUrl = (web: string, ref: TaskRef): string => `${site(web)}/tasks/${ref}`

/** Where an event is in the web app at `web`. */
export const eventUrl = (web: string, ref: EventRef): string => `${site(web)}/events/${ref}`
