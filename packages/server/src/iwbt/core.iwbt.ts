import { taskId, uuidv7 } from "@taxa/shared/ids"
import { ChecklistChangeType } from "@taxa/shared/tasks/checklist"
import { TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import { Priority } from "@taxa/shared/tasks/task"
import { TASK_SERVER_KIND } from "../tasks/task-server-kind.ts"
import { describeKind } from "../test-support/kind-kit/describe-kind.ts"

const MONDAY = Date.UTC(2026, 0, 5, 9, 0)

/** In Home, which Matt and Jo share, and filed: both see it. */
const FILED = { title: "Fix the tap", domain: "H", inbox: false }

describeKind(TASK_SERVER_KIND, {
  world: async (server) => {
    const member = await server.user("Matt")
    const home = await member.addDomain("Home", "H")
    const colleague = await server.user("Jo")
    await server.shareDomain(home.id, colleague)
    const outsider = await server.user("Sam")
    await outsider.addDomain("Sam's", "S")
    return { member, colleague, outsider }
  },
  newId: () => taskId(uuidv7(MONDAY)),
  create: { type: TaskOp.CREATE, request: FILED },
  // In Matt's Inbox, which only he sees.
  narrowed: (request) => ({ ...(request as object), inbox: true }),
  change: { type: TaskOp.UPDATE, request: () => ({ set: { priority: Priority.HIGH, notes: "Washer, probably." } }) },
  // Making a checklist item a task makes another record, as a nested operation.
  withEffects: {
    type: TaskOp.CHECKLIST,
    name: "an item made a task",
    from: { ...FILED, title: "Move giving to my name", checklist: ["Oxfam"] },
    request: (task) => ({ type: ChecklistChangeType.MAKE_TASK, item: task.checklist[0]?.id })
  },
  clash: {
    type: TaskOp.UPDATE,
    field: "due",
    ours: { set: { due: "2026-01-08" } },
    theirs: { set: { due: "2026-01-09" } },
    elsewhere: { set: { priority: Priority.HIGH } }
  }
})
