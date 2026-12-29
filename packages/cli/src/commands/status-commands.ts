import { daysMissed } from "@taxa/shared/tasks/when"
import { confirmation } from "../format/confirmation.ts"
import { DATE_INPUT_HELP, parseDateInput } from "@taxa/shared/dates/date-input"
import { ClearableField, type ChangeStatusRequest } from "@taxa/shared/tasks/task-requests"
import { formatDay } from "@taxa/shared/dates/date-format"
import { thisWeek, weekText } from "@taxa/shared/tasks/history/weeks"
import { OccurrenceOutcome } from "@taxa/shared/tasks/repeat"
import { TaskStatus, type Task } from "@taxa/shared/tasks/task"
import { ExitCode } from "../cli-io.ts"
import {
  linked,
  oneArgument,
  print,
  stringOption,
  UsageError,
  type Command,
  type CommandContext,
  type OptionValues
} from "../command.ts"
import { STATUS_TEXT } from "@taxa/shared/tasks/task-text"
import { COMMENT_HELP, COMMENT_OPTION, commentOption } from "../input/comment-option.ts"
import { ifVersion, undoVersion, VERSION_HELP, VERSION_OPTION } from "../input/version-option.ts"
import { dateOption } from "../input/task-input.ts"
import { eachTask, MANY_HELP, REFS } from "./each-task.ts"

const changed = (context: CommandContext, task: Task, verb: string): ExitCode => {
  print(context, linked(context, task), () => confirmation(verb, task, context))
  return ExitCode.OK
}

interface StatusCommandSpec {
  name: string
  summary: string
  status: TaskStatus
  verb: string
  usage?: string
  options?: Command["options"]
  request?: (values: OptionValues, context: CommandContext) => Omit<ChangeStatusRequest, "status">
}

const statusCommand = ({
  name,
  summary,
  status,
  verb,
  usage = "",
  options = {},
  request
}: StatusCommandSpec): Command => ({
  name,
  summary,
  usage: `${REFS}${usage ? ` ${usage}` : ""}\n${COMMENT_HELP}\n${VERSION_HELP}\n${MANY_HELP}`,
  options: { ...options, ...COMMENT_OPTION, ...VERSION_OPTION },
  run: async (context, values, positionals) => {
    const asked = { status, ...request?.(values, context), ...commentOption(values) }
    return eachTask(context, positionals, values, async (each, ref) =>
      changed(each, await each.client.changeStatus(ref, asked, ifVersion(values)), verb)
    )
  }
})

const followUpFrom = (values: OptionValues, context: CommandContext): string | undefined => {
  const text = stringOption(values, "follow-up")
  if (text === undefined) return undefined
  const date = parseDateInput(text, context.today())
  if (!date) throw new UsageError(`--follow-up must be ${DATE_INPUT_HELP}, not ${JSON.stringify(text)}.`)
  return date
}

const deletion = (name: string, summary: string, verb: string, versioned: boolean): Command => ({
  name,
  summary,
  usage: versioned ? `${REFS}\n${VERSION_HELP}\n${MANY_HELP}` : `${REFS}\n${MANY_HELP}`,
  options: versioned ? VERSION_OPTION : {},
  run: async (context, values, positionals) =>
    eachTask(context, positionals, values, async (each, ref) =>
      changed(
        each,
        versioned ? await each.client.deleteTask(ref, ifVersion(values)) : await each.client.restoreTask(ref),
        verb
      )
    )
})

/** Does or skips a repeating task's occurrence, for the date it's at, so a retry can't do it twice. */
const recorded = async (
  context: CommandContext,
  task: Task,
  outcome: OccurrenceOutcome.DONE | OccurrenceOutcome.SKIPPED,
  comment: { comment?: string } = {}
): Promise<ExitCode> => {
  const moved = await context.client.recordOccurrence(task.ref, { outcome, date: task.scheduled, ...comment })
  const today = context.today()
  const verb = outcome === OccurrenceOutcome.DONE ? "Done" : "Skipped"
  const next = moved.scheduled === undefined ? "" : `; next ${formatDay(moved.scheduled, today)}`
  const week = thisWeek(moved, today)
  if (week) {
    print(context, linked(context, moved), () =>
      confirmation(verb, moved, { ...context, extra: `: ${weekText(week)}${next}` })
    )
    return ExitCode.OK
  }
  // Days it skips that went by were recorded as missed first, and it's the latest that's done.
  const caught = daysMissed(task, today)
  const date = caught?.next ?? task.scheduled
  const missed = caught ? `, after missing ${caught.missed.length === 1 ? "one" : caught.missed.length}` : ""
  const when = date === undefined ? "" : ` for ${formatDay(date, today)}${missed}`
  print(context, linked(context, moved), () => confirmation(verb, moved, { ...context, extra: `${when}${next}` }))
  return ExitCode.OK
}

const DAY_OPTIONS: Command["options"] = { for: { type: "string" }, on: { type: "string" } }

const DAY_HELP = `  --for DATE            A repeating task: the day it's for, if not the one it's at: a day gone by
                        (YYYY-MM-DD, yesterday), recorded, or corrected if it's recorded already
  --on DATE             A repeating task: the day it was done, if not the day it's for`

/** Whether --for or --on says which day, rather than the one it's at, today. */
const saysDay = (values: OptionValues): boolean => values["for"] !== undefined || values["on"] !== undefined

/** Does or skips a repeating task's occurrence for the day --for says, done the day --on says. */
const recordedFor = async (
  context: CommandContext,
  task: Task,
  outcome: OccurrenceOutcome.DONE | OccurrenceOutcome.SKIPPED,
  values: OptionValues
): Promise<ExitCode> => {
  const today = context.today()
  const on = dateOption(values, "on", today)
  // Some times a week, it's for the day it was done, not the day it's at.
  const at = task.repeat?.times === undefined ? task.scheduled : on
  const date = dateOption(values, "for", today) ?? at ?? today
  const after = await context.client.setOccurrence(task.ref, date, {
    outcome,
    ...(on !== undefined && { on }),
    ...commentOption(values)
  })
  const verb = outcome === OccurrenceOutcome.DONE ? "Done" : "Skipped"
  const doneOn = on !== undefined && on !== date ? `, on ${formatDay(on, today)}` : ""
  const next =
    after.scheduled === undefined || after.scheduled === task.scheduled
      ? ""
      : `; next ${formatDay(after.scheduled, today)}`
  const week = thisWeek(after, today)
  const stands = week ? `: ${weekText(week)}` : ""
  print(context, linked(context, after), () =>
    confirmation(verb, after, { ...context, extra: ` for ${formatDay(date, today)}${doneOn}${stands}${next}` })
  )
  return ExitCode.OK
}

const done: Command = {
  name: "done",
  summary: "Mark a task done; a repeating one, done this time",
  usage: `${REFS} [--stop-repeating] [--for DATE] [--on DATE]
  --stop-repeating      A repeating task: stop it repeating, and mark it done for good
${DAY_HELP}
${COMMENT_HELP}
${VERSION_HELP}
${MANY_HELP}`,
  options: { "stop-repeating": { type: "boolean" }, ...DAY_OPTIONS, ...COMMENT_OPTION, ...VERSION_OPTION },
  run: async (context, values, positionals) =>
    eachTask(context, positionals, values, (each, ref) => doneOne(each, ref, values))
}

const doneOne = async (context: CommandContext, ref: string, values: OptionValues): Promise<ExitCode> => {
  const task = await context.client.task(ref)
  if (saysDay(values) && (!task.repeat || values["stop-repeating"] === true))
    throw new UsageError(`--for and --on are for a repeating task's days: ${task.ref} doesn't repeat.`)
  if (task.repeat && saysDay(values)) return recordedFor(context, task, OccurrenceOutcome.DONE, values)
  if (task.repeat && values["stop-repeating"] !== true)
    return recorded(context, task, OccurrenceOutcome.DONE, commentOption(values))
  const stopped = task.repeat
    ? await context.client.updateTask(ref, { clear: [ClearableField.REPEAT] }, ifVersion(values))
    : task
  const finished = await context.client.changeStatus(
    ref,
    { status: TaskStatus.DONE, ...commentOption(values) },
    task.repeat ? stopped.version : ifVersion(values)
  )
  return changed(context, finished, "Done:")
}

const skip: Command = {
  name: "skip",
  summary: "Skip a repeating task this time, moving it on to its next date",
  usage: `${REFS} [--for DATE] [--on DATE]\n${DAY_HELP}\n${MANY_HELP}`,
  options: DAY_OPTIONS,
  run: async (context, values, positionals) =>
    eachTask(context, positionals, values, async (each, ref) => {
      const task = await each.client.task(ref)
      if (!task.repeat) throw new UsageError(`${task.ref} doesn't repeat: taxa task cancel, to cancel it.`)
      if (saysDay(values)) return recordedFor(each, task, OccurrenceOutcome.SKIPPED, values)
      return recorded(each, task, OccurrenceOutcome.SKIPPED)
    })
}

const undo: Command = {
  name: "undo",
  summary: "Undo a change to a task, by its number in taxa log",
  usage: `<ref> --version N
  --version N           The change to undo, by the number taxa log gives it
It takes a number, not "the last", because the last change may be someone else's.
Undoing a change that added the task takes it back, not even leaving it in the bin; one that deleted it restores it.
Undoing an undo redoes it. Exit 3 if what the change did has been changed since.`,
  options: { version: { type: "string" } },
  run: async (context, values, positionals) => {
    const ref = oneArgument(positionals, "task")
    const version = undoVersion(values, "taxa log")
    const task = await context.client.undoTask(ref, version)
    print(context, linked(context, task), () => `Undid change ${version} to ${task.ref}  ${task.title}`)
    return ExitCode.OK
  }
}

export const STATUS_COMMANDS: Command[] = [
  statusCommand({
    name: "start",
    summary: "Mark a task in progress, by you, or by your person",
    status: TaskStatus.IN_PROGRESS,
    verb: "Started",
    usage: `[--for-person]
  --for-person          Your person is working on it, not you: you're marking it for them.
                        Without it, an agent's key marks the agent as working on it.`,
    options: { "for-person": { type: "boolean" } },
    request: (values) => ({ forPerson: values["for-person"] === true ? true : undefined })
  }),
  statusCommand({
    name: "wait",
    summary: "Mark a task waiting on someone or something",
    status: TaskStatus.WAITING,
    verb: "Waiting:",
    usage: `[--on TEXT] [--follow-up DATE]
  --on TEXT             What it's waiting on
  --follow-up DATE      When to look at it again (default: in a week)`,
    options: { on: { type: "string" }, "follow-up": { type: "string" } },
    request: (values, context) => ({ waitingOn: stringOption(values, "on"), followUp: followUpFrom(values, context) })
  }),
  done,
  skip,
  statusCommand({
    name: "cancel",
    summary: "Cancel a task, optionally saying why",
    status: TaskStatus.CANCELLED,
    verb: "Cancelled",
    usage: "[--reason TEXT]",
    options: { reason: { type: "string" } },
    request: (values) => ({ reason: stringOption(values, "reason") })
  }),
  statusCommand({
    name: "unwait",
    summary: `Stop waiting: make a waiting task ${STATUS_TEXT[TaskStatus.OPEN]} again`,
    status: TaskStatus.OPEN,
    verb: "No longer waiting:"
  }),
  statusCommand({
    name: "reopen",
    summary: `Make a done or cancelled task ${STATUS_TEXT[TaskStatus.OPEN]} again`,
    status: TaskStatus.OPEN,
    verb: "Reopened"
  }),
  deletion("delete", "Delete a task (restore brings it back)", "Deleted", true),
  deletion("restore", "Bring back a deleted task", "Restored", false),
  undo
]
