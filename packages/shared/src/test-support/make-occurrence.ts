import type { IsoDate } from "../dates/plain-date.ts"
import { occurrenceId, taskId, userId } from "../ids.ts"
import type { Occurrence } from "../tasks/occurrence.ts"
import { OccurrenceOutcome } from "../tasks/repeat.ts"

let made = 0

/** An occurrence of task 1, done by Matt on its date unless a test says otherwise. */
export const makeOccurrence = (date: IsoDate, fields: Partial<Occurrence> = {}): Occurrence => ({
  id: occurrenceId(`0190a1b2-0000-7000-9000-${String(++made).padStart(12, "0")}`),
  taskId: taskId("0190a1b2-0000-7000-8000-000000000001"),
  date,
  outcome: OccurrenceOutcome.DONE,
  on: fields.on ?? date,
  at: `${fields.on ?? date}T08:00:00.000Z`,
  by: { user: { id: userId("0190a1b2-0000-7000-a000-000000000001"), name: "Matt" } },
  ...fields
})
