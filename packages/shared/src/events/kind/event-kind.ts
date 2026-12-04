import { ActivityType } from "../../activity/activity.ts"
import { KeyRule, KindName, ScopeType, type Kind } from "../../kinds/kind.ts"
import { EVENT_FIELDS, type EventState } from "./event-fields.ts"
import { EVENT_OPERATIONS } from "./event-operations.ts"

/** Events, as a synced kind: seen by their domain's members, and deleted without a bin. */
export const EVENT_KIND: Kind<EventState> = {
  name: KindName.EVENT,
  noun: "event",
  format: 1,
  key: KeyRule.ID,
  deletion: { bin: false },
  scope: { type: ScopeType.DOMAIN, domain: "domainId" },
  fields: EVENT_FIELDS,
  operations: EVENT_OPERATIONS,
  history: {
    created: ActivityType.EVENT_ADDED,
    deleted: ActivityType.EVENT_DELETED,
    restored: ActivityType.EVENT_RESTORED,
    undone: ActivityType.EVENT_CHANGED,
    undoneAs: {}
  }
}
