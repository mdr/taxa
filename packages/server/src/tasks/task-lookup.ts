import { ProblemType } from "@taxa/shared/api/problem"
import { parseTaskLookup, type TaskLookup } from "@taxa/shared/tasks/task-ref"
import { ProblemError } from "../http/problem-error.ts"

/** A task as someone named it: by ref, by number, or by id. */
export const lookupOf = (text: string): TaskLookup => {
  const ref = parseTaskLookup(text)
  if (!ref)
    throw new ProblemError(
      ProblemType.INVALID_REQUEST,
      `${JSON.stringify(text)} isn't a task: try H-142, 142 or an id.`
    )
  return ref
}
