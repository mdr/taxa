import { RepeatFrom, RepeatUnit, type Repeat } from "../repeat.ts"

const isDaily = (repeat: Repeat | undefined): boolean =>
  repeat?.unit === RepeatUnit.DAY && repeat.every === 1 && repeat.from === RepeatFrom.SCHEDULE

/** A streak's length: `5 days` for a task done every day, `5 in a row` for any other. */
export const streakText = (done: number, repeat: Repeat | undefined): string => {
  if (!isDaily(repeat)) return `${done} in a row`
  return done === 1 ? "1 day" : `${done} days`
}
