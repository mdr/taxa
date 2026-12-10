import { addDays, weekdayOf, type IsoDate } from "@taxa/shared/dates/plain-date"

export interface DateShortcut {
  label: string
  date: IsoDate
}

const SATURDAY = 5
const MONDAY = 0

/** The days people usually mean: today, tomorrow, the weekend coming, next Monday. */
export const dateShortcuts = (today: IsoDate): DateShortcut[] => [
  { label: "Today", date: today },
  { label: "Tomorrow", date: addDays(today, 1) },
  { label: "This weekend", date: addDays(today, (SATURDAY - weekdayOf(today) + 7) % 7) },
  { label: "Next week", date: addDays(today, (MONDAY - weekdayOf(today) + 7) % 7 || 7) }
]

/** `months` on, the same day or the month's last if it's shorter. */
const monthsOn = (date: IsoDate, months: number): IsoDate => {
  const [year, month, day] = date.split("-").map(Number)
  const target = new Date(Date.UTC(year!, month! - 1 + months, 1))
  const length = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day!, length))
  return target.toISOString().slice(0, 10)
}

/** When to look at a waiting task again: soon, or a good while off. */
export const followUpShortcuts = (today: IsoDate): DateShortcut[] => [
  { label: "Tomorrow", date: addDays(today, 1) },
  { label: "Next week", date: addDays(today, (MONDAY - weekdayOf(today) + 7) % 7 || 7) },
  { label: "In 2 weeks", date: addDays(today, 14) },
  { label: "In a month", date: monthsOn(today, 1) },
  { label: "In 3 months", date: monthsOn(today, 3) },
  { label: "In 6 months", date: monthsOn(today, 6) }
]

/** How long to hide a task for: a little while, or a good while off. */
export const hideShortcuts = (today: IsoDate): DateShortcut[] => [
  { label: "Tomorrow", date: addDays(today, 1) },
  { label: "Next week", date: addDays(today, (MONDAY - weekdayOf(today) + 7) % 7 || 7) },
  { label: "In a month", date: monthsOn(today, 1) },
  { label: "In 3 months", date: monthsOn(today, 3) },
  { label: "In 6 months", date: monthsOn(today, 6) },
  { label: "In a year", date: monthsOn(today, 12) }
]
