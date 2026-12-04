import { ProblemType } from "@taxa/shared/api/problem"
import { isIsoDate, type IsoDate } from "@taxa/shared/dates/plain-date"
import { userId, type UserId } from "@taxa/shared/ids"
import { ProblemError } from "../http/problem-error.ts"

/** The day named, which must be a date. */
export const dayOf = (date: string): IsoDate => {
  if (!isIsoDate(date)) throw new ProblemError(ProblemType.INVALID_REQUEST, `${date} isn't a date written YYYY-MM-DD.`)
  return date
}

/** How the server knows a day plan: its person's, for its date. Callers name it by its date alone. */
export type DayPlanKey = `${UserId}/${IsoDate}`

export const dayPlanKey = (person: UserId, date: IsoDate): DayPlanKey => `${person}/${date}`

/** The person and date a key names. */
export const keyParts = (key: string): { person: UserId; date: IsoDate } => {
  const [person = "", date = ""] = key.split("/")
  return { person: userId(person), date: dayOf(date) }
}
