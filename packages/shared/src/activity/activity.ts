import { z } from "zod"
import { ActorSchema } from "../identity/actor.ts"
import { flavoured, type ActivitySequence, type Version } from "../units.ts"

export enum ActivityType {
  DOMAIN_CREATED = "DOMAIN_CREATED",
  /** Deleted once empty: its prefix stays taken, so old refs still mean what they did. */
  DOMAIN_DELETED = "DOMAIN_DELETED",
  TASK_CREATED = "TASK_CREATED",
  TASK_UPDATED = "TASK_UPDATED",
  TASK_STATUS_CHANGED = "TASK_STATUS_CHANGED",
  TASK_DELETED = "TASK_DELETED",
  TASK_RESTORED = "TASK_RESTORED",
  COMMENT_ADDED = "COMMENT_ADDED",
  COMMENT_EDITED = "COMMENT_EDITED",
  COMMENT_DELETED = "COMMENT_DELETED",
  COMMENT_RESTORED = "COMMENT_RESTORED",
  /** A repeating task done or skipped, and moved on to its next date. */
  TASK_OCCURRENCE_RECORDED = "TASK_OCCURRENCE_RECORDED",
  /** That taken back: its dates put back, and the occurrence voided. */
  TASK_OCCURRENCE_UNDONE = "TASK_OCCURRENCE_UNDONE",
  EVENT_ADDED = "EVENT_ADDED",
  EVENT_CHANGED = "EVENT_CHANGED",
  EVENT_DELETED = "EVENT_DELETED",
  EVENT_RESTORED = "EVENT_RESTORED"
}

const FieldChangeSchema = z.object({ from: z.unknown().optional(), to: z.unknown().optional() })

export type FieldChange = z.infer<typeof FieldChangeSchema>

/** One change, as the activity log keeps it. */
export const ActivitySchema = z.object({
  /** Increases with every change: a client that has seen up to N asks for what came after. */
  sequence: flavoured<ActivitySequence>(z.number().int()),
  at: z.iso.datetime(),
  actor: ActorSchema,
  type: z.enum(ActivityType),
  /** The version the change brought it to: what `undo` is given to undo it. */
  version: flavoured<Version>(z.number().int()),
  /** When the change undid an earlier one, the version that one brought it to. */
  undoesVersion: flavoured<Version>(z.number().int()).optional(),
  /**
   * Where the change replaced what someone else had set since its maker
   * last looked: the field (or the group of fields that change together),
   * the version their change made, and who they were.
   */
  replaced: z
    .array(
      z.object({
        field: z.string(),
        version: flavoured<Version>(z.number().int()),
        by: ActorSchema.optional()
      })
    )
    .optional(),
  /** What changed, field by field. */
  changes: z.record(z.string(), FieldChangeSchema)
})

export type Activity = z.infer<typeof ActivitySchema>

export const TIMELINE_PATH = "/api/timeline"
