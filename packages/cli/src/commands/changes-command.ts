import { FeedRecordType, type FeedPage, type FeedRecord } from "@taxa/shared/api/changes"
import { ExitCode } from "../cli-io.ts"
import { print, stringOption, UsageError, type Command } from "../command.ts"

/** A record the feed told of, in a line: what happened, its kind, its reference or id, and its title or text. */
const lineOf = (record: FeedRecord): string => {
  if (record.type === FeedRecordType.SCOPE) return `${record.member ? "joined" : "left"}  domain ${record.domainId}`
  if (record.type === FeedRecordType.GONE) return `gone    ${record.kind} ${record.id}`
  const { ref, title, body } = record.value as { ref?: string; title?: string; body?: string }
  return [`changed ${record.kind} ${ref ?? record.id}`, title ?? body].filter(Boolean).join("  ")
}

const humanOf = (page: FeedPage): string =>
  [
    ...(page.records.length === 0 ? ["Nothing's changed."] : page.records.map(lineOf)),
    page.more
      ? `There's more: taxa changes --since ${page.cursor}`
      : `Up to date at ${page.cursor}: taxa changes --since ${page.cursor} for what changes next.`
  ].join("\n")

const sinceOf = (text: string | undefined): number => {
  const since = Number(text ?? "0")
  if (!Number.isSafeInteger(since) || since < 0)
    throw new UsageError(`--since takes a point in the change log, such as 4812.`)
  return since
}

/** `taxa changes`: the records changed since a point in the change log, each once, as they are now. */
export const CHANGES_COMMAND: Command = {
  name: "changes",
  summary: "What's changed since a point in the change log, for keeping a copy up to date",
  usage: `[--since N]
Each task, event, comment, plan or session you can see that changed since N (from the start if not given),
once, as it is now, or gone if you can no longer see it; and domains you joined or left. It ends with
the point to read on from.`,
  options: { since: { type: "string" } },
  run: async (context, values) => {
    const page = await context.client.changes(sinceOf(stringOption(values, "since")))
    print(context, page, () => humanOf(page))
    return ExitCode.OK
  }
}
