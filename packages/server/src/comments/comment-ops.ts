import { CommentOp } from "@taxa/shared/comments/kind/comment-operations"
import type { AddCommentRequest, Comment } from "@taxa/shared/comments/comment"
import { commentId, uuidv7 } from "@taxa/shared/ids"
import type { CoreOp } from "@taxa/shared/kinds/kind"
import type { Instant } from "@taxa/shared/units"
import type { Caller } from "../auth/caller.ts"
import type { Core } from "../kinds/apply-op.ts"
import { opDoor, type Asking } from "../kinds/op-door.ts"
import { COMMENT_SERVER_KIND } from "./comment-server-kind.ts"

/** One operation on a comment; the comment as it is afterwards. */
export const commentOp = (
  core: Core,
  caller: Caller,
  type: CommentOp | CoreOp,
  record: string,
  request: unknown,
  now: Instant,
  asking: Asking
): Promise<Comment> => opDoor(core, caller, COMMENT_SERVER_KIND, type, record, request, now, asking)

/** A new comment on a task, with the id its maker chose or one made here. */
export const addComment = (
  core: Core,
  caller: Caller,
  task: string,
  request: AddCommentRequest,
  now: Instant,
  asking: Asking
): Promise<Comment> =>
  commentOp(core, caller, CommentOp.CREATE, request.id ?? commentId(uuidv7(now)), { ...request, task }, now, asking)
