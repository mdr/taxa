import type { TimeZone } from "@taxa/shared/dates/plain-date"
import { SessionOutcome, type Session } from "@taxa/shared/sessions/session"
import { localTime } from "./local-time.ts"

const OUTCOME_TEXT: Record<SessionOutcome, string> = {
  [SessionOutcome.DONE]: "done",
  [SessionOutcome.STOPPED]: "stopped"
}

const minutesText = (ms: number): string => `${Math.round(ms / 60_000)} min`

/** A session: when it runs, then its tasks in order with the time planned, the time spent and how each went. */
export const sessionText = (session: Session, timeZone: TimeZone): string => {
  const state = session.endedAt === undefined ? `until ${localTime(session.endsAt, timeZone)}` : "ended"
  const items = session.items.map(({ task, minutes, spentMs, outcome }, index) => {
    const notes = [
      `${minutes} min planned`,
      ...(spentMs > 0 ? [`${minutesText(spentMs)} spent`] : []),
      ...(outcome === undefined ? [] : [OUTCOME_TEXT[outcome]]),
      ...(session.current?.taskId === task.id ? ["working on it now"] : [])
    ]
    return `${String(index + 1).padStart(2)}. ${task.ref}  ${task.title}  (${notes.join(", ")})`
  })
  return [`Session ${state}  id ${session.id}  version ${session.version}`, ...items].join("\n")
}
