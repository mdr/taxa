import { z } from "zod"
import { KindName } from "../kinds/kind.ts"

/** One operation on one record, of any kind: how the web app sends what it queued. `POST /api/ops`. */
export const OPS_PATH = "/api/ops"

export const OpBodySchema = z.object({
  /** A new UUIDv7 for each operation, kept with it while queued: sent again, it isn't done twice. */
  id: z.string().min(1),
  kind: z.enum(KindName),
  /** One of the kind's operations (`UPDATE`, `STATUS`…) or the core's (`DELETE`, `RESTORE`, `UNDO`). */
  type: z.string().min(1),
  /** The record's id; for an operation that creates, the id its maker chose. */
  record: z.string().min(1),
  request: z.unknown(),
  /** The version the sender last saw: changes by others since, that this replaces, are reported. */
  seen: z.number().int().min(0).optional(),
  /** When the person made it. */
  madeAt: z.iso.datetime().optional(),
  /**
   * Text fields it changes, as the sender had them when it was made: merged
   * from, so changes since (by anyone, the sender's other devices too) are
   * kept where they don't overlap.
   */
  base: z.record(z.string(), z.string()).optional(),
  /**
   * Whose change it is: the person whose device queued it. If someone else
   * is signed in now, it's refused as not signed in, and stays queued for
   * them, rather than being made as whoever's signed in.
   */
  person: z.string().optional()
})

export type OpBody = z.infer<typeof OpBodySchema>

const ReplacedSchema = z.object({ field: z.string(), version: z.number().int() })

export const OpAnswerSchema = z.object({
  /** The record as it is now, as its kind's own routes show it. */
  record: z.unknown(),
  changed: z.boolean(),
  changes: z.record(z.string(), z.object({ from: z.unknown().optional(), to: z.unknown().optional() })),
  /** Fields this replaced that someone else had set since `seen`. */
  replaced: z.array(ReplacedSchema)
})

export type OpAnswerBody = z.infer<typeof OpAnswerSchema>
