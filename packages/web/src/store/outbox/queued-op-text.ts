import { ProblemType } from "@taxa/shared/api/problem"
import { CoreOp, isOp, KindName } from "@taxa/shared/kinds/kind"
import type { QueuedOp } from "./queued-op.ts"
import type { Records } from "../store-records.ts"

/** The text a request carries that someone wrote, wherever it is in it. */
const WRITTEN = ["title", "notes", "appendNotes", "body", "note", "place", "text"]

const writtenIn = (value: unknown, found: string[] = []): string[] => {
  if (typeof value !== "object" || !value) return found
  for (const [key, inner] of Object.entries(value)) {
    if (typeof inner === "string" && WRITTEN.includes(key) && inner.trim()) found.push(inner)
    else if (typeof inner === "object") writtenIn(inner, found)
  }
  return found
}

/** Whether a change holds anything someone wrote or made, that'd be lost if it were dropped: not a tick or an undo. */
export const holdsWriting = (op: QueuedOp): boolean => isOp(op.type, "CREATE") || writtenIn(op.request).length > 0

/** What someone wrote in a change, to copy before it's discarded: its text, or the request as it was if it has none. */
export const writtenText = (op: QueuedOp): string => {
  const written = writtenIn(op.request)
  return written.length > 0 ? written.join("\n\n") : JSON.stringify(op.request, undefined, 2)
}

const quoted = (text: unknown): string => (typeof text === "string" && text ? ` “${text}”` : "")

const taskText = (op: QueuedOp, records: Records | undefined): string => {
  const task = records?.[KindName.TASK].get(op.record)
  if (isOp(op.type, "CREATE"))
    return `Adding the task${quoted((op.request as { title?: unknown }).title ?? task?.title)}`
  const named = task ? ` ${task.ref} ${task.title}` : op.named ? ` ${op.named}` : " a task"
  if (isOp(op.type, CoreOp.DELETE)) return `Deleting${named}`
  if (isOp(op.type, CoreOp.UNDO)) return `An undo on${named}`
  return `A change to${named}`
}

/** A queued change, as a person would name it: "Adding the task “Fix the tap”", "A change to H-12 Fix the tap". */
export const opText = (op: QueuedOp, records: Records | undefined): string => {
  const request = op.request as { title?: unknown; body?: unknown } | undefined
  const adding = isOp(op.type, "CREATE")
  switch (op.kind) {
    case KindName.TASK:
      return taskText(op, records)
    case KindName.COMMENT:
      return adding ? `A comment${quoted(request?.body)}` : "A change to a comment"
    case KindName.EVENT: {
      const event = records?.[KindName.EVENT].get(op.record)
      return adding
        ? `Adding the event${quoted(request?.title)}`
        : `A change to the event${quoted(event?.title ?? op.named)}`
    }
    case KindName.DAY_PLAN:
      return `The order of the plan for ${op.record.split("/")[1] ?? "a day"}`
    case KindName.SESSION:
      return adding ? "Starting a session" : "A change to a session"
  }
}

/** Why the server wouldn't take it, said plainly where its own words name things by id. */
export const parkedWhy = (op: QueuedOp): string =>
  op.parked?.type === ProblemType.NOT_FOUND ? `It's ${GONE}` : (op.parked?.message ?? "")

/** Said of a record a change can't reach. */
export const GONE = "been deleted for good, or you can no longer see it."
