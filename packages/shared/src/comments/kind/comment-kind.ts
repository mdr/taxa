import { ActivityType } from "../../activity/activity.ts"
import { KeyRule, KindName, ScopeType, type Kind } from "../../kinds/kind.ts"
import { COMMENT_FIELDS, type CommentState } from "./comment-fields.ts"
import { COMMENT_OPERATIONS } from "./comment-operations.ts"

/** Comments, as a synced kind: seen by whoever can see their task, and deleted without a bin. */
export const COMMENT_KIND: Kind<CommentState> = {
  name: KindName.COMMENT,
  noun: "comment",
  format: 1,
  key: KeyRule.ID,
  deletion: { bin: false },
  scope: { type: ScopeType.PARENT, parent: KindName.TASK, field: "taskId" },
  fields: COMMENT_FIELDS,
  operations: COMMENT_OPERATIONS,
  history: {
    created: ActivityType.COMMENT_ADDED,
    deleted: ActivityType.COMMENT_DELETED,
    restored: ActivityType.COMMENT_RESTORED,
    undone: ActivityType.COMMENT_EDITED,
    undoneAs: {}
  }
}
