import { describe, expect, it } from "vite-plus/test"
import { ActivityType } from "../../activity/activity.ts"
import { taskId, userId } from "../../ids.ts"
import type { Held, OpContext } from "../../kinds/operation.ts"
import { reverted, RevertType } from "../../kinds/revert.ts"
import type { CommentState } from "./comment-fields.ts"
import { COMMENT_KIND } from "./comment-kind.ts"
import { COMMENT_OPERATIONS, CommentOp } from "./comment-operations.ts"

const CONTEXT: OpContext = {
  newId: () => "0190a1b2-0000-7000-8000-0000000000ff",
  actor: { userId: userId("0190a1b2-0000-7000-8000-000000000001"), agentId: undefined, agentContext: undefined },
  today: "2026-01-05",
  now: Date.UTC(2026, 0, 5, 9)
}

const POSTED: CommentState = { taskId: taskId("0190a1b2-0000-7000-8000-0000000000aa"), body: "Sold on eBay." }

const held = (state: CommentState): Held<CommentState> => ({
  state,
  version: 1,
  deletedAt: undefined,
  uncreated: false,
  name: "that comment"
})

const edit = COMMENT_OPERATIONS[CommentOp.EDIT]
const edited = edit.apply(held(POSTED), { body: "Sold on eBay and posted." }, CONTEXT)

describe("a comment's edit", () => {
  it("changes only its body, and is taken back to the words before", () => {
    expect(edited.changes).toEqual({ body: { from: "Sold on eBay.", to: "Sold on eBay and posted." } })
    const undone = reverted(
      COMMENT_KIND,
      held(edited.state),
      { type: ActivityType.COMMENT_EDITED, changes: edited.changes },
      CONTEXT
    )
    expect(undone).toMatchObject({ type: RevertType.REVERTED, outcome: { state: POSTED } })
  })

  it("isn't taken back over a later edit", () => {
    const later = { ...edited.state, body: "Sold, posted, and paid." }
    const change = { type: ActivityType.COMMENT_EDITED, changes: edited.changes }
    expect(reverted(COMMENT_KIND, held(later), change, CONTEXT)).toEqual({
      type: RevertType.CHANGED_SINCE,
      fields: ["body"]
    })
  })
})
