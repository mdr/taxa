import { commentId, taskId, uuidv7 } from "@taxa/shared/ids"
import { CommentOp } from "@taxa/shared/comments/kind/comment-operations"
import { COMMENT_SERVER_KIND } from "../comments/comment-server-kind.ts"
import { describeKind } from "../test-support/kind-kit/describe-kind.ts"

const MONDAY = Date.UTC(2026, 0, 5, 9, 0)

/** The task every comment is on, in Home, filed. */
const TAP = taskId(uuidv7(MONDAY))

describeKind(COMMENT_SERVER_KIND, {
  // A comment is its author's to change, and so is it their agent's: the agent writes it, and the person, who
  // can change any of their agent's, is the one who comes after.
  world: async (server) => {
    const person = await server.user("Matt")
    await person.addDomain("Home", "H")
    await person.client.createTask({ id: TAP, title: "Fix the tap", domain: "H", inbox: false })
    const member = await person.agent("Claude Code")
    const outsider = await server.user("Sam")
    await outsider.addDomain("Sam's", "S")
    return { member, colleague: person, outsider }
  },
  newId: () => commentId(uuidv7(MONDAY)),
  create: { type: CommentOp.CREATE, request: { task: TAP, body: "Rang the plumber." } },
  operations: [{ type: CommentOp.EDIT, request: () => ({ body: "Rang the plumber: he'll call back Thursday." }) }],
  clash: {
    type: CommentOp.EDIT,
    field: "body",
    ours: { body: "Fix the washer." },
    theirs: { body: "Replace the tap." }
  }
})
