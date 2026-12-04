import { eq } from "drizzle-orm"
import { z } from "zod"
import { CommentWithChangeSchema } from "@taxa/shared/comments/comment"
import { CommentOp } from "@taxa/shared/comments/kind/comment-operations"
import { commentId, uuidv7, type TaskId } from "@taxa/shared/ids"
import { COMMENT_SERVER_KIND } from "../comments/comment-server-kind.ts"
import { comments } from "../database/schema.ts"
import { applyWithin } from "../kinds/apply-op.ts"
import type { OpRun } from "../kinds/server-kind.ts"
import type { Version } from "@taxa/shared/units"

const CommentedSchema = z.object({ comment: CommentWithChangeSchema })

/** The comment a change was asked to come with, saved as a nested operation and linked to the version the change made; with no version, because it changed nothing, an ordinary comment. */
export const commentWithChange = async (
  run: OpRun,
  task: TaskId,
  version: Version | undefined,
  request: unknown
): Promise<void> => {
  const { comment } = CommentedSchema.parse(request)
  if (comment === undefined) return
  const id = commentId(uuidv7(run.now))
  await applyWithin(run, COMMENT_SERVER_KIND, {
    id: undefined,
    type: CommentOp.CREATE,
    record: id,
    request: { task, body: comment },
    ifMatch: undefined,
    seen: undefined
  })
  if (version !== undefined) await run.tx.update(comments).set({ withVersion: version }).where(eq(comments.id, id))
}
