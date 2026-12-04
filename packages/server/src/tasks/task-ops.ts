import { taskId, uuidv7 } from "@taxa/shared/ids"
import type { CoreOp } from "@taxa/shared/kinds/kind"
import { TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import type { CreateTaskRequestSchema } from "@taxa/shared/tasks/task-requests"
import type { Task } from "@taxa/shared/tasks/task"
import type { Instant, Version } from "@taxa/shared/units"
import type { z } from "zod"
import type { Caller } from "../auth/caller.ts"
import { applyOp, type Core } from "../kinds/apply-op.ts"
import { TASK_SERVER_KIND } from "./task-server-kind.ts"

/** What a request says beside its body. */
export interface Asking {
  /** Refused unless the task is at this version. */
  ifMatch?: Version | undefined
  /** Its Idempotency-Key: asked again with the same one, nothing happens twice. */
  key?: string | undefined
}

/** One operation on a task, named by ref or id; the task as it is afterwards. */
export const taskOp = async (
  core: Core,
  caller: Caller,
  type: TaskOp | CoreOp,
  record: string,
  request: unknown,
  now: Instant,
  { ifMatch, key }: Asking = {}
): Promise<Task> =>
  (await applyOp(core, caller, TASK_SERVER_KIND, { id: key, type, record, request, ifMatch, seen: undefined }, now))
    .record

/** A new task, with the id its maker chose or one made here. */
export const createTask = (
  core: Core,
  caller: Caller,
  request: z.infer<typeof CreateTaskRequestSchema>,
  now: Instant,
  asking: Asking = {}
): Promise<Task> => taskOp(core, caller, TaskOp.CREATE, request.id ?? taskId(uuidv7(now)), request, now, asking)
