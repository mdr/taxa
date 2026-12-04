import { taskId, uuidv7 } from "@taxa/shared/ids"
import type { CoreOp } from "@taxa/shared/kinds/kind"
import { TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import type { CreateTaskRequestSchema } from "@taxa/shared/tasks/task-requests"
import type { Task } from "@taxa/shared/tasks/task"
import type { Instant } from "@taxa/shared/units"
import type { z } from "zod"
import type { Caller } from "../auth/caller.ts"
import type { Core } from "../kinds/apply-op.ts"
import { opDoor, type Asking } from "../kinds/op-door.ts"
import { TASK_SERVER_KIND } from "./task-server-kind.ts"

/** One operation on a task, named by ref or id; the task as it is afterwards. */
export const taskOp = (
  core: Core,
  caller: Caller,
  type: TaskOp | CoreOp,
  record: string,
  request: unknown,
  now: Instant,
  asking: Asking = {}
): Promise<Task> => opDoor(core, caller, TASK_SERVER_KIND, type, record, request, now, asking)

/** A new task, with the id its maker chose or one made here. */
export const createTask = (
  core: Core,
  caller: Caller,
  request: z.infer<typeof CreateTaskRequestSchema>,
  now: Instant,
  asking: Asking = {}
): Promise<Task> => taskOp(core, caller, TaskOp.CREATE, request.id ?? taskId(uuidv7(now)), request, now, asking)
