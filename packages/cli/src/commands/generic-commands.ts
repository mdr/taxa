import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import { KindName } from "@taxa/shared/kinds/kind"
import { kindsNamedBy } from "@taxa/shared/kinds/ref-kinds"
import { UsageError, type Command } from "../command.ts"
import { COMMENT_COMMANDS } from "./comment-commands.ts"
import { EVENT_COMMANDS } from "./event-commands.ts"
import { STATUS_COMMANDS } from "./status-commands.ts"
import { TASK_COMMANDS } from "./task-commands.ts"

const NOT_FOUND = 404

/** The commands of the kinds that every generic verb works on. */
const KIND_COMMANDS: Record<KindName.TASK | KindName.EVENT | KindName.COMMENT, Command[]> = {
  [KindName.TASK]: [...TASK_COMMANDS, ...STATUS_COMMANDS],
  [KindName.EVENT]: EVENT_COMMANDS,
  [KindName.COMMENT]: COMMENT_COMMANDS
}

const GROUP_NAME: Record<keyof typeof KIND_COMMANDS, string> = {
  [KindName.TASK]: "task",
  [KindName.EVENT]: "event",
  [KindName.COMMENT]: "comment"
}

const REFERENCES = "H-142 is a task, H-E7 an event, H-142/3 a comment; ids work too."

/**
 * A verb the core does for every kind of record: it works out the kind from
 * the reference and runs that kind's own command. An id could be any kind, so
 * each is asked in turn.
 */
const generic = (verb: string, summary: string): Command => {
  const own = Object.entries(KIND_COMMANDS).flatMap(([kind, commands]) => {
    const command = commands.find(({ name }) => name === verb)
    return command ? [{ kind: kind as keyof typeof KIND_COMMANDS, command }] : []
  })
  return {
    name: verb,
    summary,
    usage: `<ref> [options]
${REFERENCES}
It takes the options of the kind's own command: taxa ${own.map(({ kind }) => `${GROUP_NAME[kind]} ${verb}`).join(", ")}.`,
    options: Object.fromEntries(own.flatMap(({ command }) => Object.entries(command.options))),
    run: async (context, values, positionals) => {
      const [first] = positionals
      if (first === undefined) throw new UsageError(`Say which task, event or comment: ${REFERENCES}`)
      const kinds = kindsNamedBy(first)
      const candidates = own.filter(({ kind }) => kinds.includes(kind))
      if (candidates.length === 0) throw new UsageError(`${JSON.stringify(first)} isn't a reference: ${REFERENCES}`)
      for (const [index, { command }] of candidates.entries()) {
        try {
          return await command.run(context, values, positionals)
        } catch (error) {
          const another = index < candidates.length - 1
          if (!another || !(error instanceof TaxaApiError) || error.status !== NOT_FOUND) throw error
        }
      }
      throw new UsageError(`${JSON.stringify(first)} isn't a reference.`)
    }
  }
}

/** The verbs that work on any task, event or comment, whatever the reference names. */
export const GENERIC_COMMANDS: Command[] = [
  generic("show", "Show everything about a task, event or comment"),
  generic("delete", "Delete a task, event or comment (restore brings it back)"),
  generic("restore", "Bring back a deleted task, event or comment"),
  generic("undo", "Undo a change to a task, event or comment, by its number in taxa log"),
  generic("log", "Every change to a task, event or comment, with who made it")
]
