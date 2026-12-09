import {
  CHANGES_PATH,
  FeedPageSchema,
  SNAPSHOT_PATH,
  SnapshotPageSchema,
  type FeedPage,
  type SnapshotPage
} from "./changes.ts"
import { OPS_PATH, OpAnswerSchema, type OpAnswerBody, type OpBody } from "./ops.ts"
import type { ChecklistRequest } from "../tasks/checklist.ts"
import {
  DAY_PLANS_PATH,
  DayPlanSchema,
  type DayPlan,
  type MoveInDayPlanRequest,
  type SetDayPlanRequest
} from "../days/day-plan.ts"
import { BIN_PATH, PurgedSchema } from "../tasks/bin.ts"
import type { IsoDate } from "../dates/plain-date.ts"
import type { AgentId, ApiKeyId, SessionId } from "../ids.ts"
import {
  EVENTS_PATH,
  EventSchema,
  type CreateEventRequest,
  type Event,
  type ListEventsQuery,
  type UpdateEventRequest
} from "../events/event.ts"
import {
  COMMENTS_PATH,
  CommentSchema,
  type AddCommentRequest,
  type Comment,
  type EditCommentRequest
} from "../comments/comment.ts"
import type { Ms, Version } from "../units.ts"
import { z } from "zod"
import { ActivitySchema, TIMELINE_PATH, type Activity } from "../activity/activity.ts"
import type { KindName } from "../kinds/kind.ts"
import { DOMAINS_PATH, DomainSchema, type CreateDomainRequest, type Domain } from "../domains/domain.ts"
import { AGENT_CONTEXT_HEADER, ME_PATH, MeSchema, PERSON_HEADER, TIME_ZONE_HEADER, type Me } from "../identity/actor.ts"
import type { TimeZone } from "../dates/plain-date.ts"
import {
  AGENTS_PATH,
  AgentSchema,
  ApiKeySchema,
  CreatedKeySchema,
  KEYS_PATH,
  type Agent,
  type ApiKey,
  type CreatedKey
} from "../identity/agent.ts"
import {
  type ChangeStatusRequest,
  type RecordOccurrenceRequest,
  type CreateTaskRequest,
  type ListTasksQuery,
  type UpdateTaskRequest
} from "../tasks/task-requests.ts"
import { TASKS_PATH, TaskSchema, type Task } from "../tasks/task.ts"
import { OccurrenceSchema, type Occurrence } from "../tasks/occurrence.ts"
import { TAGS_PATH, TagSummarySchema, type RenameTagRequest, type TagSummary } from "../tasks/tags.ts"
import {
  CURRENT_SESSION_PATH,
  CurrentSessionSchema,
  SESSIONS_PATH,
  SessionSchema,
  type CreateSessionRequest,
  type Session,
  type UpdateSessionRequest
} from "../sessions/session.ts"
import { CLIENT_HEADER, clientHeader, type ClientId } from "./client-version.ts"
import { HEALTH_PATH, HealthSchema, type Health } from "./health.ts"
import { definedFields } from "../objects.ts"
import { IDEMPOTENCY_KEY_HEADER, ProblemSchema, ProblemType, type Problem } from "./problem.ts"

export interface TaxaClientOptions {
  /** Where the server is; "" for the page's own origin. */
  baseUrl: string
  apiKey?: string
  /** For agents: what they're working on, recorded with their changes. */
  agentContext?: string
  /** The time zone the caller is in now, sent with each request so a person's stays up to date as they travel. */
  timeZone?: () => TimeZone
  /** What this client is, sent with each request so the server can turn away one that's too old. */
  client?: ClientId
  fetch?: typeof fetch
  /** Given what each change made answers with, as it answers: the web app notes the versions it made itself. */
  changed?: (result: unknown) => void
  /** How long a request may take before it's given up as unanswered: a stalled connection mustn't hold everything behind it. */
  timeout?: Ms
  /** Who the caller expects to be signed in: the web app's page, which is refused as anyone else. */
  person?: () => string | undefined
}

/** The API answered with a problem, or not at all. */
export class TaxaApiError extends Error {
  readonly status: number
  readonly problem: Problem
  /** Whether Taxa itself answered, with its own problem; not, say, a proxy's error page. */
  readonly fromTaxa: boolean

  constructor(status: number, problem: Problem, fromTaxa = true) {
    super(problem.message)
    this.status = status
    this.problem = problem
    this.fromTaxa = fromTaxa
  }
}

/** A problem as Taxa answers one, whatever its type. */
const UnknownProblemSchema = z.object({ type: z.string(), message: z.string() })

interface RequestOptions {
  method?: string
  body?: unknown
  ifMatch?: Version
  idempotencyKey?: string
  /** Asked of whoever's signed in, as they are, whoever the page expects. */
  anyone?: boolean
}

const ListSchema = <T extends z.ZodType>(item: T): z.ZodObject<{ items: z.ZodArray<T> }> =>
  z.object({ items: z.array(item) })

/** The Taxa HTTP API, typed: what the CLI, the web app and the tests talk through. */
export class TaxaClient {
  readonly #options: TaxaClientOptions

  constructor(options: TaxaClientOptions) {
    this.#options = options
  }

  health(): Promise<Health> {
    return this.#request(HealthSchema, HEALTH_PATH)
  }

  me(): Promise<Me> {
    return this.#request(MeSchema, ME_PATH, { anyone: true })
  }

  /** What's changed since a point in the change log, for a client keeping its own copy. */
  changes(since: number, feedId?: string): Promise<FeedPage> {
    const query = new URLSearchParams(definedFields({ since: String(since), feedId }))
    return this.#request(FeedPageSchema, `${CHANGES_PATH}?${query}`)
  }

  /** A page of everything its caller can see, or of one domain's: ask again with `next` until there isn't one. */
  snapshot(page: { kind?: KindName; after?: string; domain?: string } = {}): Promise<SnapshotPage> {
    return this.#request(SnapshotPageSchema, `${SNAPSHOT_PATH}?${new URLSearchParams(definedFields(page))}`)
  }

  /** One operation on a record of any kind, as the web app sends what it queued. */
  op(body: OpBody): Promise<OpAnswerBody> {
    return this.#request(OpAnswerSchema, OPS_PATH, { method: "POST", body })
  }

  async domains(): Promise<Domain[]> {
    return (await this.#request(ListSchema(DomainSchema), DOMAINS_PATH)).items
  }

  /** Deletes a domain once it has no tasks, even in the Bin. */
  deleteDomain(domain: string): Promise<Domain> {
    return this.#request(DomainSchema, `${DOMAINS_PATH}/${encodeURIComponent(domain)}`, { method: "DELETE" })
  }

  createDomain(request: CreateDomainRequest, idempotencyKey?: string): Promise<Domain> {
    return this.#request(DomainSchema, DOMAINS_PATH, {
      method: "POST",
      body: request,
      idempotencyKey
    })
  }

  async tasks(query: ListTasksQuery = {}): Promise<Task[]> {
    const search = new URLSearchParams(definedFields(query))
    const suffix = search.size > 0 ? `?${search}` : ""
    return (await this.#request(ListSchema(TaskSchema), `${TASKS_PATH}${suffix}`)).items
  }

  task(ref: string): Promise<Task> {
    return this.#request(TaskSchema, taskPath(ref))
  }

  createTask(request: CreateTaskRequest, idempotencyKey?: string): Promise<Task> {
    return this.#request(TaskSchema, TASKS_PATH, {
      method: "POST",
      body: request,
      idempotencyKey
    })
  }

  /** `ifMatch`: the version you last saw; the change is refused if the task has moved on since. */
  updateTask(ref: string, request: UpdateTaskRequest, ifMatch?: Version): Promise<Task> {
    return this.#request(TaskSchema, taskPath(ref), { method: "PATCH", body: request, ifMatch })
  }

  changeStatus(ref: string, request: ChangeStatusRequest, ifMatch?: Version): Promise<Task> {
    return this.#request(TaskSchema, `${taskPath(ref)}/status`, { method: "POST", body: request, ifMatch })
  }

  deleteTask(ref: string, ifMatch?: Version): Promise<Task> {
    return this.#request(TaskSchema, taskPath(ref), { method: "DELETE", ifMatch })
  }

  restoreTask(ref: string): Promise<Task> {
    return this.#request(TaskSchema, `${taskPath(ref)}/restore`, { method: "POST" })
  }

  /** Deletes a task in the bin for good. */
  async purgeTask(ref: string): Promise<void> {
    await this.#request(PurgedSchema, `${taskPath(ref)}/purge`, { method: "POST" })
  }

  /** Deletes every task in the bin for good; how many. */
  async emptyBin(): Promise<number> {
    return (await this.#request(PurgedSchema, `${BIN_PATH}/empty`, { method: "POST" })).purged
  }

  /** Takes back the change that brought a task to `version`; undoing an undo redoes it. */
  /** Does or skips a repeating task's occurrence, moving it on to its next date. */
  recordOccurrence(ref: string, request: RecordOccurrenceRequest): Promise<Task> {
    return this.#request(TaskSchema, `${taskPath(ref)}/occurrences`, { method: "POST", body: request })
  }

  /** Adds, ticks, rewords or removes a checklist item, or makes one a task of its own. */
  changeChecklist(ref: string, request: ChecklistRequest): Promise<Task> {
    return this.#request(TaskSchema, `${taskPath(ref)}/checklist`, { method: "POST", body: request })
  }

  /** A repeating task's occurrences, the latest first. */
  async occurrences(ref: string): Promise<Occurrence[]> {
    return (await this.#request(ListSchema(OccurrenceSchema), `${taskPath(ref)}/occurrences`)).items
  }

  undoTask(ref: string, version: Version): Promise<Task> {
    return this.#request(TaskSchema, `${taskPath(ref)}/undo`, { method: "POST", body: { version } })
  }

  async activity(ref: string): Promise<Activity[]> {
    return (await this.#request(ListSchema(ActivitySchema), `${taskPath(ref)}/activity`)).items
  }

  /** Every change to a task, event or comment, oldest first, whichever kind it is. */
  async timeline(kind: KindName, record: string): Promise<Activity[]> {
    return (await this.#request(ListSchema(ActivitySchema), `${TIMELINE_PATH}/${kind}/${encodeURIComponent(record)}`))
      .items
  }

  /** A task's comments, oldest first. */
  async comments(ref: string): Promise<Comment[]> {
    return (await this.#request(ListSchema(CommentSchema), `${taskPath(ref)}/comments`)).items
  }

  /** Adds a comment to a task, leaving the task itself as it is. */
  addComment(ref: string, request: AddCommentRequest, idempotencyKey?: string): Promise<Comment> {
    return this.#request(CommentSchema, `${taskPath(ref)}/comments`, { method: "POST", body: request, idempotencyKey })
  }

  /** A comment, deleted or not: by its ref (H-142/3) or its id. */
  comment(ref: string): Promise<Comment> {
    return this.#request(CommentSchema, commentPath(ref))
  }

  editComment(ref: string, request: EditCommentRequest, ifMatch?: Version): Promise<Comment> {
    return this.#request(CommentSchema, commentPath(ref), { method: "PATCH", body: request, ifMatch })
  }

  deleteComment(ref: string, ifMatch?: Version): Promise<Comment> {
    return this.#request(CommentSchema, commentPath(ref), { method: "DELETE", ifMatch })
  }

  /** Takes back the change that brought a comment to `version`; undoing an undo redoes it. */
  undoComment(ref: string, version: Version): Promise<Comment> {
    return this.#request(CommentSchema, `${commentPath(ref)}/undo`, { method: "POST", body: { version } })
  }

  restoreComment(ref: string): Promise<Comment> {
    return this.#request(CommentSchema, `${commentPath(ref)}/restore`, { method: "POST" })
  }

  /** Events touching any day from `from` to `to`; the next seven days from today if not given. */
  async events(query: ListEventsQuery = {}): Promise<Event[]> {
    const search = new URLSearchParams(definedFields(query))
    const suffix = search.size > 0 ? `?${search}` : ""
    return (await this.#request(ListSchema(EventSchema), `${EVENTS_PATH}${suffix}`)).items
  }

  event(ref: string): Promise<Event> {
    return this.#request(EventSchema, `${EVENTS_PATH}/${encodeURIComponent(ref)}`)
  }

  addEvent(request: CreateEventRequest, idempotencyKey?: string): Promise<Event> {
    return this.#request(EventSchema, EVENTS_PATH, { method: "POST", body: request, idempotencyKey })
  }

  updateEvent(ref: string, request: UpdateEventRequest, ifMatch?: Version): Promise<Event> {
    return this.#request(EventSchema, `${EVENTS_PATH}/${encodeURIComponent(ref)}`, {
      method: "PATCH",
      body: request,
      ifMatch
    })
  }

  deleteEvent(ref: string, ifMatch?: Version): Promise<Event> {
    return this.#request(EventSchema, `${EVENTS_PATH}/${encodeURIComponent(ref)}`, { method: "DELETE", ifMatch })
  }

  restoreEvent(ref: string): Promise<Event> {
    return this.#request(EventSchema, `${EVENTS_PATH}/${encodeURIComponent(ref)}/restore`, { method: "POST" })
  }

  /** Takes back the change that brought an event to `version`; undoing an undo redoes it. */
  undoEvent(ref: string, version: Version): Promise<Event> {
    return this.#request(EventSchema, `${EVENTS_PATH}/${encodeURIComponent(ref)}/undo`, {
      method: "POST",
      body: { version }
    })
  }

  async eventActivity(ref: string): Promise<Activity[]> {
    return (await this.#request(ListSchema(ActivitySchema), `${EVENTS_PATH}/${encodeURIComponent(ref)}/activity`)).items
  }

  /** The tags on tasks you can see, by name. */
  async tags(): Promise<TagSummary[]> {
    return (await this.#request(ListSchema(TagSummarySchema), TAGS_PATH)).items
  }

  /** Renames a tag on every task you can see that has it. */
  renameTag(request: RenameTagRequest): Promise<{ renamed: number }> {
    return this.#request(z.object({ renamed: z.number() }), `${TAGS_PATH}/rename`, { method: "POST", body: request })
  }

  /** Your session under way, if there is one. */
  async currentSession(): Promise<Session | undefined> {
    return (await this.#request(CurrentSessionSchema, CURRENT_SESSION_PATH)).session
  }

  session(id: SessionId): Promise<Session> {
    return this.#request(SessionSchema, sessionPath(id))
  }

  createSession(request: CreateSessionRequest, idempotencyKey?: string): Promise<Session> {
    return this.#request(SessionSchema, SESSIONS_PATH, { method: "POST", body: request, idempotencyKey })
  }

  updateSession(id: SessionId, request: UpdateSessionRequest, ifMatch?: Version): Promise<Session> {
    return this.#request(SessionSchema, sessionPath(id), { method: "PATCH", body: request, ifMatch })
  }

  /** The order you mean to do a day's tasks in. */
  dayPlan(date: IsoDate): Promise<DayPlan> {
    return this.#request(DayPlanSchema, dayPlanPath(date))
  }

  setDayPlan(date: IsoDate, request: SetDayPlanRequest): Promise<DayPlan> {
    return this.#request(DayPlanSchema, dayPlanPath(date), { method: "PUT", body: request })
  }

  /** Moves one task in a day's order, the rest staying where they are. */
  moveInDayPlan(date: IsoDate, request: MoveInDayPlanRequest, ifMatch?: Version): Promise<DayPlan> {
    return this.#request(DayPlanSchema, `${dayPlanPath(date)}/move`, { method: "POST", body: request, ifMatch })
  }

  async agents(): Promise<Agent[]> {
    return (await this.#request(ListSchema(AgentSchema), AGENTS_PATH)).items
  }

  createAgent(name: string): Promise<Agent> {
    return this.#request(AgentSchema, AGENTS_PATH, { method: "POST", body: { name } })
  }

  async keys(): Promise<ApiKey[]> {
    return (await this.#request(ListSchema(ApiKeySchema), KEYS_PATH)).items
  }

  createKey(name: string, agentId?: AgentId): Promise<CreatedKey> {
    return this.#request(CreatedKeySchema, KEYS_PATH, { method: "POST", body: { name, agentId } })
  }

  revokeKey(id: ApiKeyId): Promise<ApiKey> {
    return this.#request(ApiKeySchema, `${KEYS_PATH}/${encodeURIComponent(id)}`, { method: "DELETE" })
  }

  #headers({ body, ifMatch, idempotencyKey, anyone }: RequestOptions): Record<string, string> {
    const { apiKey, agentContext, timeZone, client, person } = this.#options
    const expected = anyone === true ? undefined : person?.()
    const headers: Record<string, string> = {}
    if (body !== undefined) headers["content-type"] = "application/json"
    if (apiKey) headers["authorization"] = `Bearer ${apiKey}`
    if (agentContext) headers[AGENT_CONTEXT_HEADER] = agentContext
    if (timeZone) headers[TIME_ZONE_HEADER] = timeZone()
    if (client) headers[CLIENT_HEADER] = clientHeader(client)
    if (ifMatch !== undefined) headers["if-match"] = `"${ifMatch}"`
    if (idempotencyKey) headers[IDEMPOTENCY_KEY_HEADER] = idempotencyKey
    if (expected) headers[PERSON_HEADER] = expected
    return headers
  }

  async #request<T extends z.ZodType>(
    schema: T,
    path: string,
    { method = "GET", body, ifMatch, idempotencyKey, anyone = false }: RequestOptions = {}
  ): Promise<z.infer<T>> {
    const { baseUrl, fetch: fetchFn = fetch, timeout } = this.#options
    const headers = this.#headers({ body, ifMatch, idempotencyKey, anyone })
    const response = await fetchFn(`${baseUrl}${path}`, {
      method,
      headers,
      credentials: "include",
      signal: timeout === undefined ? undefined : AbortSignal.timeout(timeout),
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    const json: unknown = await response.json().catch(() => undefined)
    if (response.ok) {
      const result: z.infer<T> = schema.parse(json)
      if (method !== "GET") this.#options.changed?.(result)
      return result
    }
    const problem = ProblemSchema.safeParse(json)
    if (problem.success) throw new TaxaApiError(response.status, problem.data)
    // Taxa's, of a type a newer server knows and this doesn't: taken by its status, with its message.
    const unknown = UnknownProblemSchema.safeParse(json)
    if (unknown.success)
      throw new TaxaApiError(response.status, { type: ProblemType.INVALID_REQUEST, message: unknown.data.message })
    throw new TaxaApiError(
      response.status,
      { type: ProblemType.INVALID_REQUEST, message: `The server answered ${response.status}.` },
      false
    )
  }
}

const taskPath = (ref: string): string => `${TASKS_PATH}/${encodeURIComponent(ref)}`
const commentPath = (ref: string): string => `${COMMENTS_PATH}/${encodeURIComponent(ref)}`
const dayPlanPath = (date: IsoDate): string => `${DAY_PLANS_PATH}/${date}`

const sessionPath = (id: SessionId): string => `${SESSIONS_PATH}/${encodeURIComponent(id)}`
