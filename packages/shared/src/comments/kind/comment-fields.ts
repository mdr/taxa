import { KindName, MergeRule, type FieldRule } from "../../kinds/kind.ts"
import type { TaskId } from "../../ids.ts"

/** What a comment says, apart from its identity and bookkeeping: what edits change. */
export interface CommentState {
  /** The task it's on, for good. */
  taskId: TaskId
  body: string
}

/** Each of a comment's fields: how it merges, and what people call it. */
export const COMMENT_FIELDS: Record<keyof CommentState, FieldRule> = {
  taskId: { rule: MergeRule.VALUE, label: "task", references: KindName.TASK },
  body: { rule: MergeRule.TEXT, label: "text" }
}
