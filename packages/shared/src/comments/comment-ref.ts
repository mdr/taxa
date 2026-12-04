import { z } from "zod"
import { CommentIdSchema, type CommentId } from "../ids.ts"
import { parseTaskLookup, type TaskLookup, type TaskRef } from "../tasks/task-ref.ts"
import type { CommentNumber } from "../units.ts"

/** How a comment is named to people: its task's ref and its number among the task's comments, `H-142/3`. */
export const CommentRefSchema = z
  .string()
  .regex(/^[A-Z]{1,5}-[1-9]\d*\/[1-9]\d*$/)
  .brand<"CommentRef">()
export type CommentRef = z.infer<typeof CommentRefSchema>

/** A comment's ref, from its task's. */
export const formatCommentRef = (task: TaskRef, number: CommentNumber): CommentRef =>
  CommentRefSchema.parse(`${task}/${number}`)

/** How to find a comment someone named. */
export type CommentLookup =
  | { type: "ID"; id: CommentId }
  | { type: "NUMBERED"; task: TaskLookup; number: CommentNumber }

const NUMBERED = /^([^/]+)\/(\d+)$/

/** A comment named as `H-142/3` (or `142/3`) or its UUID. */
export const parseCommentLookup = (text: string): CommentLookup | undefined => {
  const trimmed = text.trim()
  const id = CommentIdSchema.safeParse(trimmed.toLowerCase())
  if (id.success) return { type: "ID", id: id.data }
  const numbered = NUMBERED.exec(trimmed)
  if (!numbered) return undefined
  const task = parseTaskLookup(numbered[1]!)
  const number = Number(numbered[2])
  return task && Number.isSafeInteger(number) && number > 0 ? { type: "NUMBERED", task, number } : undefined
}
