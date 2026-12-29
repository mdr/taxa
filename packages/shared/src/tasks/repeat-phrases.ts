import { RepeatFrom, RepeatUnit, Weekday, WEEKDAYS, type RepeatRequest } from "./repeat.ts"

/** Some of the phrases understood, for help and errors. */
export const REPEAT_EXAMPLES = [
  "daily",
  "every 2 days",
  "every weekday",
  "weekly",
  "every monday and thursday",
  "every 2 weeks on friday",
  "monthly",
  "monthly on the 1st",
  "every 3 months on the 15th",
  "monthly on the last day",
  "monthly on the first saturday",
  "every 3 months on the last friday",
  "monthly on the last working day",
  "yearly",
  "every 2 years",
  "3 days after done",
  "3 times a week",
  "twice a week"
] as const

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }

const UNITS: Record<string, RepeatUnit> = {
  day: RepeatUnit.DAY,
  days: RepeatUnit.DAY,
  week: RepeatUnit.WEEK,
  weeks: RepeatUnit.WEEK,
  month: RepeatUnit.MONTH,
  months: RepeatUnit.MONTH,
  year: RepeatUnit.YEAR,
  years: RepeatUnit.YEAR
}

const ADVERBS: Record<string, RepeatUnit> = {
  daily: RepeatUnit.DAY,
  weekly: RepeatUnit.WEEK,
  fortnightly: RepeatUnit.WEEK,
  monthly: RepeatUnit.MONTH,
  yearly: RepeatUnit.YEAR,
  annually: RepeatUnit.YEAR
}

const weekdayFor = (word: string): Weekday | undefined =>
  word.length >= 2 ? WEEKDAYS.find((day) => day.toLowerCase().startsWith(word.replace(/s$/, ""))) : undefined

/** A count: `2`, `two`, `a`. */
const countOf = (word: string | undefined): number | undefined =>
  word === undefined ? undefined : /^\d+$/.test(word) ? Number(word) : NUMBER_WORDS[word]

/** Weekdays, from `monday and thursday`, `mon, thu`, `weekdays`. */
const weekdaysOf = (words: readonly string[]): Weekday[] | undefined => {
  if (words.length === 1 && (words[0] === "weekday" || words[0] === "weekdays")) return WEEKDAYS.slice(0, 5)
  const days = words.filter((word) => word !== "and").map(weekdayFor)
  return days.length > 0 && days.every((day) => day !== undefined) ? days : undefined
}

/** A day of the month, from `the 1st`, `15th`, `the 31`. */
const monthDayOf = (words: readonly string[]): number | undefined => {
  const [day] = words.filter((word) => word !== "the")
  const match = /^(\d{1,2})(st|nd|rd|th)?$/.exec(day ?? "")
  const n = Number(match?.[1])
  return words.filter((word) => word !== "the").length === 1 && n >= 1 && n <= 31 ? n : undefined
}

type On = Pick<RepeatRequest, "weekdays" | "monthDay" | "position">

const POSITIONS: Record<string, number> = {
  first: 1,
  "1st": 1,
  second: 2,
  "2nd": 2,
  third: 3,
  "3rd": 3,
  fourth: 4,
  "4th": 4,
  last: -1
}

/** The days a position counts, from `saturday`, `saturday or sunday`, `working day`, `weekend day`. */
const countedOf = (words: readonly string[]): Weekday[] | undefined => {
  const kind = words.join(" ")
  if (["working day", "weekday", "business day"].includes(kind)) return WEEKDAYS.slice(0, 5)
  if (kind === "weekend day") return [Weekday.SATURDAY, Weekday.SUNDAY]
  const days = words.filter((word) => word !== "or").map(weekdayFor)
  const alternated = words.length % 2 === 1 && words.every((word, index) => (index % 2 === 1) === (word === "or"))
  return alternated && days.length > 0 && days.every((day) => day !== undefined) ? days : undefined
}

/** A day of the month by position, from `the first saturday`, `the last working day`, `the last day of the month`. */
const positionedOf = (words: readonly string[]): On | undefined => {
  const of = words.indexOf("of")
  const tail = of < 0 ? [] : words.slice(of + 1).filter((word) => word !== "the")
  if (of >= 0 && !["month", "every month", "each month"].includes(tail.join(" "))) return undefined
  const [first, ...rest] = (of < 0 ? words : words.slice(0, of)).filter((word) => word !== "the")
  const position = POSITIONS[first ?? ""]
  if (position === undefined) return undefined
  if (rest.join(" ") === "day") return { monthDay: position === -1 ? 31 : position }
  const weekdays = countedOf(rest)
  return weekdays && { weekdays, position }
}

/** What comes after `on`, for a unit: weekdays for weeks, a day for months. */
const onFor = (unit: RepeatUnit, words: readonly string[]): On | undefined => {
  if (words.length === 0) return {}
  if (unit === RepeatUnit.WEEK) {
    const weekdays = weekdaysOf(words)
    return weekdays && { weekdays }
  }
  if (unit === RepeatUnit.MONTH) {
    const monthDay = monthDayOf(words)
    return monthDay === undefined ? positionedOf(words) : { monthDay }
  }
  return undefined
}

const onSchedule = (every: number, unit: RepeatUnit, on: On | undefined): RepeatRequest | undefined =>
  on && { every, unit, from: RepeatFrom.SCHEDULE, ...on }

/** `N units after done`: counted from when it was last done. */
const afterDone = (words: readonly string[]): RepeatRequest | undefined => {
  const after = words.indexOf("after")
  if (after < 0) return undefined
  const done = words.slice(after + 1).filter((word) => !["it", "it's", "its", "is", "was", "last"].includes(word))
  if (done.length !== 1 || !["done", "finished", "completed", "completion"].includes(done[0]!)) return undefined
  const [count, unitWord, ...rest] = words.slice(0, after)
  const every = countOf(count)
  const unit = UNITS[unitWord ?? ""]
  return every !== undefined && unit && rest.length === 0 ? { every, unit, from: RepeatFrom.COMPLETION } : undefined
}

const TIMES_WORDS: Record<string, number> = { once: 1, twice: 2 }

/** `3 times a week`, `three times a week`, `twice a week`, `once a week`: on any days. */
const timesAWeek = (words: readonly string[]): RepeatRequest | undefined => {
  const [count, ...rest] = words
  const times = TIMES_WORDS[count ?? ""] ?? (rest[0] === "times" ? countOf(count) : undefined)
  const per = rest.slice(rest[0] === "times" ? 1 : 0).join(" ")
  const valid = times !== undefined && times >= 1 && times <= 6
  return valid && ["a week", "per week", "each week", "every week"].includes(per)
    ? { every: 1, unit: RepeatUnit.WEEK, from: RepeatFrom.SCHEDULE, times }
    : undefined
}

/** `every …`: a unit, a count of units, weekdays, or `weekday`. */
const every = (words: readonly string[]): RepeatRequest | undefined => {
  const on = words.indexOf("on")
  const before = on < 0 ? words : words.slice(0, on)
  const after = on < 0 ? [] : words.slice(on + 1)
  const [first, second, ...rest] = before
  const unit = UNITS[first ?? ""]
  if (unit && second === undefined) return onSchedule(1, unit, onFor(unit, after))
  const count = countOf(first)
  const counted = UNITS[second ?? ""]
  if (count !== undefined && counted && rest.length === 0) return onSchedule(count, counted, onFor(counted, after))
  const weekdays = on < 0 ? weekdaysOf(before) : undefined
  return weekdays && onSchedule(1, RepeatUnit.WEEK, { weekdays })
}

/**
 * How a task repeats, from a phrase such as `every weekday`, `every 2 weeks
 * on friday`, `monthly on the 1st`, `3 days after done` or `3 times a week`; undefined if it's
 * not one understood.
 */
export const repeatFromPhrase = (phrase: string): RepeatRequest | undefined => {
  const words = phrase
    .toLowerCase()
    .replace(/[,]/g, " ")
    .split(/\s+/)
    .filter((word) => word !== "")
  const [first, ...rest] = words
  if (first === undefined) return undefined
  if (words.includes("after")) return afterDone(words)
  const times = timesAWeek(words)
  if (times) return times
  if (first === "every") return every(rest)
  const adverb = ADVERBS[first]
  if (!adverb) return undefined
  const count = first === "fortnightly" ? 2 : 1
  if (rest.length === 0) return onSchedule(count, adverb, {})
  return rest[0] === "on" ? onSchedule(count, adverb, onFor(adverb, rest.slice(1))) : undefined
}
