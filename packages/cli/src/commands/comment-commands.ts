import { parseCommentLookup } from "@taxa/shared/comments/comment-ref"
import { KindName } from "@taxa/shared/kinds/kind"
import { taskUrl } from "../format/task-url.ts"
import { ExitCode } from "../cli-io.ts"
import { oneArgument, print, stringOption, UsageError, type Command, type CommandContext } from "../command.ts"
import { activityLines } from "../format/activity-format.ts"
import { ifVersion, undoVersion } from "../input/version-option.ts"
import { commentLines } from "../format/comment-format.ts"
import { STDIN } from "../input/stdin-json.ts"

/** The text after the task or comment, or Markdown on stdin with -. */
const textFrom = async (context: CommandContext, words: string[]): Promise<string> => {
  const text = words.length === 1 && words[0] === STDIN ? await context.io.readStdin() : words.join(" ")
  if (text.trim() === "") throw new UsageError("Say what the comment should say.")
  return text
}

/** A comment, by its ref (H-142/3) or its id, checked. */
const commentRefFrom = (text: string | undefined): string => {
  if (text === undefined) throw new UsageError("Say which comment, by its ref from taxa comment list (H-142/3).")
  if (!parseCommentLookup(text)) throw new UsageError(`${JSON.stringify(text)} isn't a comment: try H-142/3 or an id.`)
  return text.trim()
}

const add: Command = {
  name: "add",
  summary: "Comment on a task: what you did, what you found, what's left",
  usage: `<ref> <text>   or   taxa comment add <ref> - < comment.md
  --idempotency-key KEY  Retrying with the same key never adds it twice
The text is Markdown. It's added to the task's comments, and the task itself stays as it is.`,
  options: { "idempotency-key": { type: "string" } },
  run: async (context, values, positionals) => {
    const [ref, ...words] = positionals
    if (ref === undefined) throw new UsageError("Say which task.")
    const added = await context.client.addComment(
      ref,
      { body: await textFrom(context, words) },
      stringOption(values, "idempotency-key")
    )
    const task = await context.client.task(added.taskId)
    print(
      context,
      added,
      () => `Commented on ${task.ref} (${added.ref})  ${task.title}\n${taskUrl(context.web, task.ref)}`
    )
    return ExitCode.OK
  }
}

const list: Command = {
  name: "list",
  summary: "A task's comments, oldest first",
  usage: "<ref>",
  options: {},
  run: async (context, _values, positionals) => {
    const found = await context.client.comments(oneArgument(positionals, "task"))
    print(context, found, () => commentLines(found, context.io.timeZone))
    return ExitCode.OK
  }
}

const show: Command = {
  name: "show",
  summary: "Show one comment, deleted or not",
  usage: "<comment>",
  options: {},
  run: async (context, _values, positionals) => {
    const found = await context.client.comment(commentRefFrom(oneArgument(positionals, "comment")))
    print(context, found, () => commentLines([found], context.io.timeZone))
    return ExitCode.OK
  }
}

const edit: Command = {
  name: "edit",
  summary: "Change what a comment of yours says",
  usage: `<comment> <text>   or   taxa comment edit <comment> - < comment.md
  --if-version N         Only if the comment is still at version N (exit 3 if not)
taxa comment list shows each comment's ref, like H-142/3. Only whoever wrote a comment can change it.`,
  options: { "if-version": { type: "string" } },
  run: async (context, values, positionals) => {
    const [ref, ...words] = positionals
    const edited = await context.client.editComment(
      commentRefFrom(ref),
      { body: await textFrom(context, words) },
      ifVersion(values)
    )
    print(context, edited, () => `Edited ${edited.ref}.`)
    return ExitCode.OK
  }
}

const remove: Command = {
  name: "delete",
  summary: "Delete a comment of yours (taxa restore brings it back)",
  usage: "<comment>",
  options: {},
  run: async (context, _values, positionals) => {
    const ref = commentRefFrom(oneArgument(positionals, "comment"))
    const deleted = await context.client.deleteComment(ref)
    print(context, deleted, () => `Deleted ${deleted.ref}. taxa restore ${deleted.ref} brings it back.`)
    return ExitCode.OK
  }
}

const restore: Command = {
  name: "restore",
  summary: "Bring back a comment of yours that was deleted",
  usage: "<comment>",
  options: {},
  run: async (context, _values, positionals) => {
    const restored = await context.client.restoreComment(commentRefFrom(oneArgument(positionals, "comment")))
    print(context, restored, () => `Restored ${restored.ref}.`)
    return ExitCode.OK
  }
}

const undo: Command = {
  name: "undo",
  summary: "Undo a change to a comment, by its number in taxa log",
  usage: `<comment> --version N
Undoing adding it deletes it; undoing deleting it restores it. Undoing an undo redoes it.
Exit 3 if what the change did has been changed since.`,
  options: { version: { type: "string" } },
  run: async (context, values, positionals) => {
    const ref = commentRefFrom(oneArgument(positionals, "comment"))
    const version = undoVersion(values, "taxa log")
    const undone = await context.client.undoComment(ref, version)
    print(context, undone, () => `Undid change ${version} to ${undone.ref}`)
    return ExitCode.OK
  }
}

const log: Command = {
  name: "log",
  summary: "Every change to a comment, with who made it",
  usage: "<comment>",
  options: {},
  run: async (context, _values, positionals) => {
    const activity = await context.client.timeline(
      KindName.COMMENT,
      commentRefFrom(oneArgument(positionals, "comment"))
    )
    print(context, activity, () =>
      activityLines(activity, context.io.timeZone, { today: context.today(), domainName: () => undefined })
    )
    return ExitCode.OK
  }
}

export const COMMENT_COMMANDS: Command[] = [add, list, show, edit, remove, restore, undo, log]
