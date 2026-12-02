import type { CommentId, DomainId, EventId, TaskId } from "@taxa/shared/ids"

/** Whatever a change in the activity log is to. */
export type EntityId = TaskId | DomainId | CommentId | EventId
