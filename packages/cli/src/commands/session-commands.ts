import type { PlannedTask, Session, UpdateSessionRequest } from "@taxa/shared/sessions/session"
import { SessionIdSchema } from "@taxa/shared/ids"
import { SessionOutcome } from "@taxa/shared/sessions/session"
import { ExitCode } from "../cli-io.ts"
import {
  idFrom,
  print,
  stringOption,
  NothingError,
  UsageError,
  type Command,
  type CommandContext,
  type OptionValues
} from "../command.ts"
import { sessionText } from "../format/session-format.ts"
import { ifVersion, VERSION_HELP, VERSION_OPTION } from "../input/version-option.ts"

const DEFAULT_MINUTES = 25
const MS_PER_MINUTE = 60_000

const minutesOption = (values: OptionValues, name: string): number | undefined => {
  const text = stringOption(values, name)
  if (text === undefined) return undefined
  const minutes = Number(text)
  if (!Number.isInteger(minutes) || minutes < 1)
    throw new UsageError(`--${name} must be a number of minutes, not ${JSON.stringify(text)}.`)
  return minutes
}

const showSession = (context: CommandContext, session: Session): void =>
  print(context, session, () => sessionText(session, context.io.timeZone))

/** Your session under way, or an error saying there isn't one. */
const currentSession = async (context: CommandContext): Promise<Session> => {
  const session = await context.client.currentSession()
  if (!session)
    throw new NothingError("You have no session under way. Start one with: taxa session start --for MINUTES <ref>...")
  return session
}

const show: Command = {
  name: "show",
  summary: "Your session under way, or one by its id",
  usage: "[<id>]",
  options: {},
  run: async (context, _values, positionals) => {
    const [id, ...rest] = positionals
    if (rest.length > 0) throw new UsageError("Expected one session id.")
    const session =
      id === undefined
        ? await currentSession(context)
        : await context.client.session(idFrom(SessionIdSchema, id, "a session"))
    showSession(context, session)
    return ExitCode.OK
  }
}

const start: Command = {
  name: "start",
  summary: "Start a session: a block of time, with the tasks to work through in it",
  usage: `--for MINUTES <ref>[:MINUTES]... [--each MINUTES] [--begin]
  --for MINUTES         How long you have; the session starts now
  --each MINUTES        Time planned for a task that doesn't say (default ${DEFAULT_MINUTES}); H-142:40 says 40 for that one
  --begin               Start on the first task at once, putting it in progress`,
  options: { for: { type: "string" }, each: { type: "string" }, begin: { type: "boolean" } },
  run: async (context, values, positionals) => {
    const length = minutesOption(values, "for")
    if (length === undefined) throw new UsageError("Say how long you have with --for MINUTES.")
    if (positionals.length === 0) throw new UsageError("Say which tasks to work through, in order.")
    const each = minutesOption(values, "each") ?? DEFAULT_MINUTES
    const items: PlannedTask[] = []
    for (const word of positionals) {
      const colon = word.lastIndexOf(":")
      const ref = colon < 0 ? word : word.slice(0, colon)
      const minutes = colon < 0 ? each : Number(word.slice(colon + 1))
      if (!Number.isInteger(minutes) || minutes < 1) throw new UsageError(`${word}: say minutes as H-142:40.`)
      items.push({ taskId: (await context.client.task(ref)).id, minutes })
    }
    const session = await context.client.createSession({
      endsAt: new Date(context.io.now() + length * MS_PER_MINUTE).toISOString(),
      items,
      ...(values["begin"] === true && { start: items[0]!.taskId })
    })
    showSession(context, session)
    return ExitCode.OK
  }
}

const update = async (
  context: CommandContext,
  values: OptionValues,
  request: UpdateSessionRequest
): Promise<ExitCode> => {
  const session = await currentSession(context)
  showSession(context, await context.client.updateSession(session.id, request, ifVersion(values)))
  return ExitCode.OK
}

const task: Command = {
  name: "task",
  summary: "Start working on a task in your session, putting it in progress",
  usage: `<ref>\n${VERSION_HELP.replace("task", "session")}\nThe task you were on stays as it is: finish it first with taxa session finish.`,
  options: { ...VERSION_OPTION },
  run: async (context, values, positionals) => {
    const [ref, ...rest] = positionals
    if (ref === undefined || rest.length > 0) throw new UsageError("Say which task.")
    return update(context, values, { start: (await context.client.task(ref)).id })
  }
}

const finish: Command = {
  name: "finish",
  summary: "Move on from the task you're on: done and ticked off, or stopped and left open",
  usage: `[--stopped]\n  --stopped             Leave it open for another time, not done\n${VERSION_HELP.replace("task", "session")}`,
  options: { stopped: { type: "boolean" }, ...VERSION_OPTION },
  run: (context, values) =>
    update(context, values, { finish: values["stopped"] === true ? SessionOutcome.STOPPED : SessionOutcome.DONE })
}

const end: Command = {
  name: "end",
  summary: "End your session, stopping the task you're on",
  usage: VERSION_HELP.replace("task", "session"),
  options: { ...VERSION_OPTION },
  run: (context, values) => update(context, values, { end: true })
}

export const SESSION_COMMANDS: Command[] = [show, start, task, finish, end]
