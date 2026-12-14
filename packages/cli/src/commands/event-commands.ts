import { activityLines } from "../format/activity-format.ts"
import { addDays } from "@taxa/shared/dates/plain-date"
import { parseEventLookup } from "@taxa/shared/events/event-ref"
import { ClearableEventField, Firmness, type Event, type UpdateEventRequest } from "@taxa/shared/events/event"
import { ExitCode } from "../cli-io.ts"
import {
  linkedEvent,
  oneArgument,
  print,
  stringOption,
  UsageError,
  type Command,
  type CommandContext,
  type OptionValues
} from "../command.ts"
import { eventCard, eventDays } from "../format/event-format.ts"
import { dateOption, movedWhen, newWhenFrom, WHEN_HELP, WHEN_OPTIONS } from "../input/event-input.ts"
import { ifVersion, undoVersion, VERSION_OPTION } from "../input/version-option.ts"

/** How many days `taxa event list` shows when not told: today and the six after. */
const DEFAULT_DAYS = 7

const VERSION_HELP_EVENT = "  --if-version N        Only if the event is still at version N (exit 3 if not)"

/** The event named, by its ref (H-E7) or its id, checked. */
const eventRefFrom = (positionals: string[]): string => {
  const text = oneArgument(positionals, "event, by its ref from taxa event list")
  if (!parseEventLookup(text)) throw new UsageError(`${JSON.stringify(text)} isn't an event: try H-E7 or an id.`)
  return text.trim()
}

const domainNamer = async (context: CommandContext): Promise<(id: string) => string | undefined> => {
  const domains = await context.client.domains()
  return (id) => domains.find((domain) => domain.id === id)?.name
}

const showEvent = async (context: CommandContext, event: Event, heading?: string): Promise<void> => {
  const domainName = await domainNamer(context)
  const linked = linkedEvent(context, event)
  print(context, linked, () => {
    const card = eventCard(
      event,
      linked.url,
      domainName(event.domainId),
      context.today(),
      context.io.timeZone,
      context.style
    )
    return heading === undefined ? card : `${heading}\n\n${card}`
  })
}

const firmnessFrom = (values: OptionValues): Firmness | undefined => {
  if (values["loose"] === true && values["firm"] === true) throw new UsageError("It's either --firm or --loose.")
  if (values["loose"] === true) return Firmness.LOOSE
  return values["firm"] === true ? Firmness.FIRM : undefined
}

const FIELD_OPTIONS = {
  ...WHEN_OPTIONS,
  firm: { type: "boolean" },
  loose: { type: "boolean" },
  domain: { type: "string" },
  place: { type: "string" },
  notes: { type: "string" },
  source: { type: "string" }
} as const

const FIELD_HELP = `${WHEN_HELP}
  --loose               It might happen, and is good to know: a delivery window. Firm (committed) if not
  --domain PREFIX       The domain it's in; needed only when you have more than one
  --place TEXT          Where: an address, a room, a link to join
  --notes TEXT          Markdown
  --source TEXT         Where it came from: an email's subject, a link`

/** The fields the options set, besides when it is. */
const fieldsFrom = (values: OptionValues): NonNullable<UpdateEventRequest["set"]> => {
  const fields = {
    firmness: firmnessFrom(values),
    domain: stringOption(values, "domain"),
    place: stringOption(values, "place"),
    notes: stringOption(values, "notes"),
    source: stringOption(values, "source")
  }
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
}

const events: Command = {
  name: "list",
  summary: "What's happening on some days: today and the next six, if not told",
  usage: `[--from DATE] [--to DATE] [--domain PREFIX]
Each day with anything on, and what: whole days first, then by time. Each event's ref is at the end of its line.`,
  options: { from: { type: "string" }, to: { type: "string" }, domain: { type: "string" } },
  run: async (context, values) => {
    const today = context.today()
    const from = dateOption(values, "from", today) ?? today
    const to = dateOption(values, "to", today) ?? addDays(from, DEFAULT_DAYS - 1)
    if (to < from) throw new UsageError("--to should be on or after --from.")
    const found = await context.client.events({ from, to, domain: stringOption(values, "domain") })
    print(
      context,
      found.map((each) => linkedEvent(context, each)),
      () => eventDays(found, from, to, today)
    )
    return ExitCode.OK
  }
}

const addEvent: Command = {
  name: "add",
  summary: "Add an event: something happening at a time or on some days, not a task to do",
  usage: `<title> --on DATE [options]
${FIELD_HELP}
  --idempotency-key KEY Retrying with the same key never adds it twice
For example: taxa event add "Parcel from Lakeland" --on thu --at 10:00-14:00 --loose`,
  options: { ...FIELD_OPTIONS, "idempotency-key": { type: "string" } },
  run: async (context, values, positionals) => {
    const title = positionals.join(" ")
    if (title.trim() === "") throw new UsageError("Say what the event is.")
    const added = await context.client.addEvent(
      { title, when: newWhenFrom(values, context.today()), ...fieldsFrom(values) },
      stringOption(values, "idempotency-key")
    )
    await showEvent(context, added, "Added")
    return ExitCode.OK
  }
}

const event: Command = {
  name: "show",
  summary: "Show everything about an event",
  usage: "<ref>",
  options: {},
  run: async (context, _values, positionals) => {
    await showEvent(context, await context.client.event(eventRefFrom(positionals)))
    return ExitCode.OK
  }
}

const CLEARABLE: Record<string, ClearableEventField> = {
  place: ClearableEventField.PLACE,
  source: ClearableEventField.SOURCE
}

const editEvent: Command = {
  name: "edit",
  summary: "Change an event: move it, rename it, make it firm or loose",
  usage: `<ref> [options]
  --title TEXT          What it is
${FIELD_HELP}
  --firm                Committed, not just might happen
  --clear place,source  Take out where it is, or where it came from
${VERSION_HELP_EVENT}
Moving whole days keeps how many there are, unless --until says.`,
  options: { ...FIELD_OPTIONS, title: { type: "string" }, clear: { type: "string" }, ...VERSION_OPTION },
  run: async (context, values, positionals) => {
    const id = eventRefFrom(positionals)
    const current = await context.client.event(id)
    const when = movedWhen(values, context.today(), current.when)
    const title = stringOption(values, "title")
    const clear = (stringOption(values, "clear") ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name !== "")
      .map((name) => {
        const field = CLEARABLE[name]
        if (field === undefined) throw new UsageError(`--clear takes place or source, not ${JSON.stringify(name)}.`)
        return field
      })
    const set = { ...fieldsFrom(values), ...(title !== undefined && { title }), ...(when !== undefined && { when }) }
    if (Object.keys(set).length === 0 && clear.length === 0) throw new UsageError("Say what to change.")
    await showEvent(context, await context.client.updateEvent(id, { set, clear }, ifVersion(values)), "Changed")
    return ExitCode.OK
  }
}

const deleteEvent: Command = {
  name: "delete",
  summary: "Delete an event (taxa restore brings it back)",
  usage: `<ref>\n${VERSION_HELP_EVENT}`,
  options: { ...VERSION_OPTION },
  run: async (context, values, positionals) => {
    const deleted = await context.client.deleteEvent(eventRefFrom(positionals), ifVersion(values))
    print(context, linkedEvent(context, deleted), () => `Deleted ${deleted.ref}  ${deleted.title}`)
    return ExitCode.OK
  }
}

const restoreEvent: Command = {
  name: "restore",
  summary: "Bring back a deleted event",
  usage: "<ref>",
  options: {},
  run: async (context, _values, positionals) => {
    await showEvent(context, await context.client.restoreEvent(eventRefFrom(positionals)), "Restored")
    return ExitCode.OK
  }
}

const eventLog: Command = {
  name: "log",
  summary: "Every change to an event, with who made it",
  usage: "<ref>",
  options: {},
  run: async (context, _values, positionals) => {
    const [activity, domainName] = await Promise.all([
      context.client.eventActivity(eventRefFrom(positionals)),
      domainNamer(context)
    ])
    print(context, activity, () => activityLines(activity, context.io.timeZone, { today: context.today(), domainName }))
    return ExitCode.OK
  }
}

const undoEvent: Command = {
  name: "undo",
  summary: "Undo a change to an event, by its number in taxa log",
  usage: `<ref> --version N
Undoing adding it deletes it; undoing deleting it restores it. Undoing an undo redoes it.
Exit 3 if what the change did has been changed since.`,
  options: { version: { type: "string" } },
  run: async (context, values, positionals) => {
    const id = eventRefFrom(positionals)
    const version = undoVersion(values, "taxa log")
    const undone = await context.client.undoEvent(id, version)
    print(context, linkedEvent(context, undone), () => `Undid change ${version} to ${undone.ref}  ${undone.title}`)
    return ExitCode.OK
  }
}

export const EVENT_COMMANDS: Command[] = [
  events,
  addEvent,
  event,
  editEvent,
  deleteEvent,
  restoreEvent,
  undoEvent,
  eventLog
]
