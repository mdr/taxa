import { parseCommentLookup } from "../comments/comment-ref.ts"
import { parseEventLookup } from "../events/event-ref.ts"
import { parseTaskLookup } from "../tasks/task-ref.ts"
import { KindName } from "./kind.ts"

/**
 * The kinds of record a reference could name: `H-142` a task, `H-E7` an
 * event, `H-142/3` a comment, and a UUID any of them, so it takes asking.
 */
export const kindsNamedBy = (text: string): KindName[] =>
  [
    { kind: KindName.TASK, lookup: parseTaskLookup(text) },
    { kind: KindName.EVENT, lookup: parseEventLookup(text) },
    { kind: KindName.COMMENT, lookup: parseCommentLookup(text) }
  ].flatMap(({ kind, lookup }) => (lookup ? [kind] : []))
