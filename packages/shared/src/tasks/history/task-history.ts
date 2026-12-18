import { z } from "zod"
import { IsoDateSchema } from "../../dates/plain-date.ts"
import { OccurrenceSchema } from "../occurrence.ts"
import { RepeatSchema } from "../repeat.ts"
import { TaskRefSchema } from "../task-ref.ts"
import { StreakSchema, TallySchema } from "./history.ts"

/** A repeating task's history as `taxa task history --json` prints it: its occurrences, with the figures worked out from them. */
export const TaskHistorySchema = z.object({
  ref: TaskRefSchema,
  /** The task in the web app. */
  url: z.string(),
  /** How it repeats; none once it's stopped. */
  repeat: RepeatSchema.optional(),
  /** The first date counted. */
  since: IsoDateSchema.optional(),
  /** As the API gives them, the latest first, from `since`. */
  occurrences: z.array(OccurrenceSchema),
  /** Days it's missed since it last changed, oldest first: its next change records them. */
  missedSinceLastChange: z.array(IsoDateSchema),
  /** Times done running, up to now, from all of its history: a skip doesn't break it. */
  streak: z.number().int(),
  longestStreak: StreakSchema.optional(),
  /** What became of the occurrences from `since`, the missed days not yet recorded included. */
  tally: TallySchema,
  /** The share done, 0 to 1, of those done or missed; none with neither. */
  shareDone: z.number().optional()
})

export type TaskHistory = z.infer<typeof TaskHistorySchema>
