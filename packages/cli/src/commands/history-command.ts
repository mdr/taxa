import { DATE_INPUT_HELP } from "@taxa/shared/dates/date-input"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import {
  currentStreak,
  dueOf,
  historyOf,
  longestStreak,
  shareDone,
  tallyOf,
  type HistoryEntry
} from "@taxa/shared/tasks/history/history"
import type { TaskHistory } from "@taxa/shared/tasks/history/task-history"
import type { Occurrence } from "@taxa/shared/tasks/occurrence"
import type { Task } from "@taxa/shared/tasks/task"
import { daysMissed } from "@taxa/shared/tasks/when"
import { ExitCode } from "../cli-io.ts"
import {
  NothingError,
  oneArgument,
  print,
  stringOption,
  UsageError,
  type Command,
  type CommandContext,
  type OptionValues
} from "../command.ts"
import { historyLines, weekGrid, weeksSince } from "../format/history-format.ts"
import { taskUrl } from "../format/web-url.ts"
import { dateOption } from "../input/task-input.ts"

const MOST_WEEKS = 520

const weeksOption = (values: OptionValues): number | undefined => {
  const text = stringOption(values, "weeks")
  if (text === undefined) return undefined
  const weeks = Number(text)
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > MOST_WEEKS)
    throw new UsageError(`--weeks must be a whole number from 1 to ${MOST_WEEKS}, not ${JSON.stringify(text)}.`)
  return weeks
}

const taskHistory = (
  context: CommandContext,
  task: Task,
  occurrences: readonly Occurrence[],
  entries: readonly HistoryEntry[],
  since: IsoDate | undefined
): TaskHistory => {
  const from = (date: IsoDate): boolean => since === undefined || date >= since
  const tally = tallyOf(entries, since)
  return {
    ref: task.ref,
    url: taskUrl(context.web, task.ref),
    repeat: task.repeat,
    since,
    occurrences: occurrences.filter(({ date }) => from(date)),
    missedSinceLastChange: (daysMissed(task, context.today())?.missed ?? []).filter(from),
    streak: currentStreak(entries),
    longestStreak: longestStreak(entries),
    tally,
    shareDone: shareDone(tally)
  }
}

export const history: Command = {
  name: "history",
  summary: "Each time a repeating task came round, with its streak and how often it's done",
  usage: `<ref> [--since DATE | --weeks N]
  --since DATE          From this date (${DATE_INPUT_HELP}); by default, all of it
  --weeks N             The last N weeks, this one included, as a grid`,
  options: { since: { type: "string" }, weeks: { type: "string" } },
  run: async (context, values, positionals) => {
    const today = context.today()
    const weeks = weeksOption(values)
    if (weeks !== undefined && stringOption(values, "since") !== undefined)
      throw new UsageError("Give --since or --weeks, not both.")
    const since = weeks === undefined ? dateOption(values, "since", today) : weeksSince(weeks, today)
    const task = await context.client.task(oneArgument(positionals, "task"))
    const occurrences = await context.client.occurrences(task.id)
    if (!task.repeat && occurrences.length === 0)
      throw new NothingError(`${task.ref} doesn't repeat, so has no history.`)
    const entries = historyOf(task, occurrences, today)
    const shown = { task, entries, since, due: dueOf(task, today), today }
    print(context, taskHistory(context, task, occurrences, entries, since), () =>
      weeks === undefined ? historyLines(shown) : weekGrid({ ...shown, since: weeksSince(weeks, today) })
    )
    return ExitCode.OK
  }
}
