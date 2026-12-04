import { DATE_INPUT_HELP } from "@taxa/shared/dates/date-input"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import type { Task } from "@taxa/shared/tasks/task"
import { ExitCode } from "../cli-io.ts"
import {
  oneArgument,
  print,
  stringOption,
  UsageError,
  type Command,
  type CommandContext,
  type OptionValues
} from "../command.ts"
import { taskLines } from "../format/task-format.ts"
import { dateOption } from "../input/event-input.ts"
import { ifVersion, VERSION_HELP, VERSION_OPTION } from "../input/version-option.ts"

const DATE_HELP = `  --date DATE           The day: ${DATE_INPUT_HELP} (default: today)`

const dayOf = (context: CommandContext, values: OptionValues): IsoDate => {
  const today = context.today()
  return dateOption(values, "date", today) ?? today
}

const show: Command = {
  name: "show",
  summary: "The order you mean to do a day's tasks in",
  usage: `[--date DATE]
${DATE_HELP}
Only the order: a day's tasks are those scheduled for it (taxa task list).`,
  options: { date: { type: "string" } },
  run: async (context, values) => {
    const plan = await context.client.dayPlan(dayOf(context, values))
    const found = await Promise.all(plan.taskIds.map((id) => context.client.task(id).catch(() => undefined)))
    const tasks = found.filter((task): task is Task => task !== undefined)
    print(context, plan, () => (plan.version === 0 ? "No plan for that day." : taskLines(tasks, context.today())))
    return ExitCode.OK
  }
}

const set: Command = {
  name: "set",
  summary: "Put a day's tasks in order",
  usage: `<ref>... [--date DATE]
${DATE_HELP}
Replaces the day's order with these tasks, first to last. To move one task and leave the rest, taxa plan move.`,
  options: { date: { type: "string" } },
  run: async (context, values, positionals) => {
    if (positionals.length === 0) throw new UsageError("Say which tasks, in order.")
    const tasks = await Promise.all(positionals.map((ref) => context.client.task(ref)))
    const plan = await context.client.setDayPlan(dayOf(context, values), { taskIds: tasks.map(({ id }) => id) })
    print(context, plan, () => taskLines(tasks, context.today()))
    return ExitCode.OK
  }
}

const move: Command = {
  name: "move",
  summary: "Move one task in a day's order",
  usage: `<ref> (--after REF | --first) [--date DATE]
  --after REF           Just after this task
  --first               To the top
${DATE_HELP}
${VERSION_HELP.replace("task", "plan")}
A task not yet in the plan joins it.`,
  options: { after: { type: "string" }, first: { type: "boolean" }, date: { type: "string" }, ...VERSION_OPTION },
  run: async (context, values, positionals) => {
    const ref = oneArgument(positionals, "task")
    const after = stringOption(values, "after")
    if ((after === undefined) === (values["first"] !== true))
      throw new UsageError("Say where: --after REF, or --first.")
    const task = await context.client.task(ref)
    const afterTask = after === undefined ? undefined : await context.client.task(after)
    const plan = await context.client.moveInDayPlan(
      dayOf(context, values),
      { task: task.id, ...(afterTask && { after: afterTask.id }) },
      ifVersion(values)
    )
    print(context, plan, () => `Moved ${task.ref} ${afterTask ? `after ${afterTask.ref}` : "to the top"}.`)
    return ExitCode.OK
  }
}

export const PLAN_COMMANDS: Command[] = [show, set, move]
