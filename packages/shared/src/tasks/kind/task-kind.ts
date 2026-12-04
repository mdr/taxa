import { ActivityType } from "../../activity/activity.ts"
import { KeyRule, KindName, ScopeType, type Kind } from "../../kinds/kind.ts"
import { TASK_FIELDS } from "./task-fields.ts"
import { TASK_OPERATIONS } from "./task-operations.ts"
import type { TaskState } from "./task-fields.ts"

/** Tasks, as a synced kind: seen by their domain's members, or while in an Inbox, by its owner alone. */
export const TASK_KIND: Kind<TaskState> = {
  name: KindName.TASK,
  noun: "task",
  format: 1,
  key: KeyRule.ID,
  deletion: { bin: true },
  scope: { type: ScopeType.DOMAIN, domain: "domainId", narrowedTo: "inboxUserId" },
  fields: TASK_FIELDS,
  operations: TASK_OPERATIONS,
  history: {
    created: ActivityType.TASK_CREATED,
    deleted: ActivityType.TASK_DELETED,
    restored: ActivityType.TASK_RESTORED,
    undone: ActivityType.TASK_UPDATED,
    undoneAs: {
      [ActivityType.TASK_OCCURRENCE_RECORDED]: ActivityType.TASK_OCCURRENCE_UNDONE,
      [ActivityType.TASK_OCCURRENCE_UNDONE]: ActivityType.TASK_OCCURRENCE_RECORDED
    }
  }
}
