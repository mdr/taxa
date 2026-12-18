import { When } from "@taxa/shared/tasks/when"
import { z } from "zod"
import {
  CreateTaskRequestSchema,
  UpdateTaskRequestSchema,
  type UpdateTaskRequest
} from "@taxa/shared/tasks/task-requests"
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
import { activityLines } from "../format/activity-format.ts"
import { taskDetail, taskLines } from "../format/task-format.ts"
import { taskGroups } from "../format/task-groups.ts"
import { taskCard } from "../format/task-card.ts"
import { confirmation } from "../format/confirmation.ts"
import { eachTask, MANY_HELP, REFS } from "./each-task.ts"
import { history } from "./history-command.ts"
import { latestComments } from "../format/comment-format.ts"
import { recentOccurrences } from "../format/occurrence-format.ts"
import { readStdinJson, STDIN } from "../input/stdin-json.ts"
import {
  clearedFrom,
  fieldsFrom,
  missedOption,
  repeatedOption,
  TASK_FIELD_HELP,
  TASK_FIELD_OPTIONS
} from "../input/task-input.ts"
import type { RepeatRequest } from "@taxa/shared/tasks/repeat"
import { COMMENT_HELP, COMMENT_OPTION, commentOption } from "../input/comment-option.ts"
import { ifVersion, VERSION_HELP, VERSION_OPTION } from "../input/version-option.ts"

const ALL_WHENS = Object.values(When).join(",")

const NewTasksSchema = z.union([CreateTaskRequestSchema, z.array(CreateTaskRequestSchema).min(1)])

const showTask = async (context: CommandContext, task: Task): Promise<void> => {
  const [domains, followsOn, ledTo, comments, occurrences] = await Promise.all([
    context.client.domains(),
    task.followsOnId === undefined ? undefined : context.client.task(task.followsOnId).catch(() => undefined),
    context.client.tasks({
      followsOn: task.id,
      status: Object.values(TaskStatus).join(","),
      when: ALL_WHENS,
      includeNotStarted: "true"
    }),
    context.client.comments(task.id),
    task.repeat ? context.client.occurrences(task.id) : []
  ])
  const shown = linked(context, task)
  print(context, shown, () => {
    const domain = domains.find(({ id }) => id === task.domainId)
    const today = context.today()
    if (context.style.styled) {
      const card = { today, timeZone: context.io.timeZone, web: context.web, style: context.style }
      return taskCard(task, domain, { followsOn, ledTo }, comments, card) + recentOccurrences(occurrences, today)
    }
    return (
      taskDetail(task, domain, today, shown.url, { followsOn, ledTo }) +
      recentOccurrences(occurrences, today) +
      latestComments(comments, task.ref, context.io.timeZone)
    )
  })
}

/** Says what was added, and where to find it. */
const printAdded = (context: CommandContext, tasks: Task[]): void => {
  const shown = tasks.map((task) => linked(context, task))
  print(context, shown.length === 1 ? shown[0] : shown, () =>
    shown.map(({ ref, title, url }) => `Added ${ref}  ${title}\n${url}`).join("\n")
  )
}

const add: Command = {
  name: "add",
  summary: "Add a task",
  usage: `<title> [options]   or   taxa task add - < task.json
${TASK_FIELD_HELP}
  --item TEXT           A checklist item; again for more, e.g. --item Oxfam --item Shelter
  --idempotency-key KEY  Retrying with the same key never adds it twice
With -, stdin holds one task or an array of them, as the API's CreateTaskRequest.`,
  options: { ...TASK_FIELD_OPTIONS, item: { type: "string", multiple: true }, "idempotency-key": { type: "string" } },
  run: async (context, values, positionals) => {
    const key = stringOption(values, "idempotency-key")
    if (positionals.length === 1 && positionals[0] === STDIN) {
      const requests = await readStdinJson(context.io, NewTasksSchema, "a task or an array of tasks")
      if (Array.isArray(requests)) {
        const tasks: Task[] = []
        for (const [index, request] of requests.entries()) {
          tasks.push(await context.client.createTask(request, key && `${key}#${index}`))
        }
        printAdded(context, tasks)
        return ExitCode.OK
      }
      printAdded(context, [await context.client.createTask(requests, key)])
      return ExitCode.OK
    }
    const title = positionals.join(" ").trim()
    if (title === "") throw new UsageError("Give the task a title.")
    if (missedOption(values) && stringOption(values, "repeat") === undefined)
      throw new UsageError("--missed goes with --repeat: say how it repeats.")
    const task = await context.client.createTask(
      {
        title,
        ...fieldsFrom(values, context.today()),
        tags: repeatedOption(values, "tag"),
        checklist: repeatedOption(values, "item")
      },
      key
    )
    printAdded(context, [task])
    return ExitCode.OK
  }
}

const list: Command = {
  name: "list",
  summary: "List active tasks, most urgent first",
  usage: `[options]
  --domain PREFIX       Only this domain's
  --inbox               Only your Inbox: what's still to sort out
  --tag NAME            Only those with this tag, in any case
  --search WORDS        Only those with every word in their title, notes, tags, checklist or comments, best matches first
  --follows-on TASK     Only those that follow on from this task
  --status LIST         Only these statuses, e.g. done or open,waiting (default: open, in progress, waiting)
  --due                 Only those with a due date, soonest due first, someday ones too
  --when LIST           Only these, e.g. today or soon,someday (today, on a day, soon, any time, someday;
                        default: all of them)
  --all                 Include tasks whose start date is still to come
  --deleted             The bin instead: deleted tasks, the last deleted first (taxa restore brings one back;
                        after 30 days there, one is deleted forever)`,
  options: {
    domain: { type: "string" },
    inbox: { type: "boolean" },
    tag: { type: "string" },
    search: { type: "string" },
    "follows-on": { type: "string" },
    status: { type: "string" },
    due: { type: "boolean" },
    when: { type: "string" },
    all: { type: "boolean" },
    deleted: { type: "boolean" }
  },
  run: async (context, values, positionals) => {
    if (positionals.length > 0) throw new UsageError(`list takes no arguments, got: ${positionals.join(" ")}`)
    const tasks = await context.client.tasks({
      domain: stringOption(values, "domain"),
      status: stringOption(values, "status")?.toUpperCase().replaceAll(" ", "_"),
      inbox: values["inbox"] === true ? "true" : undefined,
      tag: stringOption(values, "tag"),
      search: stringOption(values, "search"),
      followsOn: stringOption(values, "follows-on"),
      includeNotStarted: values["all"] === true ? "true" : undefined,
      // Whenever they're for, someday too, unless asked for some.
      when: stringOption(values, "when")?.toUpperCase().replaceAll(" ", "_") ?? ALL_WHENS,
      due: values["due"] === true ? "true" : undefined,
      deleted: values["deleted"] === true ? "true" : undefined
    })
    print(
      context,
      tasks.map((task) => linked(context, task)),
      () =>
        context.style.styled
          ? taskGroups(tasks, {
              today: context.today(),
              web: context.web,
              style: context.style,
              grouped: stringOption(values, "search") === undefined
            })
          : taskLines(tasks, context.today())
    )
    return ExitCode.OK
  }
}

const show: Command = {
  name: "show",
  summary: "Show everything about a task",
  usage: "<ref>",
  options: {},
  run: async (context, _values, positionals) => {
    await showTask(context, await context.client.task(oneArgument(positionals, "task")))
    return ExitCode.OK
  }
}

const edit: Command = {
  name: "edit",
  summary: "Change a task's fields",
  usage: `<ref>... [options]   or   taxa task edit <ref>... - < changes.json
  --title TEXT          A new title
${TASK_FIELD_HELP}
  --untag NAME          Take a tag off; again for more
  --append-notes TEXT   Add to the end of the notes, keeping what's there (for progress, taxa comment add)
  --clear FIELDS        Empty these fields, e.g. due,estimate (due, scheduled, at, start, estimate, horizon, follows-on, repeat)
${COMMENT_HELP}
${VERSION_HELP}
With -, stdin holds {"set": {...}, "clear": [...], "addTags": [...], "removeTags": [...], "appendNotes": "..."},
as the API's UpdateTaskRequest.
${MANY_HELP}`,
  options: {
    ...TASK_FIELD_OPTIONS,
    title: { type: "string" },
    untag: { type: "string", multiple: true },
    "append-notes": { type: "string" },
    clear: { type: "string" },
    ...COMMENT_OPTION,
    ...VERSION_OPTION
  },
  run: async (context, values, positionals) => {
    const fromStdin = positionals.at(-1) === STDIN
    const refs = fromStdin ? positionals.slice(0, -1) : positionals
    if (refs.includes(STDIN)) throw new UsageError(`- comes last, after the tasks: ${positionals.join(" ")}`)
    const typed = fromStdin ? await readStdinJson(context.io, UpdateTaskRequestSchema, "an update") : undefined
    return eachTask(context, refs, values, async (each, ref, many) => {
      const updated = await each.client.updateTask(
        ref,
        { ...(typed ?? (await editRequest(each, ref, values))), ...commentOption(values) },
        ifVersion(values)
      )
      if (many) print(each, linked(each, updated), () => confirmation("Edited", updated, each))
      else await showTask(each, updated)
      return ExitCode.OK
    })
  }
}

/** The change asked for by edit's options, or a usage error if none was. */
const editRequest = async (context: CommandContext, ref: string, values: OptionValues): Promise<UpdateTaskRequest> => {
  const request = {
    set: {
      ...fieldsFrom(values, context.today()),
      ...(stringOption(values, "title") !== undefined && { title: stringOption(values, "title") }),
      ...(await missedOnly(context, ref, values))
    },
    clear: clearedFrom(values),
    addTags: repeatedOption(values, "tag"),
    removeTags: repeatedOption(values, "untag"),
    appendNotes: stringOption(values, "append-notes")
  }
  const nothing = (list: readonly unknown[] | undefined): boolean => (list ?? []).length === 0
  if (
    Object.keys(request.set).length === 0 &&
    nothing(request.clear) &&
    nothing(request.addTags) &&
    nothing(request.removeTags) &&
    request.appendNotes === undefined
  ) {
    throw new UsageError("Say what to change, e.g. --due friday or --clear due.")
  }
  return request
}

/** --missed alone: the task's repeat as it is, but for what becomes of missed days. */
const missedOnly = async (
  context: CommandContext,
  ref: string,
  values: OptionValues
): Promise<{ repeat?: RepeatRequest }> => {
  const missed = missedOption(values)
  if (!missed || stringOption(values, "repeat") !== undefined) return {}
  const { repeat } = await context.client.task(ref)
  if (!repeat) throw new UsageError(`${ref} doesn't repeat: say how with --repeat.`)
  return { repeat: { ...repeat, missed } }
}

const file: Command = {
  name: "file",
  summary: "File a task: sorted out, out of your Inbox",
  usage: `${REFS} [--domain PREFIX]
  --domain PREFIX       Move it to this domain as it's filed
${VERSION_HELP}
To put it back in your Inbox, taxa task edit <ref> --inbox.
${MANY_HELP}`,
  options: { domain: { type: "string" }, ...VERSION_OPTION },
  run: async (context, values, positionals) => {
    const domain = stringOption(values, "domain")
    const request = { set: { inbox: false, ...(domain !== undefined && { domain }) } }
    return eachTask(context, positionals, values, async (each, ref, many) => {
      const filed = await each.client.updateTask(ref, request, ifVersion(values))
      if (many) print(each, linked(each, filed), () => confirmation("Filed", filed, each))
      else await showTask(each, filed)
      return ExitCode.OK
    })
  }
}

const log: Command = {
  name: "log",
  summary: "Every change to a task, with who made it",
  usage: "<ref>",
  options: {},
  run: async (context, _values, positionals) => {
    const [activity, domains] = await Promise.all([
      context.client.activity(oneArgument(positionals, "task")),
      context.client.domains()
    ])
    const domainName = (id: string): string | undefined => domains.find((domain) => domain.id === id)?.name
    print(context, activity, () => activityLines(activity, context.io.timeZone, { today: context.today(), domainName }))
    return ExitCode.OK
  }
}

export const TASK_COMMANDS: Command[] = [add, list, show, edit, file, log, history]
