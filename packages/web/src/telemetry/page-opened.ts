import { parseEventLookup } from "@taxa/shared/events/event-ref"
import type { LogFields } from "@taxa/shared/telemetry/log"

export enum Page {
  INBOX = "INBOX",
  IN_PROGRESS = "IN_PROGRESS",
  TODAY = "TODAY",
  PLAN_TODAY = "PLAN_TODAY",
  SOON = "SOON",
  SOMEDAY = "SOMEDAY",
  SESSION = "SESSION",
  SESSION_SUMMARY = "SESSION_SUMMARY",
  BIN = "BIN",
  DOMAIN = "DOMAIN",
  TASK = "TASK",
  TASK_HISTORY = "TASK_HISTORY",
  EVENT = "EVENT",
  NOT_FOUND = "NOT_FOUND"
}

/** The pages that are each at one address. */
const FIXED: Partial<Record<string, Page>> = {
  "/": Page.INBOX,
  "/in-progress": Page.IN_PROGRESS,
  "/today": Page.TODAY,
  "/today/plan": Page.PLAN_TODAY,
  "/soon": Page.SOON,
  "/someday": Page.SOMEDAY,
  "/session": Page.SESSION,
  "/bin": Page.BIN
}

/** Which page a location is, with the domain, task or event it's about, for analytics. */
export const pageOpened = (location: string): LogFields => {
  const fixed = FIXED[location]
  if (fixed !== undefined) return { page: fixed }
  const [, section, name, part] = location.split("/")
  if (section === "domains" && name) return { page: Page.DOMAIN, domainPrefix: name.toUpperCase() }
  if (section === "tasks" && name && part === "history") return { page: Page.TASK_HISTORY, taskRef: name.toUpperCase() }
  if (section === "tasks" && name) return { page: Page.TASK, taskRef: name.toUpperCase() }
  if (section === "events" && name) {
    return parseEventLookup(name)?.type === "NUMBER"
      ? { page: Page.EVENT, eventRef: name.toUpperCase() }
      : { page: Page.EVENT, eventId: name }
  }
  if (section === "sessions" && name) return { page: Page.SESSION_SUMMARY, sessionId: name }
  return { page: Page.NOT_FOUND }
}
