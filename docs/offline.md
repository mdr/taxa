# Offline

> **Shelved, 10 December 2026.** `main` was put back to v0.17.0's code.
> Stage 0 (the generic core) is in v0.17.0 and on `main`. Stages 1 to 4, and
> every _As built_ or _Since_ note about them below, describe code that's
> only on the `offline-shelved` branch, not on `main`.

Status: **Agreed** (4 December 2026): the pattern and decisions 1–9 below,
and Stage 0 first. Stage 0 is built: the contract,
`applyOp`, tasks, comments, events, day plans and sessions on it, and
version handling. Notes marked _As built_ say where the code differs from the design.
Nothing else is built yet. It fills in
"Concurrency, sync and offline" in [design.md](design.md) and Stage 5 of
[plan.md](plan.md); where it departs from either, it says so, and those
documents change once this is agreed.

Paths are relative to the repository, as of `69b83ee`. External claims are
cited as [n], listed under Sources. What couldn't be verified is listed at
the end.

## Summary

Taxa will hold many kinds of thing: tasks, events, comments, day plans,
sessions, and later settings and whatever else. This design is one sync
mechanism that all of them use, not a design for tasks that others copy.

- **A kind declares itself once** (the contract, below): its scope, its
  fields and how each merges, its operations, its lists. Everything else is
  generic and written against that declaration.
- **The server has one way to change anything**, `applyOp`: idempotent by
  operation id, versioned, recording what changed and what it replaced.
  The existing endpoints become thin doors onto it, and the web app's
  outbox uses one new door, `POST /api/ops`.
- **The server has one way to say something changed**: a row in a change
  log, with a sequence number. `GET /api/changes?since=N` returns whole
  current records of any kind, and what's no longer visible. The SSE stream
  becomes a hint to ask.
- **The web app has one replica and one outbox.** The
  replica is a copy of the person's data in IndexedDB. What's shown is the
  replica with the outbox applied on top. Lists are worked out in the
  browser by the same functions the server uses.
- **Concurrent changes merge by a rule declared per field:** single
  values, sets, ordered lists and text each have one. Taxa doesn't ask:
  it merges silently where the result is unambiguous, and where a value is
  replaced, leaves a line in the timeline with a way to put it back. It
  interrupts only when something would otherwise be lost for good.
- **Undo** cancels an operation not yet sent, and otherwise queues the
  server's own undo.
- The server stays the only authority. No CRDTs for now: section 7
  compares the approaches, and says when a text field would move to one.

The largest costs are moving every kind onto the generic core (Stage 0) and
replacing TanStack Query with the store service (Stage 2). The largest risks
are iOS, which nothing here has been tested on, and the outbox, which is the
only data that exists nowhere else.

### Two logs

Taxa will have two logs. They answer different questions.

|                                 | Activity log (exists)                                  | Change log (new)                                      |
| ------------------------------- | ------------------------------------------------------ | ----------------------------------------------------- |
| Answers                         | What happened to this, and who did it?                 | What must I fetch again since I last looked?          |
| Read by                         | People and agents: a task's timeline, `taxa log`, undo | Clients keeping a copy: the web app, `taxa changes`   |
| Holds                           | The values before and after, for each field            | No values: which record, who can see it, which fields |
| Covers                          | Kinds with a history worth reading                     | Every write to every synced kind, purges included     |
| Ordered                         | Per record, by version                                 | Across everything, by one sequence                    |
| When a task is deleted for good | Its entries are wiped                                  | Gains a row, so clients drop it                       |

The activity log can't do the second job. Purging wipes it, day plans and
sessions never write to it, and it holds what people wrote. The change log
can't do the first: it holds nothing to read. One write makes both rows, in
one transaction.

## Where things stand

The server was built for this, for tasks: field-level writes
(`packages/shared/src/tasks/task-requests.ts`), versions and `If-Match`,
client-chosen ids, soft deletes, an activity log with `from` and `to` for
every field, and undo by version. Without `If-Match`, a change already
applies to whatever is there (`changeTask` in
`packages/server/src/tasks/task-service.ts`). The web app is online-only:
no service worker, no IndexedDB, no queue.

Found while reading, and shaping what follows:

- **Each kind has its own copy of the machinery.** `changeTask`,
  `changeComment` (`comments/comment-service.ts`), `changeEvent`
  (`events/event-service.ts`) and the session's update each lock, check the
  version, save and log, separately. Undo is written three times
  (`tasks/task-undo.ts`, `comment-service.ts`, `events/event-undo.ts`). The
  web app has three change services to match. They've drifted: see Gaps
  between kinds.
- **Much of the list logic is already shared.** `listTasks` asks SQL only
  for visibility, status, domain, Inbox and follow-on. Start dates, tags,
  "when", search and order are TypeScript from `shared`.
- **Idempotency covers creates only, and isn't atomic**
  (`http/idempotency.ts`). A retried checklist `ADD` adds its lines twice.
  A crash between a create and storing its key turns the retry into a 400.
- **Purges are silent.** `purging.ts` writes no activity entry, and the
  nightly clear-out isn't announced on the stream.
- **A 500 answers with `ProblemType.INVALID_REQUEST`** (`app.ts`), so retry
  decisions must go by status code.
- **Domain membership can't change yet**, and tasks have no manual order
  yet. Visibility already changes when a task moves domain, or goes in or
  out of someone's Inbox (`selectVisible` in `task-store.ts`).
- **The browser tests** run against a Vite dev server, in Chrome, with each
  tab its own browser context (`packages/web/browser/`).

## Decisions

| Decision                                     | Chosen                                                                                                                               | Alternatives, and why not                                                                                                                                                                                                                                             |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generality                                   | One contract per kind; generic core on server and client                                                                             | **Per-kind sync, as the code is today:** every new kind pays again, and each copy drifts.                                                                                                                                                                             |
| How operations reach the server              | One core, `applyOp`. The web app's outbox uses `POST /api/ops`; the existing endpoints stay, as doors onto the same core             | **Only the existing endpoints:** each needs the same new headers and a new answer shape, and each new kind adds routes the outbox must learn. **Only `/api/ops`:** agents and the CLI lose a readable API, which design.md calls the product.                         |
| The feed's clock                             | A change log beside the activity log (agreed)                                                                                        | See Two logs.                                                                                                                                                                                                                                                         |
| What the feed carries                        | Whole current records, and "gone" markers                                                                                            | **Deltas:** the client would need every kind's rules to apply them, and purging wipes them. Linear and Fastmail send state [33][46].                                                                                                                                  |
| Sequence order equals commit order           | An advisory lock taken just before the log rows are written                                                                          | **Nothing:** a reader at N can miss a lower number that commits later [49][50]. **An `xmin` horizon:** correct, but one long transaction stalls every client [50][51].                                                                                                |
| Live updates                                 | SSE says "changed, at sequence N"; data comes only from the feed                                                                     | **Records over SSE:** two paths for the same data. Replicache's "poke" carries none [34].                                                                                                                                                                             |
| Local storage                                | IndexedDB through `idb` 8, with one generic `records` store                                                                          | **Dexie 4:** 31 kB gzipped against 1.5 kB [20], and live queries the store service doesn't need. **A store per kind:** an IndexedDB upgrade for every new kind. **SQLite on OPFS:** a large download; Notion needed a SharedWorker and locks to stop corruption [36]. |
| Where lists are worked out                   | In memory, by each kind's list functions in `shared`                                                                                 | **IndexedDB cursors:** slow in Safari [17], and a second query language.                                                                                                                                                                                              |
| What's shown while changes are pending       | Replica plus outbox, recomputed                                                                                                      | **Optimistic writes into the replica:** needs inverse patches to back out. Superhuman, Fastmail, Linear and Replicache all keep the two apart [37][46][33][34].                                                                                                       |
| How concurrent changes are resolved          | Server authority, intent operations, and a merge rule per field; later arrival wins where a rule can't merge                         | Compared in section 7: later-wins alone, operational transformation, CRDTs for everything or for text, three-way merge.                                                                                                                                               |
| Telling the person                           | Never a question. A timeline line with Put back when a value is replaced; an interruption only when something would be lost for good | **A panel of conflicts with "Keep mine / Use theirs"** (an earlier draft): asks about something already settled. **Refuse stale changes (today's 409):** right for an agent, wrong for something typed four hours ago on a train.                                     |
| Detecting a replaced value                   | In `applyOp`, from the change log's field names and client ids                                                                       | **In the client, from the activity log:** only works for kinds that keep one.                                                                                                                                                                                         |
| Text                                         | A three-way merge by block; overlaps fall back to later-wins, with the other text in history                                         | **Later-wins alone:** loses work that could have merged. **Yjs:** when people need to type in the same notes at once (section 7).                                                                                                                                     |
| Undo offline                                 | Cancel if unsent and last for its record; otherwise queue the server's undo                                                          | **A local stack of inverse operations** (Linear [33]): a second copy of what the server decides, such as what to refuse.                                                                                                                                              |
| Sync leadership                              | One tab, by Web Locks, with a heartbeat and `steal`                                                                                  | **A SharedWorker** (Fastmail, Notion [46][36]): one more runtime; phone support not verified. **The service worker:** its lifetime isn't ours, and iOS has no Background Sync [11].                                                                                   |
| Refs for tasks made offline                  | "Pending" until synced, as design.md says                                                                                            | **Number blocks reserved per device:** real refs at once, but a reservation table, and numbers out of order.                                                                                                                                                          |
| A TanStack Query persister, or a sync engine | No (decided earlier)                                                                                                                 | The persister keeps answers, not data. Engines replicate rows past the API's rules.                                                                                                                                                                                   |

## 1. The contract

A **kind** is a type of synced thing. It's declared once, in `shared`, and
the server and web app each bind it to their storage.

```ts
interface Kind<R> {
  name: KindName // TASK, EVENT, COMMENT, DAY_PLAN…
  schema: z.ZodType<R> // its wire shape
  format: number // raised when that shape breaks
  key: (record: R) => string // its id; for a day plan, its date
  scope: Scope
  fields: Record<string, FieldRule>
  operations: Record<string, Operation<R>>
  lists: Record<string, ListRule<R>> // (records, params, context) => R[]
  history: boolean // keeps an activity log, so can be undone
  load: Load // EAGER, or BY_PARENT when first shown
}
```

_As built (slice 1), in `packages/shared/src/kinds/`:_ a kind is declared
over its **state**, `Kind<State>`, not its wire shape. The state is the
fields its operations change (`TaskState`), without its id, version and
deletion, which the core keeps beside it (`Held`), or what's worked out to
show it (a ref, people's names, an item's task). The wire shape is too far
from what's stored for one `apply` to serve both: `inbox` against
`inboxUserId`, names against ids. The web app will turn a record into its
state when it starts predicting (Stage 4). `history` is the names the
core's changes are logged under, or nothing. `lists` and `load` aren't
declared yet: they come with the replica.

### Identity, version, deletion

- **Id:** made by whoever creates it, a UUIDv7. A kind with a natural key
  (a day plan is a person's, for a date) uses that.
- **Version:** an integer, one more with each change that changes
  something. Every kind has one.
- **Deletion:** soft, by `deletedAt`, when the kind can be deleted at all.
  A deleted record is still synced, so it can be shown in a bin and
  restored. "Gone" is different: purged, or no longer visible.

### Scope

Who can see a record, and so whose feeds it appears in.

| Scope    | Visible to                 | Declared as                                                                    | Examples                                   |
| -------- | -------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------ |
| `DOMAIN` | The domain's members       | The field holding the domain; optionally a field that narrows it to one person | Tasks (narrowed while in an Inbox), events |
| `PERSON` | One person                 | The field holding the person                                                   | Day plans, sessions, settings              |
| `PARENT` | Whoever can see its parent | The parent's kind and the field holding its id                                 | Comments and occurrences under a task      |

A record's scope can change (a task moves domain), and a `PARENT` record's
changes whenever its parent's does. The core handles both; a kind only
declares.

### Fields and how they merge

Every field has one rule. It decides what an operation may do to it, what
counts as one change replacing another, and what undo puts back.

| Rule        | Operations                                                | Two changes at once                                                         | A value is replaced when                               | Examples                                                                               |
| ----------- | --------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `SCALAR`    | set, clear                                                | Later arrival wins                                                          | Someone else changed it since this device last saw it  | Title, priority, dates, an event's `when`                                              |
| `TEXT`      | set; append                                               | Append: both apply. Set: a three-way merge by block                         | Overlapping changes: later wins there                  | Notes, a comment's body                                                                |
| `SET`       | add, remove an element                                    | Merge                                                                       | The same element added by one and removed by the other | Tags                                                                                   |
| `LIST`      | insert, move, remove, and operations on an item by its id | Each item has an id and a fractional position, so items merge independently | The same item's same part                              | A checklist, a day plan's order                                                        |
| `REFERENCE` | set, clear                                                | As scalar                                                                   | As scalar; and the operation `needs` what it points at | Domain, follow-on, parent                                                              |
| `GROUP`     | Changed only together, by a named operation               | As scalar, as one field                                                     | Any member changed                                     | Status, with who's working on it, waiting on, follow-up, completed and cancelled times |
| `SERVER`    | None from clients                                         | The server decides                                                          | Never                                                  | A task's number, `updatedAt`, `completedAt`                                            |

`LIST` items have ids made by the client, so an item added offline can be
changed before it's sent, and applying an insert twice inserts once.

_As built:_ four rules, `VALUE` (the table's `SCALAR`), `TEXT`, `SET` and
`LIST`. `REFERENCE`, `GROUP` and `SERVER` are attributes of a `VALUE` field
(`references`, `group`, `server`), as each merges as one value. A field
also declares what people call it, for "you changed H-142's due date
since".

How each rule merges, and why these rules, is section 7.

### Operations

An operation is an intent: "set these fields", "mark done", "tick this
item". Each declares:

```ts
interface Operation<R, Request> {
  request: z.ZodType<Request> // the public request body
  creates: boolean
  needs: (request: Request) => RecordRef[] // records that must exist first
  apply: (record: R | undefined, request: Request, context: OpContext) => Outcome<R>
  effects: boolean // the server does more than `apply` says
  offline: boolean // may be queued; if not, it needs a connection
}
```

- **`apply` is pure and lives in `shared`.** It returns the record after
  the change and what changed (`from` and `to` for each field, as the
  activity log holds them), or a refusal. The server runs it to make the
  change. The web app runs the same function to show the change before
  it's sent. `OpContext` is the actor, the instant, and today in their time
  zone.
- **`needs`** is for records made offline. A comment needs its task; a
  follow-on needs the task it follows.
- **Applying must be safe to repeat** on a record that already includes the
  change. Setting, adding to a set, and inserting by id all are.

_As built:_

- An operation has two request types: its public body (`request`), and
  that with what it names found (`Resolved`), a domain's prefix or a task's
  ref turned into an id. The server's binding resolves, through what the
  caller can see; `apply` is given the resolved one. The web app will
  resolve from its replica.
- `apply` refuses by throwing a `Refusal`, which the core answers as a
  problem: the rules that refuse sit several calls down.
- `OpContext` also carries `newId`, for what `apply` makes when its maker
  didn't say: an occurrence, or a checklist item added without an id (by
  the CLI, or an older client).
- `DELETE`, `RESTORE` and `UNDO` aren't declared by a kind: the core gives
  them to every kind (`CoreOp`), with `UNCREATE` for its own use.
- `needs` isn't declared yet: nothing is queued.

### Server-side effects

What the server does beyond `apply`, in the same transaction. The rules:

- An effect on **the same record** belongs in `apply`, so the client
  predicts it. Marking a task in the Inbox done also files it: that's in
  `changeStatus` already.
- An effect on **another record** is a nested operation through the same
  core: it gets its own version, change-log row and history, under the same
  operation id. Making a checklist item a task creates a task. Deleting a
  task stops it in a session.
- The client needn't predict effects on other records. They arrive by the
  feed. Where a prediction is cheap and wanted, it's the same `apply`.
- **The server's answer always replaces the prediction.** A repeating
  task's next date depends on the day the request arrives; the client's
  guess is only a guess. Replicache says the same of its mutators [34].

_As built:_ a comment made with a change (`comment` on the status, edit and occurrence requests) is another such effect: `taskEffects` makes it through `applyWithin` on the comment kind, and sets its `with_version` to the version the change made, which is how the timeline joins them. `apply` ignores it, so the client needn't predict it.

_As built:_ `apply` logs beside the fields what the server must store
elsewhere (`occurrence`, `missed`), and the kind's `effects` stores it, so
`apply` stays pure and still predicts it. A nested operation may reach a
record its caller can't see: undoing a checklist change uncreates the task
made of an item, which is in its maker's Inbox.

### Undo

A kind with `history` can be undone by the core, generically: take the
change that made a version, and put each field back to its `from` if it
still holds its `to`; a create is uncreated, a delete restored. Refused if
a field has changed since. This is `revertedState` in `task-state.ts`
today, written three times.

_As built:_ `reverted` in `kinds/revert.ts`. What a change logged beside
its fields is turned round the same way, so the kind's `effects` can take
it back.

A kind without history can't be undone by the server. It either goes
without (settings) or its operations have obvious inverses the client
queues (a move back).

### Local storage and lists

- **`load`:** `EAGER` kinds are read into memory at start. `BY_PARENT`
  kinds are read when their parent is shown.
- **`lists`:** pure functions over a kind's records: Today, a tag's tasks,
  a week's events. The server calls the same function after its SQL has
  applied visibility, so the two can't drift.
- A kind declares no stores or indexes. The replica is generic (section 5).

### Evolving

- **Additive changes are free:** a new optional field, a new operation, a
  new list.
- **`format`** is raised when stored records of the kind would be misread.
  The web app then fetches that kind afresh.
- **A new enum value** is tolerated on read (section 11).
- **A new kind** is skipped by clients that don't know it.
- **An operation's request shape** can only gain optional fields, unless
  the kind supplies a migration for queued operations (section 5).

## 2. Kinds, filled in

|                          | Task                                                                                  | Event                                   | Comment                               | Day plan                               |
| ------------------------ | ------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------- | -------------------------------------- |
| Key                      | `id`                                                                                  | `id`                                    | `id`                                  | `date` (and whose)                     |
| Version                  | Has                                                                                   | Has                                     | Has                                   | **Needs one**                          |
| Deletion                 | Soft; a bin; purge                                                                    | Soft                                    | Soft                                  | None                                   |
| Scope                    | `DOMAIN` by `domainId`, narrowed by `inboxUserId`                                     | `DOMAIN` by `domainId`                  | `PARENT`: task, by `taskId`           | `PERSON`                               |
| `SCALAR`                 | title, priority, due, scheduled, time, start, estimate, energy, horizon, repeat       | title, place, `when`, firmness, source  |                                       |                                        |
| `TEXT`                   | notes (set, append)                                                                   | notes                                   | body                                  |                                        |
| `SET`                    | tags                                                                                  |                                         |                                       |                                        |
| `LIST`                   | checklist (items: text, done, task)                                                   |                                         |                                       | `taskIds`                              |
| `REFERENCE`              | domain, follows-on                                                                    | domain                                  | task, author                          | the tasks in it                        |
| `GROUP`                  | status                                                                                |                                         |                                       |                                        |
| `SERVER`                 | number, created, updated, completed, cancelled, horizon set                           | created, updated, added by              | created, edited                       | updated                                |
| Operations               | `CREATE`, `UPDATE`, `STATUS`, `OCCURRENCE`, `CHECKLIST`, `DELETE`, `RESTORE`          | `CREATE`, `UPDATE`, `DELETE`, `RESTORE` | `CREATE`, `EDIT`, `DELETE`, `RESTORE` | `MOVE` (new), `SET` (kept for the CLI) |
| `needs`                  | follows-on; domain                                                                    | domain                                  | its task                              | each task named                        |
| Effects on other records | An occurrence recorded; a task made from an item; a session stopped                   | None                                    | None                                  | None                                   |
| History, so undo         | Yes                                                                                   | Yes                                     | Yes                                   | No: a move's inverse is a move         |
| Load                     | `EAGER`                                                                               | `EAGER`                                 | `BY_PARENT`                           | `EAGER`                                |
| Lists                    | Inbox, a domain, Today, Soon, Someday, a tag, Deadlines, In progress, the bin, search | A range of days                         | A task's, oldest first                | A date's                               |
| Not offline              | Purge, empty bin, rename a tag                                                        |                                         |                                       |                                        |

Other kinds, briefly:

- **Occurrence:** `PARENT` under a task, no operations of its own. It's
  made by the task's `OCCURRENCE` and `STATUS` operations as an effect, and
  synced read-only.
- **Domain:** visible to its members. Create and delete need a connection,
  as prefixes are unique across the installation.
- **Session:** `PERSON`. Has a version; its update is one compound request
  whose effects on tasks are nested operations in its transaction
  (`moveTasks` in `session-effects.ts`). Synced read-only at first (see Open
  questions).
- **Settings:** `PERSON`, a singleton, all `SCALAR`, no history. Today's
  preferences are per device, in `localStorage` (`settings/theme.ts`,
  `notes/notes-mode.ts`, `shortcuts/shortcut-settings.ts`,
  `tasks/list/capture-filing.ts`). Any that should follow the person
  become this kind, and need nothing new from the mechanism.
- **Membership:** not a kind. Joining or leaving a domain changes a
  person's scope, which the feed reports specially (section 4).

_As built:_ a task's `DELETE` and `RESTORE` are the core's. It has one more
operation, `RENAME_TAG`: one task's part of renaming a tag everywhere, not
offline.

_As built (slice 2):_ events and comments are kinds too
(`events/kind/`, `comments/kind/` in `shared`). An event is `CREATE` and
`UPDATE`; a comment is `CREATE` and `EDIT`; delete, restore and undo are the
core's, and neither has a bin, so undoing the making of one deletes it.
A comment's scope is `PARENT`: its task, by `taskId`. Its public create
request is the task's `{ id, body }` with the task from the path; the
operation's own is that plus `task`, as typed. A comment's `editedAt` is
bookkeeping, set when a change changes its text, as a task's
`horizonSetAt` is.

### Adding a kind

1. **`shared`:** its schema, and its `Kind`: scope, field rules,
   operations with `apply`, lists.
2. **Server:** a table (id, version, `deletedAt` if deletable, its scope
   column); a binding that loads and saves a row and states its visibility
   in SQL; any effects.
3. **Server, optional:** routes for agents and the CLI, each a few lines
   over `applyOp`; CLI commands.
4. **Web:** pages, reading through `useList` and `useRecord`, and changing
   through `store.change`. No store, sync, outbox or conflict code.
5. **Tests:** unit tests of its own rules, and a few specs through its
   doors to show it's wired to the core (section 12). The core's own
   specs don't run again for it.
6. If it should be undoable or have a timeline: `history: true`, and its
   `ActivityType` values, which raises the minimum client (section 11).

Nothing changes in the change log, the feed, the replica's layout, the
outbox, the timeline lines or the IndexedDB version.

## 3. The server's generic core

### One way to change anything

`applyOp(caller, op)` is the only code that changes a synced record. In one
transaction it:

1. **Claims the operation id.** Inserts it into `idempotency_keys`; if it's
   there already, answers with what was stored. A second request with the
   same id, arriving mid-flight, waits on the insert and then gets the
   first's answer. Stripe and Brandur Leach both stress that the key and
   the effect must commit together [48].
2. **Finds the kind and checks the request** against the operation's
   schema.
3. **Loads the record, locked,** through the kind's visibility. Not found
   is a 404, unless the operation creates. Creating something whose id
   exists is refused.
4. **Checks `If-Match`** if one was sent: a mismatch is a 409, as today.
5. **Runs `apply`.** A refusal is a 400.
6. **Runs the operation's effects,** as nested operations.
7. If nothing changed, answers so, with no new version.
8. **Saves** the record with its version one up; writes the activity entry
   if the kind keeps history; notes the change for the change log.
9. **Works out what it replaced** (section 7), and records it on the
   activity entry.
10. **Stores the answer** under the operation id, and commits. Then
    announces.

```ts
interface OpAnswer<R> {
  record: R // as it is now
  changed: boolean
  sequence?: number // the change log's, if it changed
  changes: Record<string, FieldChange>
  replaced: Replaced[] // fields where someone else's value was replaced
}
```

This fixes the gaps found: every write is idempotent, atomically; every
write is announced; every kind handles versions, deletion and undo the
same way.

_As built (slice 1), in `packages/server/src/kinds/`:_

- `applyOp(core, caller, serverKind, op, now)`: it's given the kind bound
  to its storage (`ServerKind`: find, insert, save, show, resolve,
  effects).
- **Saving comes before effects** (steps 6 and 8 the other way round), so
  an effect finds the record as changed. Its activity entry still follows
  theirs.
- **The id's row is inserted first and filled in last**, with the kind,
  the operation and the whole answer. The same id sent for a different
  operation is refused (400), not answered with something unrelated. A
  refused operation rolls its claim back, so the same id can try again.
- **No change log yet**, so step 9 reads the record's activity (section
  7), and the answer has no `sequence`.
- **Announcing** is still the middleware's, after any request that
  changes something.
- **Log lines** keep their per-kind codes (`task.updated`…), named by the
  binding.

Idempotency keys are kept until their task is purged today, which is long
enough. If they're ever reaped (Stripe keeps a day, Brandur suggests three
[48]), the outbox must park operations older than the limit, not send them.

_As built (slice 2), the core changed in four small ways:_

- A kind's scope can be `PARENT` (`ScopeType.PARENT`: the parent's kind,
  and the field holding its id). The core no longer reads the domain from
  the state for the activity entry: the binding says (`domainOf`), which for
  a comment is its task's.
- `insert` is given who made the record and when, as an event's and a
  comment's author are kept beside its fields, not in them.
- A binding may refuse a caller who can see a record but may not change it
  (`mayChange`), before `If-Match` is checked: a comment is its author's, and
  the person's whose agent wrote it. Seeing it is `find`'s.
- A binding may say its refusals name the record, not the fields
  (`refusesByRecord`), so an event's and a comment's undo says "changed that
  event since" as before. A record's name starts a sentence capitalised.

And one fix: whether a field still holds what a change logged now ignores
the order of an object's keys, as jsonb hands them back in its own. An
event's `when` is such a value.

_As built (slice 3):_ day plans and sessions are kinds, the first with
`PERSON` scope and the first without history or deletion. What changed:

- **The contract.** `ScopeType.PERSON` (the field holding the person);
  `KeyRule.NATURAL`, for a day plan, known by its date within its person's
  scope; `deletion` is optional, and an operation's `activity` too. The
  core refuses `DELETE`, `RESTORE` and `UNDO` (400) for a kind that can't be
  deleted or keeps no history. A binding says how its activity names a
  record (`entityOf`) only if it keeps history; its `codes` and
  `refuseUndo` are optional likewise; and an operation may file its log
  line by what it did (`codeFor`: a session's update that ends it is
  `session.ended`).
- **A day plan.** Its state is its person and its tasks, each `{ id,
  position }`, where the id is the task's: a `LIST`. The server knows it
  by `userId/date`; callers by its date. One not yet stored is found
  empty, at version 0, and the first change stores it. It's locked by an
  advisory lock on that key, as there may be no row to lock. `SET` (the
  `PUT`) replaces the order, spacing positions afresh, and changes nothing
  if the order is the same; `MOVE` gives one task a position after its
  anchor, or first, or last if the anchor isn't in the plan, and adds a
  task that wasn't. Tasks the caller can't see are left out of a `SET`;
  moving one is a 404.
- **Positions** (`kinds/positions.ts`) are strings of base-62 digits
  compared as text, never ending in the lowest digit, so there's always
  room before and between ([35]'s scheme, without its integer part). Adding
  at either end steps one digit, so keys stay short; between two, the
  midpoint. Ties sort by id. Any key over 24 characters respaces the whole
  list. The stored list is kept in order, so whatever reads the array is
  unchanged, and positions aren't on the wire yet: they come with the
  replica. Migration `0019` gave existing checklists (and the checklists in
  their activity, so undo still matches) and day plans evenly spaced
  positions in their order, and day plans a version of 1.
- **A checklist.** `ADD` takes `ids`, one per text; an item already on the
  checklist isn't added again, so sending it twice adds once. A missing
  anchor puts an `ADD` or a `MOVE` at the end. A `MOVE` changes only the
  moved item's position.
- **A session.** Its rules (`session-state.ts`) moved to `shared`, with its
  kind: `CREATE` and `UPDATE`, neither offline. Its effects move its tasks
  on through the task kind's `STATUS` and the core's `UNDO`, in its
  transaction, so a failure there takes back the session's change too.
- **Several records in one transaction.** `inTransaction` runs work over
  `applyWithin` and writes the log lines once it commits: renaming a tag
  uses it, one `RENAME_TAG` per task.

`GET /api/timeline/{kind}/{record}` gives the activity of any kind that keeps
a history, as the task's and the event's own routes do (kept, as the CLI and
the web app use them).

### Two doors

**`POST /api/ops`**, for the web app's outbox:

```
{ "id": "0193…", "kind": "TASK", "type": "UPDATE", "recordId": "…",
  "request": { "set": { "due": "2026-12-08" } },
  "seen": 7, "madeAt": "2026-12-03T09:12:00Z" }
```

It answers with `OpAnswer`. One operation per request to start; a batch,
stopped at the first refusal, is an easy later addition (Todoist's sync
API is this shape, with a status per command [42]).

**The existing endpoints**, for agents, the CLI and anyone reading the
OpenAPI spec. `PATCH /api/tasks/{ref}` becomes: resolve the ref, build a
`TASK` `UPDATE` operation, call `applyOp`, answer with the record as now.
They gain `Idempotency-Key` on every route for free. `If-Match` stays
theirs: an agent reads, thinks and writes, and should be refused if the
task moved.

_As built (slice 2):_ the event and comment routes are doors too: every one
that changes something takes `Idempotency-Key` and `If-Match`, restore
included. `onceFor` (`http/idempotency.ts`) is gone from them but stays for
creating a domain and starting a session: a domain isn't a kind (its
create needs a connection, and it has no operation of its own yet), and
sessions are slice 3's. It goes when they do.

_As built (slice 3):_ sessions are on the core, so `onceFor` is left only
for creating a domain. Changing a session takes `Idempotency-Key` too, and
both its routes `If-Match`. A day plan's `PUT` is a door (`SET`), with a
second, `POST /api/day-plans/{date}/move` (`MOVE`); both take the two
headers, and answer with the plan's `version`.

_Since:_ `onceFor` is gone. Creating a domain claims its key in its own
transaction, as the core does, so a retry after a crash, or the same request
sent twice at once, gets the domain made the first time. A move can say
`before` a task instead of `after` one; the web app sends moves alone, never
the whole order. Purging a task keeps the keys of the changes that made or
changed it, without their answers, so a late retry is refused rather than
made again.

_As built:_ every task route that changes one is a door: create, update,
status, occurrence, checklist, delete, restore and undo all take
`Idempotency-Key` and `If-Match`. `POST /api/ops` isn't built (Stage 3), so
for now only the core's own callers and the test kit can say `seen`.

Weighing the two:

|                        | Existing endpoints only                                                      | `/api/ops` for the outbox, endpoints kept                 |
| ---------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------- |
| What the outbox stores | A method, a path and a body, per kind                                        | The request it will send, the same for every kind         |
| The answer             | Each endpoint's own; what it replaced and its sequence squeezed into headers | One envelope                                              |
| A new kind             | New routes, and the outbox taught each                                       | Nothing in the web's sync code                            |
| Agents and the CLI     | Unchanged                                                                    | Unchanged                                                 |
| Cost                   | The same headers and answer changes on some 25 routes                        | One more public endpoint to document and test             |
| Risk                   | Per-route drift, which is today's problem                                    | Two doors; but one core, and the test kit runs against it |

**Recommended: both doors, one core.** The outbox is generic only if what
it sends is.

### One way to say something changed

```
change_log
  sequence        bigserial primary key
  at              timestamptz
  kind            text
  record_id       text
  version         integer
  fields          text[]      the names of the fields changed; never values
  domain_id       uuid null   the domain it's visible in after the change
  left_domain_id  uuid null   the domain it was visible in before, if that changed
  user_id         uuid null   whose it is, or who alone can see it
  actor_user_id   uuid, actor_agent_id uuid null
  client_id       text null   the device, for the web app
  op_id           text null
```

- **`applyOp` writes it,** from the kind's scope. So do the two things that
  aren't operations: purging (`purging.ts`, the nightly clear-out
  included) and membership changes.
- **Scope changes cascade.** When a record's visibility changes, the core
  writes a row for each record whose `PARENT` it is, as their visibility
  changed though they didn't.
- **Order.** A sequence is taken at insert, not at commit, so two
  transactions can commit out of order, and a reader at N would never see
  the lower number [49][50]. With agents and people writing at once this is
  real. So the core collects rows during the transaction, and just before
  commit takes `pg_advisory_xact_lock(CHANGE_LOG)` and inserts them. The
  lock lasts until commit, so numbers are handed out and committed one
  transaction at a time [49]. Nothing takes a row lock after it. This is
  Replicache's "global version" strategy, which it puts at about 50 writes
  a second [34]: ample here. The function works on PGlite (checked against
  the repo's, Postgres 17.5).
- **Announcing.** After commit, the rows' audience (the domain's members,
  or the one person) is told on the `ChangeFeed`, with the highest
  sequence. This replaces `announceChanges` in `change-routes.ts`, which
  tells everyone sharing any domain with the caller, and only after a
  request.
- `activity.sequence` stays, ordering each record's history.

## 4. The feed

### `GET /api/changes?since=N`

```
200 { "feedId": "…", "cursor": 4812, "more": false, "records": [
  { "type": "PUT",  "kind": "TASK", "id": "…", "value": { … } },
  { "type": "GONE", "kind": "COMMENT", "id": "…" },
  { "type": "SCOPE", "domainId": "…", "member": true }
] }
```

In one snapshot, the server:

1. Reads up to 1,000 log rows after `since`, in order, where `domain_id`
   or `left_domain_id` is one of the caller's domains, or `user_id` is the
   caller.
2. Takes the distinct records and reads each as it is now, through its
   kind's visibility.
3. Answers `PUT` for those the caller can see, and `GONE` for those they
   can't: purged, or moved out of their sight.
4. Sets `cursor` to the last row read, or to the log's head if it read
   fewer than the limit.

- **Records are current.** One changed five times comes once. A page may
  hold a state newer than its cursor, and a record may come again. The
  client applies a `PUT` only if its version is at least the one it holds,
  so repeats are harmless. CouchDB and Microsoft Graph promise the same and
  ask the same of clients [47][43].
- **Deleted is not gone.** A task in the bin is a `PUT` with `deletedAt`.
  `GONE` means "drop it".
- **`GONE` may name something the client never had**, such as a task in
  another member's Inbox. It's ignored. It discloses that an id exists and
  nothing more.
- **`SCOPE … member: true`** tells the client to fetch that domain
  (`GET /api/changes/snapshot?domain=…`), as its older rows are before the
  cursor. **`member: false`** tells it to drop every record scoped to that
  domain, and their children. This is Linear's "sync group" handling [33],
  and the case Replicache warns a version feed misses [34].
- **Agents and the CLI** read the same endpoint (`taxa changes`), within
  their key's scope once scopes exist.

### The first copy, the cursor, and starting again

- **`GET /api/changes/snapshot`** returns everything the caller can see, in
  pages of 500 by kind and id. The first page carries `feedId` and
  `cursor`, the log's head as paging began. The client downloads every
  page, writes them and the cursor in one transaction, then reads the feed
  from that cursor. Anything that changed during paging comes again.
  `?kind=` fetches one kind, for a `format` change.
- **The cursor** is `meta.cursor`, written only in the transaction that
  writes the records it accounts for.
- **`410`, problem `CURSOR_TOO_OLD`**, when `since` is above the log's head
  (the database was restored from a backup: real, as the NixOS module dumps
  it before each new build), when `feedId` isn't the server's, or when
  `since` is below the log's floor. The log isn't pruned to begin with, but
  the path is built and tested now.
- The client then takes a full copy and swaps it in. **The outbox is
  untouched** and replayed on top. Graph, Google Calendar, JMAP and
  Electric all answer an unusable cursor with "start again"
  [43][44][45][54]; Figma reconnects this way too [35].

### The stream

`/api/changes/stream` stays. Its first event becomes `hello`, with the
server's build and the log's head; a `changed` event carries its sequence.
The page never reads data from it: an event, or the stream reopening, tells
the leader to pull.

On iOS, a stream open when the app was backgrounded can come back dead,
with no `error` and `readyState` still open [28]. So whenever the app
becomes visible, the leader opens a new stream and pulls.

_As built (Stage 2a):_

- **The log** is `change_log` (migration `0021`), written by
  `writeChanges` in `changes/change-log.ts`. The core collects rows in
  `OpRun.changed` and writes them in `inTransaction` before commit. Each
  server kind's `audience` says who sees a record: tasks their domain,
  narrowed to the Inbox's person; events their domain; comments their
  task's audience; day plans and sessions their person. A kind's
  `children` (a task's comments) get a row when its audience changes.
  Purging writes rows itself, with no actor. So do creating and deleting a
  domain (a `MEMBERSHIP` row per member) and `shareDomain` in tests, as no
  API shares a domain yet. `client_id` waits for the web app (2b).
- **The feed id** is `server_meta.feed_id`, made by the migration.
- **Reading** is `changes/feed.ts`, in a repeatable-read transaction, with
  each kind's reader in `changes/feed-kinds.ts`: `read` through the kind's
  own visibility, `page` for the snapshot. A day plan's id in the feed is
  its key, `userId/date`. Snapshot pages go task, event, comment, day plan,
  session; each page carries `next`, and `?domain=` leaves out day plans
  and sessions. `taxa changes [--since N]` reads the feed.
- **Not yet:** the floor (nothing is pruned, so there's no floor to check),
  and announcing from the log's rows. `announceChanges` still tells
  everyone sharing a domain with the caller after each API change, now
  with the head; the nightly clear-out still isn't announced. Both matter
  once the client pulls on `changed` (2b), and only cost extra pulls until
  then.

## 5. The client's generic core

One store service, app-wide, as design.md plans. It owns the replica, the
outbox and the loop. Pages use three things:

```ts
useList(kind, list, params) // a kind's list, as shown
useRecord(kind, id) // one record, as shown
store.change(kind, type, id, request) // makes an operation
```

It replaces `TaskChangesService`, `ChangeOrder`, `OwnChanges`' feed, the
change halves of `comments-service.ts`, `event-page-service.ts` and
`day-plan-service.ts`, `use-live-changes.ts`, and TanStack Query for every
synced kind.

_As built (Stage 2b, so far):_ `StoreService` (`packages/web/src/store/`)
holds every record in memory, by kind, in maps replaced only when a kind
changes, so `useServiceState` re-renders only what reads that kind. It
copies everything from the snapshot, then reads the feed on from its
cursor whenever `LiveChanges` hears of a change or reconnects, one pull at
a time; `410` copies everything again; `SCOPE` copies a joined domain, or
drops a left one's tasks, their comments and its events. `put` shows an
answer to a change at once, never over a newer version. Pages read it
through the hooks they already used: `useTasks`, `useTask`, `useComments`,
`useEvents` and `useEvent` now return a `Loaded` worked out from the copy,
by listing rules shared with the server (`shared/tasks/listing`,
`shared/events/event-listing.ts`). A task or event not yet in the copy is
asked of the server. Still asked of the server, and refetched on each
change: timelines, occurrences, tags and domains. Sessions come from the
copy, each item's task filled in from the copy's tasks as it's read (a
session holds its tasks as they were when it last changed); today's list
takes its order from the copy's day plan. Changes still go
straight to the API (the outbox is Stage 3); `useCreateTask` and
`useAddEvent` put their answer in the copy.

### The database

`idb` 8.0.4: a 1.5 kB promise wrapper over the real API, with typed stores
and callbacks for `upgrade`, `blocked`, `blocking` and `terminated`
[14][20]. All access goes through one interface, `ReplicaStorage`, with
`idbStorage` and `memoryStorage` behind it; the second serves tests, and
browsers where IndexedDB won't open.

One database per person, `taxa-<userId>`. `localStorage` remembers who
last used the device, to open the right one before the network answers.

| Store     | Key                    | Indexes                               | Holds                                                                                                      |
| --------- | ---------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `records` | `[kind, id]`           | `[kind, scopeId]`, `[kind, parentId]` | Every synced record: `{ kind, id, version, scopeId, parentId, value }`, with `value` as the server sent it |
| `meta`    | name                   |                                       | `clientId`, `feedId`, `cursor`, each kind's `format`, `pulledAt`                                           |
| `cache`   | `[what, id]`           |                                       | Things fetched on demand: a record's timeline                                                              |
| `outbox`  | `seq` (auto-increment) | `id` (unique), `[kind, recordId]`     | Operations waiting to send                                                                                 |
| `acks`    | `opId`                 |                                       | What each sent operation came to, kept a day, for other tabs' undo                                         |
| `parked`  | `opId`                 |                                       | Operations the server refused                                                                              |
| `notices` | `id`                   |                                       | Standing notices not yet dealt with                                                                        |
| `drafts`  | key                    |                                       | Unsaved editor text, across a reload                                                                       |

`records`, `meta.cursor` and `cache` are **the replica**: safe to delete
and fetch again. `outbox`, `parked`, `notices` and `drafts` are **the
person's**: they exist nowhere else, and nothing ever drops them.

- **A new kind needs no upgrade.** It's more rows in `records`.
- **`value` is stored as received,** not as parsed, so a newer server's
  extra fields survive until the app updates.
- **What a kind derives is derived on read.** A task's `ref` comes from its
  number and its domain's prefix, so a task with no number yet has no ref.

At start, `EAGER` kinds are read whole with `getAll` over a key range, far
faster than a cursor, in Safari most of all [13][17]. Notion found disk
slower than the network on some Android phones [36], so start-up is timed
(`sync.loaded`).

_As built (Stage 2c):_ the person's database (`taxa-<userId>`, schema 2)
gains `records` (key `[kind, id]`, each value as the server sent it) and
`meta` (`feedId`, `cursor`, and two kept answers). `idbStorage` in
`store/replica-storage.ts` writes a feed page's records and its cursor in
one transaction, and a whole new copy with `clear` in one. On start the
store shows the kept copy at once, then reads the feed on from its
cursor. Who's signed in and their domains are kept too (`keptAnswer`), used
only when the server can't be reached at all, never over an answer such as
signed out; that's what lets the app open offline. A failed request marks
the page offline (`appConnection`), which shows a notice that changes
won't save. The first copy kept asks for `navigator.storage.persist()`,
and a copy found missing after one was kept is logged (`local.cleared`).
Settings → Offline says what's kept and when it last caught up, and
fetches it all again.

**Not yet:** leadership across tabs, and `BroadcastChannel`: each tab
pulls and writes for itself, which the version rule and the cursor written
with its records make safe, at the cost of repeated requests. Controls that
change things aren't disabled offline: the notice says changes won't save,
and a change tried offline fails as it did before. No index on
`[kind, scopeId]`: the copy is read whole at start, and filtered in memory.

### Transactions

- **Never await anything but IndexedDB inside one.** It commits as soon as
  it has nothing to do, so a `fetch` in the middle ends it [14].
- **A write has happened when `tx.done` resolves,** not before: a full disk
  shows as the transaction aborting [9][14]. The UI never treats a change
  as saved earlier.
- **One transaction per batch:** a feed page and its cursor together. One
  per record is orders of magnitude slower [17], and a crash between would
  leave a cursor that lies.
- **`outbox` and `parked` writes ask for `strict` durability.** Chrome's
  default is now `relaxed`, where `complete` can fire before the data is
  on disk [18].
- **Short, and retried once.** WebKit aborts transactions in flight when it
  suspends the app (open since 2019) [16], and can lose its connection
  altogether [15]. A call failing with `AbortError`, `InvalidStateError`
  or `UnknownError` reopens the database and runs once more.
- **The connection is closed** on `freeze` and `pagehide` [22].

### Several tabs

IndexedDB transactions are atomic across tabs, so any tab writes to
`outbox` directly. What needs co-ordinating is who talks to the server.

- **One leader.** Each tab asks for the lock `taxa-sync-<userId>` and holds
  it for life [21]. The leader owns the stream, pulls and pushes.
- **A `BroadcastChannel`** carries `REPLICA_CHANGED` (with keys),
  `OUTBOX_CHANGED`, `OP_ACKED`, `SIGNED_OUT`, `UPDATE_READY`,
  `LEADER_BEAT`.
- **Missed messages.** A frozen tab is sent nothing, and nothing is queued
  for it [23]. So on becoming visible, every tab reads the cursor and the
  outbox again.
- **A leader that has stopped.** A background tab may be frozen holding the
  lock (desktop Chrome exempts lock holders from 133 [22]; phones aren't
  documented). The leader beats every 10 seconds; a visible follower
  hearing none for 30 takes the lock with `steal: true` [21].
- **Why that's safe.** Operations are idempotent by id. A record is written
  only if its version is at least the one held. The cursor is written with
  its records, and only if the copy kept is still at the feed and cursor
  the writing tab last found it at, checked in the same transaction
  (`save` and `replace` in `replica-storage.ts`). Otherwise the tab writes
  nothing, reads the copy again and goes on from there. Without that
  check, a tab whose write landed late wound the cursor back past what
  another tab had kept, and records were lost for good
  (`store/two-tabs.test.ts`). Two leaders at once waste requests and
  corrupt nothing.

On a phone there's one window, and all this reduces to "the app syncs".

### The loop

The leader runs one loop, and never pushes and pulls at once:

```mermaid
sequenceDiagram
  participant O as Outbox
  participant L as Leader tab
  participant S as Server
  participant R as Replica
  loop while the outbox has operations
    L->>O: read the first operation
    L->>S: POST /api/ops
    S-->>L: the record, sequence, what it replaced
    L->>R: one transaction: put the record, delete the op, write its ack
  end
  L->>S: GET /api/changes?since=cursor
  S-->>L: records, cursor, more
  L->>R: one transaction: apply the records, write the cursor
  Note over L: wait for a stream event, OUTBOX_CHANGED, visible, online, or a retry timer
```

- **Push first.** Unsent changes exist nowhere else, and iOS can suspend
  the app at any moment.
- **One at a time.** With no pull while a push is in flight, the feed can't
  deliver a change the client is still waiting to hear about. That removes
  the commonest flicker by construction. Linear holds each operation until
  the feed reaches the sequence its answer named [33]; here the answer's
  record enters the replica in the transaction that removes the operation,
  which is what Replicache asks for [34].
- **`navigator.onLine` isn't trusted.** It's true on a LAN with no internet
  [30], and Taxa behind Tailscale is unreachable with a good connection. A
  failed request is the evidence.

### The outbox

```ts
interface Op {
  seq: number // local order
  id: OpId // a UUIDv7
  format: number // the outbox's own layout
  kind: KindName
  type: string
  recordId: string
  needs: RecordRef[] // from the operation's declaration
  request: unknown // the operation's request body
  madeAt: Instant
  seen: Version | undefined // the record's version in the replica when made
  changes: Record<string, FieldChange> // from running `apply` here
  madeBy: string // the build that queued it
  attempts: number
}
```

- **One queue, first in, first out.** That keeps every causal order
  without working any out.
  _As built:_ the queue is shared by the device's tabs. A change is kept
  one place on from the last kept by any tab, and a tab sends one only
  while nothing kept before it, and not set aside, is still waiting; if
  something is, it reads the queue again and sends that first. An answer
  puts its record into the copy only if the copy still has it, or the
  change made it: otherwise the feed has said it's gone since.
- **`needs` is for failure.** If a create is refused for good, every later
  operation needing what it would have made is parked with it. Trello
  dropped the failed change and let the rest fail one by one: "a cascade of
  future errors" [41].
- **Otherwise a refusal parks only its own operation.** Later ones on the
  same record still go: they name their own fields. In effect this is
  Superhuman's per-thread queue [37].
- **Requests always say what they mean.** A queued create states its
  domain by id and anything the server would otherwise default, so the
  answer doesn't depend on when it arrives.
- **Not in the first cut:** merging queued operations, as Fastmail does
  [46]. Operations are also undo steps, which merging complicates.

### What's shown

```
shown(record) = apply(op_n, … apply(op_1, replica(record)))
```

for the record's queued operations, in order, by the kind's own `apply`.

- **A pull changes the replica:** the record is recomputed. That's the
  whole of rebasing. Someone's change to another field shows through; a
  change to the same field stays under the pending value that's about to
  replace it, which is Figma's rule [35].
- **An operation is acknowledged:** its answer enters the replica as it
  leaves the outbox. What's shown doesn't change.
- **An operation is refused:** it leaves the outbox, and what's shown falls
  back. No inverse is needed.
- **Its record isn't there:** it's skipped. The server will say what became
  of it.

Changes from elsewhere are still pointed out (`packages/web/src/live`):
anything new in the replica that isn't in `acks` is someone else's.

### Retries

| The answer                           | Means                                                                                      | Then                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| None, or not Taxa's JSON, or 502–504 | Unreachable                                                                                | Try again: 2 s doubling to 60 s, as `live-changes.ts` does. No limit: a week offline is normal |
| 500                                  | The server failed                                                                          | The same, five times; then park it and go on                                                   |
| 401 with Taxa's `UNAUTHENTICATED`    | Signed out                                                                                 | Stop. Keep everything. Ask to sign in                                                          |
| 426                                  | This build is too old                                                                      | Stop. Update. Keep everything                                                                  |
| 409                                  | The world moved on: a repeat already done for that date; an undo whose field changed since | Moot: drop it, and say so; park it if there's text in it (a tick's comment)                    |
| 404                                  | Deleted for good, or out of sight                                                          | Park; moot if the operation had nothing to say (a tick)                                        |
| 400, 403                             | A rule, or a bug                                                                           | Park                                                                                           |

**Parked** operations are kept whole, shown under "Couldn't be sent" with
the server's reason, and offer Try again, Copy what I wrote, Save without
the link (a create refused for a reference), and Discard. A create is never
discarded unasked. Replicache's warning applies: an operation that fails
for ever must leave the queue, or the client is "blocked forever" [34].

Parking after five 500s breaks strict order. That's accepted: the
alternative is a queue stuck behind a server bug.

### Time

The server stamps everything on arrival. For something ticked on Monday
and sent on Wednesday, that's the wrong day done, and the wrong "today"
for a repeating task's next date.

So an operation carries `madeAt`, and `OpContext` gets it wherever a time
means **when they did this**: a `SERVER` field such as `completedAt` or a
new record's `createdAt`, and "today" for date rules. The server's own
clock is used for **when this was recorded**: `updatedAt`, the logs, every
sequence. Agents' `madeAt` is ignored, as their time zone is.

It's clamped: never later than the server's now, never more than 60 days
before. The client corrects its clock by the `Date` header of the last
answer. A wrong clock can misplace a completion by hours. It can't reorder
anything.

## 6. Timelines

**P** is the phone, offline; **A** an agent; **S** the server. H-142 is at
version 7.

**Same field** (`SCALAR`).

```
P  09:12  set due = 8 Dec          queued: seen 7
A  12:04  due = 5 Dec              S: v8, fields [due]
P  17:30  online: sends it         S: v9. Log rows after 7 from other clients: v8 [due].
                                   The operation changed [due]: it replaced A's value
P         nothing pops up. H-142's timeline: "Due date set to 8 Dec, replacing
          Claude Code's 5 Dec"  [Put back]
```

**Different fields.** P sets priority, A sets due. v8 touched `[due]`, the
operation `[priority]`: no overlap, nothing said, both show.

**Deleted offline, edited by an agent.** A delete conflicts with any change
it didn't see. S deletes it, keeping A's notes: deletes are soft. Its
timeline, and its row in the bin, say that Claude Code had changed its
notes since, with Restore.

**Edited offline, deleted by an agent.** The edit applies, and the task
stays in the bin. P gets a passing notice saying so, with Restore, as the
task has just vanished from its list. Had it been deleted for good, the
edit is a 404 and is parked, with Copy what I wrote: the one case here
that interrupts.

**Two devices offline.** Both set a due date; the phone syncs first. The
laptop's change arrives later and wins, with a timeline line. The phone
sees the change tinted, as any from elsewhere.

**Text.** P rewrites the first paragraph of H-142's notes offline; A adds
a paragraph at the end with `set.notes`. The server merges the two by
block against the notes P started from: both hold, and nothing is said.
Had both rewritten the first paragraph, P's later arrival would win there,
with A's addition kept, and a timeline line offering A's paragraph back.

**An effect: a repeating task.** "Bins", every Monday, at 30 Nov.

```
P  Mon  tick                  queued: OCCURRENCE { DONE, date: 30 Nov }; shown at 7 Dec (predicted)
A  Tue  taxa task done H-9         S: records 30 Nov done, moves it to 7 Dec
P  Wed  online                S: 409, "moved on to 7 Dec"
P       moot: dropped; "Bins was already done for Mon 30 Nov"
```

Had no one else done it, the server records it as done on Monday, from
`madeAt`. The date in the request is what stops it being done twice: it
was built for this (design.md, "One operation").

**A `GROUP`: in progress.** P starts a task offline that A has since
claimed. P's arrives later and wins; the timeline says "Started by Matt,
taking over from Claude Code", with Put back. Agents send `If-Match`, so
an agent can't take a claim it hasn't seen.

**Scope: the Inbox.** Filing a task in a shared domain makes it visible to
the others: their feeds get a `PUT` for it and for its comments. Putting it
back gives them `GONE`.

**A `SERVER` field: a task's ref.**

```
P  09:12  capture "Ring the garage"   id 0193…; a pending mark where its ref goes; page /tasks/0193…
P  09:13  comment on it               queued: needs [TASK 0193…]
P  17:30  online                      S: H-161. The mark becomes H-161. The comment goes next
```

A pending task can't be typed into notes as `H-161`; offline, the editor
links to it by id, which keeps working. `Task.ref` and `Task.number` are
required in `TaskSchema` today; as shown they become optional, which
touches many components.

## 7. Concurrent changes

### The principle: don't ask

Taxa should just work. The rule, in three parts:

1. **Merge silently wherever the result is unambiguous.** Different
   fields, different tags, different checklist items, different
   paragraphs: both changes hold, and nobody is told anything.
2. **When one value replaces another, say so quietly, afterwards.** The
   record's timeline gets a line, with a way to put the old value back.
   Nothing pops up and nothing is asked.
3. **Interrupt only when something would otherwise be lost for good:**
   something the person wrote that the server won't take, and that no
   history holds.

Part 3 puts a duty on kinds. **A kind holding anything a person wrote must
keep history,** so a replaced value can always be brought back. A kind
without history may hold only what's trivial to set again (an order, a
preference).

### The approaches

| Approach                                                                    | Server rules and effects                                                                                                                                                                             | Agents on REST; Postgres as the truth                                                                                                                                    | Storage and history                                                                                                 | To build, test and debug                                                                                                                                              | New kinds                          | What people get                                                                                                           |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Later wins per field, by server arrival** (Figma [35])                    | The server runs them all; nothing changes                                                                                                                                                            | Fits exactly: it's what a `PATCH` does                                                                                                                                   | Nothing extra                                                                                                       | The easiest: rows and versions, readable in SQL                                                                                                                       | A field is a column                | Silent merges across fields. Within a field, one change vanishes: bad for text, tags and lists unless they're split up    |
| **Intent operations, replayed on the server** (Replicache, Linear [34][33]) | The operation is the rule: "mark done" runs the repeat logic, once, on the server                                                                                                                    | Fits: each operation is an API call                                                                                                                                      | The operations needn't be kept                                                                                      | Moderate: each operation must make sense on a record that has moved on                                                                                                | An operation is a function         | As good as the operations are written. What they replace is invisible unless detected                                     |
| **Operational transformation**                                              | None: it orders edits to one document                                                                                                                                                                | Needs a server in the loop and clients that speak it; agents can't                                                                                                       | An operation log per document                                                                                       | Hard: a transform for every pair of operation types, and a history of published algorithms later found wrong [55]. "Implementing OT sucks" (Gentle, of Wave) [55][56] | Each needs its own transforms      | Live co-editing of text. Nothing for structured fields that later-wins doesn't give                                       |
| **CRDTs for everything** (Automerge, Yjs, Loro [57][58])                    | The weak point. A CRDT merges whatever replicas say; it can't refuse, number tasks from one sequence, or record an occurrence exactly once. Actual found cross-field rules couldn't be enforced [38] | Poor: agents would need a CRDT client, or the server must turn REST into CRDT operations. Postgres holds opaque documents, or a second copy to query                     | Grows: deleted content and history are kept to merge against [39][58]. "Deleted for good" becomes hard              | Hard: state is binary and merged; a wrong merge has no log line. Schema change is "incredibly difficult" [38]                                                         | Good in principle: types compose   | Always converges, never asks, works with no server. But converged isn't always sensible, and nothing says what was merged |
| **A CRDT for text only** (Yjs in the editor)                                | Unaffected for everything else                                                                                                                                                                       | Notes would have two forms, the CRDT document and Markdown. Agents write Markdown, so the server must diff it in, which is a guess of the same kind as a three-way merge | A document per note, larger than its text (Yjs: about 1.6 times [56]), with deleted text kept unless collected [58] | Moderate, with a library; Tiptap has support for it. Markdown round trips and purging need care                                                                       | Any `TEXT` field, at the same cost | Character-level merging and live co-editing                                                                               |
| **Three-way merge** (diff3, as git does)                                    | Unaffected                                                                                                                                                                                           | Fits: text in, text out; the stored value stays Markdown                                                                                                                 | Nothing extra: the base is already in the activity log, and in the operation                                        | Small: a pure function. Its edge cases are known [60]                                                                                                                 | Any `TEXT` field, free             | Changes to different paragraphs both hold. Overlapping ones can't be merged, so something must give                       |
| **A hybrid: server authority, intents, and a merge rule per field**         | Unaffected                                                                                                                                                                                           | Fits                                                                                                                                                                     | Nothing extra                                                                                                       | Moderate, once, in the core                                                                                                                                           | Declare each field's rule          | The best of each, per field                                                                                               |

Where each is right:

- **CRDTs** earn their cost when there's no server to decide, or when many
  people type in one document at once. Notion moved its offline pages to a
  CRDT for that reason [36]. Taxa has a server, needs it for its rules, and
  its records are mostly small fields.
- **OT** is a way to build live text editing with a central server. It
  solves nothing else here.
- **Later-wins and intents** are how Figma and Linear, both
  server-authoritative, handle structured data [35][33]. Figma says of
  itself that it "isn't using true CRDTs", because the server is the
  authority.
- **Three-way merge** covers text, the one place later-wins loses real
  work.

The essay that named local-first software lists what a server-first design
gives up: the data's long life without the server, privacy from it, and
ownership [39]. Those are real, and not what Taxa is for.

### The pattern

**The hybrid.** The server applies operations in the order it receives
them. Each operation is an intent, and each field merges by its declared
rule. "Later" always means later to arrive, never later by a device's
clock: Kleppmann's notes on ordering by timestamp say plainly "data
loss!" [40], and Actual, which does it, rejects any client more than a
minute out [38].

| Field rule            | Merging                                                                                 | Silent when                                                       | A value is replaced when                     |
| --------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------- |
| `SCALAR`, `REFERENCE` | Later arrival wins                                                                      | The two changes are to different fields, or set the same value    | Both changed this field                      |
| `GROUP`               | As one scalar                                                                           |                                                                   | Both changed any member                      |
| `SET`                 | Add and remove are separate intents, per element                                        | Always, bar one case                                              | One added what the other removed: later wins |
| `LIST`                | Each item has an id and a position; an item's text, tick and position are each a scalar | The two changes are to different items, or different parts of one | Both moved, or both reworded, the same item  |
| `TEXT`                | Append merges. Set is a three-way merge against the text the writer started from        | The changes don't overlap                                         | They overlap: later wins for the overlap     |
| Delete                | Soft; conflicts with any change it didn't see                                           | Never loses anything                                              | It deleted something changed since           |

What this changes in today's API:

- **Sets.** Tags are already changed by `addTags` and `removeTags`, in the
  web app (`TagsProperty.tsx`, `TaskRowMenu.tsx`) and the CLI (`--tag`,
  `--untag`). Only a create sends a whole list, which is right. Nothing
  changes.
- **Lists.** Checklist items have ids; day-plan entries are task ids. What
  both lack is a position of their own: order is the array's. Each item
  gains a fractional position, so moving one item changes one value, and
  two moves of different items both hold. A request may still say "after
  that item": `apply` turns it into a position against the list as it
  finds it, and a neighbour that has gone means "at the end". Two inserts
  at one place get the same key, so ties break by id, and keys grow with
  repeated inserts, so the server may respace them [35]. Manual order of
  tasks, when it comes, is the same rule.
- **Text.** New: see below.

### Text

Notes are Markdown, stored as text, written by people in the editor and by
agents through `set.notes` and `appendNotes`. The web app saves them whole,
on leaving them (`notes-draft-service.ts`). Comments are the same, with one
author.

**Three-way merge.** The web app sends, with each queued operation, the
text its writer started from (`base`, from `changes.<field>.from`). The
server merges: base, what's there now, and what's arriving. Since the base
is the writer's own, changes since by anyone are kept, the writer's other
devices included, and a second edit queued on a first merges from the
first. A client that sends no base has it read from the first change by
someone else since the version it saw, and only text set whole is merged.

- By block, split at each blank line (paragraphs, list items set apart,
  headings), not by character; blocks neither side changed are left
  exactly as they were. Merging inside Markdown's markers breaks
  formatting [59].
- No overlap: both sets of changes are saved. Silent. Both adding at the
  same place counts as no overlap: both are kept, theirs first.
- Overlap: the later arrival's version of those blocks is kept, the rest
  merged. The earlier text is in the activity log, and the timeline line
  offers it back. Conflict markers are never written into notes.
- `appendNotes` needs no merge. Agents are told to use it or to comment,
  so most concurrent writing never reaches this.

**Yjs, or another text CRDT.** It would merge at the character, never fail,
and allow two people typing at once.

|                                | Three-way merge                     | Yjs                                                                              |
| ------------------------------ | ----------------------------------- | -------------------------------------------------------------------------------- |
| The stored truth               | Markdown, as now                    | A Yjs document, with Markdown derived from it, or both kept in step              |
| Agents writing notes           | Unchanged                           | Their Markdown must be diffed into the document                                  |
| Offline edits by two people    | Merged by block; overlaps fall back | Merged by character; never falls back, though the result can read oddly          |
| Typing at the same time        | No                                  | Yes                                                                              |
| History and "deleted for good" | The activity log, wiped on purge    | Deleted text lives in the document unless collected [58]                         |
| Cost                           | A pure function and its tests       | A document per note, a sync channel, the editor's binding, a Markdown round trip |
| Applies to                     | Every `TEXT` field of every kind    | Each field that's wired up                                                       |

**Pick the three-way merge now.** It keeps Markdown as the one truth,
which agents and the CLI depend on, and it costs little.

**Switch a field to Yjs when** two people want to type in the same notes at
the same time, which only a CRDT or OT can do; or when the count of failed
merges (`merge.textFailed`) shows people losing overlapping work often.
The contract allows it: `TEXT` would gain a second way to merge, per
field, and nothing else moves. Design.md already keeps Yjs for this.

### How it's detected and recorded

Generically, in `applyOp`. The operation says which version its device last
saw (`seen`). The core reads the change log's rows for the record after
that version, leaves out those from the same `client_id`, and compares
their `fields` with the fields this operation changed, by each field's
rule.

Each field where a value was replaced is recorded on the operation's
activity entry (`replaced`: the field, and whose change it was), beside the
`from` that's already there. That's all the timeline needs. The answer
carries the same, for the device that sent it.

_As built (slice 1):_ until the change log exists, later changes are read
from the record's activity, and "someone else" is another person or another
agent, as there are no client ids. So only kinds with history record what
they replaced, and one person's two devices aren't told apart yet. An entry's
`replaced` holds the field (or the name of the group it changes with) and
the version of the change replaced; the API adds who made that one. Until
the three-way merge, setting a `TEXT` field whole counts as replacing;
adding to its end never does.

`If-Match` stays for the CLI and agents, which read, think and write, and
should be refused if the record moved. **The web app stops sending it,
online too:** one rule everywhere, and today's "your change wasn't saved …
make your change again" (`CONFLICT_NOTICE` in `task-changes-service.ts`)
goes.

### What people still see

An earlier draft of this design raised a panel, "Changed while you were
offline", with Keep mine and Use theirs on each entry. That asks a
question about something already settled, so it's gone. What's left:

**Nothing**, for every silent merge in the table above.

**A line in the timeline, with Put back.** No pop-up; it's there when the
record is next looked at.

| Case                                           | The line                                                                                          | Why anything                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| A scalar or reference replaced                 | "Due date set to 8 Dec, replacing Claude Code's 5 Dec"                                            | A value someone chose is no longer in effect |
| Status replaced, a claim included              | "Started by Matt, taking over from Claude Code"                                                   | The same; and an agent may still be working  |
| Text that overlapped                           | "Notes changed, replacing part of Claude Code's change"                                           | Words were replaced; Put back shows both     |
| A tag added by one and removed by the other    | "Tag errand removed, after Claude Code added it"                                                  | As a scalar                                  |
| The same checklist item reworded twice         | "Item reworded, replacing Claude Code's wording"                                                  | As a scalar                                  |
| Deleted, with a change the deleter hadn't seen | "Deleted. Claude Code had changed the notes since Matt last saw it." With Restore, in the bin too | Something was deleted unseen                 |

Put back queues an ordinary operation setting that one field to the value
replaced. The same item moved twice writes no line: an order isn't worth
one.

**A passing notice**, like the undo notice: it goes by itself, and asks
nothing. For things that would otherwise puzzle.

| Case                                               | Says                                                                                | Why                           |
| -------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------- |
| A repeat ticked offline that someone else had done | "Bins was already done for Mon 30 Nov"                                              | The tick seemed to do nothing |
| A change made offline to something since deleted   | "H-142 was deleted by Claude Code. Your change is with it in the bin." With Restore | It vanished from the list     |
| A queued undo the server refused                   | The server's "Can't undo that: … changed … since", as today                         | ⌘Z seemed to do nothing       |
| Offline changes sent                               | "3 changes sent"                                                                    | Reassurance, once             |

**A standing notice, until dealt with.** These are the interruptions, and
each is here because something exists nowhere else.

| Case                                                                                                          | Says                                                                    | What would be lost                             |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------- |
| The server refused an operation: its record was deleted for good, or left the person's sight, or broke a rule | "Couldn't be sent", with what was written, and Try again, Copy, Discard | What they wrote is only in the outbox          |
| Signed out with changes unsent                                                                                | "Sign in to send 3 changes"                                             | The same                                       |
| Signing out with changes unsent                                                                               | "3 changes haven't been sent. Sign out and lose them?"                  | The same. The one true question                |
| Changes unsent for three days                                                                                 | "3 changes have been waiting since Monday"                              | The same, at risk from eviction                |
| The device is full                                                                                            | "Couldn't save that: this device is out of space"                       | The change itself                              |
| The browser cleared the copy                                                                                  | "This browser cleared Taxa's offline copy…" (section 9)                 | Already lost; they should know                 |
| The build is too old to sync                                                                                  | "Update needed"                                                         | Nothing, but nothing will send until it's done |

That's the whole list. If a new kind seems to need a question, either its
field rules are wrong or it should keep history.

## 8. Undo and redo

Today each change made in a tab is a step holding an id and the version it
made. ⌘Z asks the server to undo that version (`undo-service.ts`), and an
undo is a change, so undoing it redoes. That model stays: the server alone
decides what an undo does and refuses.

What changes: a step is `{ kind, recordId }` plus either an operation's id
or, once acknowledged, its version. So every kind with history is in the
tab's ⌘Z, by one code path.

| The step's operation is…                         | Undo                                                  | Redo                                                             |
| ------------------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------- |
| Queued, never tried, and the last for its record | **Cancel:** remove it. The server never hears         | Queue the same request again                                     |
| Queued otherwise                                 | Queue `UNDO` naming the operation; it's sent after it | Cancel that `UNDO` if it's still last; otherwise `UNDO` the undo |
| Acknowledged, online                             | As today: the server's undo, awaited                  | As today                                                         |
| Acknowledged, offline                            | Queue `UNDO` naming the version                       | The same again                                                   |

- **Tried once, it may have been sent.** An operation is marked as being
  sent, in its own transaction, before it's posted, and the mark stays
  even if the network fails: the server may have kept it and the answer
  been lost. It's posted again under the same id, so the server does it
  at most once, and undoing it queues an `UNDO` after it. If the mark
  can't be written, nothing is posted.
- **`UNDO` is an operation every kind with history gets,** generically.
  Shown locally, it puts each field in the step's `changes` back to `from`
  if it still holds `to`: the server's own test.
- **Refused** (someone changed the field since): moot. The screen falls
  back, with the server's own "Can't undo that: … changed … since".
- **Undoing a change that replaced someone's.** The server undoes to what was
  really there, which is their value. The answer carries it, so
  the step's `from` is corrected and the preview agrees.
- **Kinds without history** queue the inverse operation, where they have
  one.
- **Redo** follows Figma's principle that undo then redo changes nothing
  [35].
- **History stays in memory, per tab**, as now.
- **Timelines** (a task's, an event's) need the activity log, cached when
  the page opens. Offline they show the cache and the pending operations,
  each cancellable.

## 9. Storage: quota, eviction, private windows

**Quota.** Taxa's data is megabytes; quotas are gigabytes: up to 60% of
the disk per origin in Chrome and in Safari 17 on (a Home Screen app gets
what a tab gets), 10% or 10 GiB in Firefox [1][4][9]. A quota error means
the device is full. A replica write that fails leaves the cursor where it
was, and the app says its copy is out of date. An outbox write that fails
means the change isn't accepted: sent directly if online, refused visibly
if not. A change is never held only in memory while the screen says it's
safe.

**Eviction** is always the whole origin at once: IndexedDB, the service
worker and its cache together [4][5]. So there are no holes to check for.

| Where               | Storage pressure                                                       | The seven-day rule                                                                                    |
| ------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| iOS Home Screen app | Possible; least recently used first [1]                                | **Exempt** [3]                                                                                        |
| Safari tab          | The same                                                               | **Applies:** seven days of Safari use without visiting, and script-writable storage is deleted [2][4] |
| macOS Dock app      | The same                                                               | Not verified                                                                                          |
| Chrome, Firefox     | When the disk runs low; never an origin with persistent storage [4][9] | None                                                                                                  |

The cookie survives in each case: it's `HttpOnly` and set by the server
[4][10]. MDN adds that browsers rarely evict in practice [4].

So, in a Safari tab that isn't installed, the offline settings say "Safari
clears this copy after a week without opening Taxa. Add Taxa to the Home
Screen to keep it." And anywhere, changes unsent for three days raise a
standing notice.

**Asking to keep it.** `navigator.storage.persist()` [5][7]. Chrome
decides silently, from engagement and being installed [6]. Safari decides
by heuristics, being a Home Screen app among them [1]; a bug has it always
false on macOS [8]. Firefox asks the person [6]. Call it after the first
copy is stored, on install, and at each launch while refused; in Firefox
only from a settings toggle. Refused is normal: carry on, and say so in
settings.

**Noticing eviction.** Afterwards the app loads from the network, is
still signed in, and finds no database: exactly a new device. Nothing local
survives to say otherwise, so the server remembers.

- `sign_ins` gains `client_id` and `last_pulled_at`. A sign-in is one
  browser already.
- At start, the app posts `POST /api/changes/hello` with its `clientId`,
  or none.
- A sign-in that has one, greeted by an app with none, has lost its
  storage. The server says so, logs `sync.replicaLost`, and issues a new
  id.
- The app says, once: "This browser cleared Taxa's offline copy. It was
  last in step on Tuesday at 14:02. Anything changed offline after that
  and not sent has been lost." Then it takes a full copy.

It can't know whether anything was lost, only that it could have been.

**Private windows.** IndexedDB works but lasts only for the session
[13][31]; service workers reached Firefox's private windows in version 139
[31]. Nothing special is done. Where IndexedDB won't open, `memoryStorage`
takes over and the app says there's no offline copy in this window.

## 10. Migrations

| Number                                | Raised when                                                                        | Then                        |
| ------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------- |
| The build                             | Every release                                                                      | The server may answer 426   |
| `LOCAL_SCHEMA`, the IndexedDB version | A store or index changes, or the layout of `outbox`, `parked`, `notices`, `drafts` | `upgrade` runs              |
| A kind's `format`                     | Stored records of that kind would be misread                                       | That kind is fetched afresh |

Because `records` is generic, `LOCAL_SCHEMA` should almost never change.

- **`upgrade`** runs each step in the one upgrade transaction. The person's
  stores are never dropped; a step that changes their layout rewrites each
  row through a pure function with a fixture for every layout ever
  shipped.
- **`blocking`** (another tab wants to upgrade): write any draft, close,
  reload. Otherwise its upgrade waits until this tab is shut [13][19].
- **`blocked`:** after five seconds, "Close Taxa's other tabs to finish
  updating".
- **`VersionError`** (this tab's code is older than the database): reload.
- **Replacing a kind's records deletes nothing first.** An update can first
  run offline, as the worker serves the new app with no network. The new
  code reads the old records until it can fetch new ones, and swaps them in
  one transaction.
- **Queued operations from an older build.** Each kind may declare
  `migrateOp(type, request, fromBuild)`. Most never need to: request shapes
  only gain optional fields. An operation that can't be migrated is parked,
  not dropped. Replicache doesn't carry unsent mutations across versions
  [34]; Taxa's are plain requests, not calls into code that has changed,
  which is what makes it practical.
- A release that raises `LOCAL_SCHEMA` or a `format` can't be rolled back
  to an older web build. `docs/releasing.md` gets a line.

## 11. Version skew

The web app and server ship together; phones update when they next check.

1. **Clients say what they are:** `X-Taxa-Client: web/0.17.0+abc1234`,
   from a build id the web app doesn't have today.
2. **The server has a minimum.** Older clients get `426`, problem
   `CLIENT_TOO_OLD`. The web app updates itself; the CLI says to upgrade.
3. **Between raising it, changes are additive.** `z.object` drops keys it
   doesn't know.
4. **A new enum value is a breaking change** for strict parsers. The CLI
   is one, so it raises the minimum.
5. No `/v1`: with one deployment, the minimum does the job.

**The enum trap.** `TaskSchema` uses `z.enum(TaskStatus)` and others,
`ActivitySchema` uses `z.enum(ActivityType)`, and `TaxaClient` parses every
answer, so one unknown value fails a whole list. With a replica, one
unreadable record in a feed page would stop the cursor for good. So,
generically:

- The feed's envelope (`type`, `kind`, `id`) is checked strictly; `value`
  is stored as it came.
- A record that won't parse on the way into memory is left out, counted
  and logged (`sync.unreadable`), and the app checks for an update. After
  updating, the record is already there.
- A kind the app doesn't know is stored and ignored.
- The outbox goes by status code, so a problem type it doesn't know is
  still handled.

**The service worker**, as the research report recommends:
`vite-plugin-pwa` 2 with `generateSW` in `prompt` mode, navigation falling
back to `index.html`, `/api/` and `/auth/` never touched, no API responses
cached. Added here:

- **Checking:** `registration.update()` on becoming visible, when the
  stream reopens, and hourly; at once if the stream's `hello` names a
  different build.
- **Applying:** a waiting worker takes over when no tab is mid-edit, or at
  once on a 426. A tab with an unsaved editor shows "A new version is
  ready" and writes its draft before reloading. Every tab reloads when its
  controller changes, so old code never runs against a new database, and
  never asks for a precached file the new worker has removed [25].
- **Recalling a bad worker:** deploy one with no `fetch` handler that calls
  `skipWaiting()` [25]. Never send `Clear-Site-Data: "storage"`: it deletes
  IndexedDB, and the outbox with it [26].

## 12. Signing in, offline

The session is an `HttpOnly` cookie, lapsing after 30 days unused
(`auth/sign-in-store.ts`). The page can't see it. Signing in is a full-page
trip to the provider and back.

- **Unreachable is not signed out.** Signed out is only a 401 whose body is
  Taxa's own `UNAUTHENTICATED`. Anything else that isn't Taxa answering,
  a proxy's 401 included, is unreachable, and the app opens the last
  person's database and carries on. (`isSignedOut` in
  `packages/web/src/sign-in/sign-in.ts` tests the status alone.)
- **The session lapsed while offline.** The first request back answers 401. The loop stops; the replica stays on screen, marked "Signed out:
  your changes are kept, and will be sent when you sign in". New changes
  still queue.
- **Signing in again.** Drafts are written before the page unloads; the
  outbox is in IndexedDB already. On return `/api/me` names the person:
  the same, and the outbox goes.
- **Signing out, online:** send what's unsent first. If something can't
  go, ask: "3 changes haven't been sent. Sign out and lose them?" Then end
  the session, delete the person's database, and tell the other tabs.
- **Signing out, offline,** can't end the session: the page can't clear an
  `HttpOnly` cookie. The control says so, and offers "Remove the offline
  copy from this device".
- **A different person.** Signing out wipes, so this arises only when A's
  session lapsed and B signs in. B gets B's database. A's replica is
  cleared at once; A's `outbox` and `parked` are kept, unseen, for A's
  next sign-in here, and deleted after 30 days.

On iOS the installed app has its own cookies, so its own sign-in [3][11].
The trip to Google leaves the app's scope; by a 2019 account that current
tables still agree with, iOS shows it in an in-app browser and returns to
the app [29]. The flow's state is in a cookie, as that account says it must
be. Not tested.

_As built (slice 4):_

- **The header** is `X-Taxa-Client: web/0.16.0` or `cli/0.16.0`, from
  `packages/shared/src/api/client-version.ts`; `TaxaClient` sends it when
  given a `client`. The web app sends its `package.json` version, plus
  `+build` if `VITE_TAXA_BUILD` is set when it's built (the Nix build
  doesn't set it yet, so the build id is empty for now). The server compares
  major, minor and patch only.
- **The minimum** is `TAXA_MIN_CLIENT=web/0.17.0, cli/0.16.0` (per kind;
  unset means none; a malformed value stops the server starting). It's an
  environment variable, not derived from the server's own build, so a deploy
  never turns tabs away unasked: raise it in a release that needs to
  (`docs/releasing.md`). Middleware in `http/client-minimum.ts` runs before
  authentication, so a too-old client gets `426` whether signed in or not.
  A missing, malformed or unknown-kind header is let through, as are
  `/auth/*` and the web app's files.
- **426** is problem `CLIENT_TOO_OLD`, its message saying the version needed
  and what to do ("Reload the page…", "Upgrade taxa."). The CLI prints it
  with the hint "Upgrade taxa, then run the command again." and exits 1. The
  web app (`packages/web/src/update/`) shows "A new version of Taxa is
  ready" with an Update button that reloads; there's no service worker yet,
  so a reload is the update, and the prompt rather than an automatic reload
  is because an unsaved editor can't be saved before then. Stage 1's worker
  takes over the applying.
- **Unreachable and signed out:** `isSignedOut` now needs Taxa's own
  `UNAUTHENTICATED` as well as the 401, so a proxy's 401 is an error
  message ("Can't reach the server"), not the sign-in page. A network
  failure never was a 401. Keeping the last person's data on screen while
  unreachable is the replica's job (Stage 2).

## 13. Gaps between kinds

What today's code does differently per kind, and what bringing it into
line means. All of it is Stage 0.

| Today                                                                                                                         | Where                                                                     | Into line                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Four copies of "lock, check the version, save, log"                                                                           | `changeTask`, `changeComment`, `changeEvent`, the session's update        | `applyOp`                                                                                                |
| Three copies of undo, each with its own "changed since"                                                                       | `task-undo.ts`, `comment-service.ts`, `event-undo.ts`                     | One generic revert                                                                                       |
| Editing something deleted: a task accepts it; an event and a comment refuse ("restore it first")                              | `updateEvent`, `editComment`, `changeTask`                                | One rule. _Recommend accepting:_ an offline edit to something deleted meanwhile is then kept, not parked |
| Undoing a create: a task is "uncreated", out of the bin; an event or comment is just deleted                                  | `uncreation` in `task-service.ts`                                         | A kind with a bin uncreates; others delete. Declared, not coded                                          |
| `If-Match` on some operations and not others: on a task's update, status and delete; not its restore, checklist or occurrence | `task-routes.ts`                                                          | Accepted on every operation, by the core                                                                 |
| `Idempotency-Key` on creates only                                                                                             | `onceFor`                                                                 | Every operation, by the core                                                                             |
| A timeline route for tasks and events; none for comments                                                                      | `task-routes.ts`, `event-routes.ts`                                       | One generic route for any kind with history                                                              |
| Events aren't in the tab's ⌘Z: the event page undoes from its timeline, by itself                                             | `event-page-service.ts`; `undo-service.ts` knows tasks and comments       | One history for every kind                                                                               |
| Three change services in the web app, each handling 409 its own way                                                           | `task-changes-service.ts`, `comments-service.ts`, `event-page-service.ts` | `store.change`                                                                                           |
| A day plan has no version, no id, and is replaced whole, so of two devices reordering, one loses everything                   | `day-plan-service.ts`, `PUT /api/day-plans/{date}`                        | A version, and a `MOVE` operation on a `LIST`; `PUT` kept for the CLI                                    |
| A session's effects on tasks run after its transaction, one request each                                                      | `moveTasks` in `session-service.ts`                                       | Effects inside the transaction, as nested operations                                                     |
| Renaming a tag is one request and many separate transactions                                                                  | `tags/tag-service.ts`                                                     | One transaction of nested operations. Still needs a connection                                           |
| A checklist `ADD` makes its items' ids on the server                                                                          | `checklist-changes.ts`                                                    | Client-made ids, as every `LIST` item                                                                    |
| A missing checklist anchor is a 404                                                                                           | `itemIn`                                                                  | "At the end"                                                                                             |
| List order is the array's, so a move rewrites the list                                                                        | Checklists; day plans                                                     | A fractional position per item                                                                           |
| Tags: already `addTags` and `removeTags` everywhere; a whole list only on create                                              | `UpdateTaskRequestSchema`                                                 | Nothing to do                                                                                            |
| Notes are replaced whole                                                                                                      | `set.notes`                                                               | The three-way merge, in the `TEXT` rule                                                                  |
| Nothing records that a change replaced someone's                                                                              | `ActivitySchema`                                                          | An optional `replaced` on the entry: additive                                                            |
| Deleted comments are left out of every answer; deleted tasks and events carry `deletedAt`                                     | `CommentSchema`                                                           | Comments carry `deletedAt` too                                                                           |
| Purging and the nightly clear-out announce nothing                                                                            | `purging.ts`, `task-purge.ts`                                             | A change-log row each                                                                                    |
| Preferences are per device                                                                                                    | Four `localStorage` modules                                               | Stay, unless wanted across devices; then the settings kind                                               |

_Closed in slice 3:_ day plans are a kind, with a version and a `MOVE`;
a session's effects on its tasks are nested operations in its transaction,
and the session's update is on `applyOp`; renaming a tag is one
transaction of nested operations; a checklist `ADD` takes the items' ids;
a missing anchor means "at the end"; and checklist items and a day plan's
tasks each have a fractional position. Still open: stopping a deleted task
in its session is still a direct write in the task's transaction
(`deleted-tasks.ts`), not a nested operation; and the web app still
replaces a day's order whole (`PUT`), until it changes through
`store.change` (Stage 4).

_Closed for events and comments in slice 2:_ both are on `applyOp`
(`changeEvent`, `event-undo.ts`, `changeComment` and the comment undo are
gone); editing something deleted is accepted for every kind, tasks, events
and comments, and it stays deleted; `If-Match` and `Idempotency-Key` are
taken on every event and comment operation; a comment carries `deletedAt`
(lists still leave deleted ones out); and there's one timeline route. Still
open: events in the tab's ⌘Z (the web app's, Stage 4).

_Closed for tasks in slice 1:_ `changeTask` and `task-undo.ts` are gone
into `applyOp` and the generic revert; `If-Match` and `Idempotency-Key` are
taken on every task operation; `replaced` is on the activity entry. Still
open for tasks: item ids made by the client, a missing anchor, positions,
the notes merge, and renaming a tag in one transaction.

## 14. Testing

### Testing kinds

The core is shared, so it's tested once, thoroughly; each kind is tested
only for what's its own. Running the same core specs again for every kind
would test the same code over and over, with a server and a database for
each, and catch nothing more.

| Layer                 | Level | Checks                                                                                                                                                                                                                                             |
| --------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The core              | IWBT  | Once, against tasks: idempotency (twice, twice at once, an id reused, a refused operation retried); `If-Match`; replaced values; undo and redo, and their refusal; scope. An ordinary change, a delete, and a change with effects on other records |
| Each kind's rules     | Unit  | Its operations' `apply`, its fields' merge rules, undo of its changes (`reverted`), with no server or database                                                                                                                                     |
| Each kind's wiring    | IWBT  | A few specs through its doors: make, change, undo, and someone who can't see it                                                                                                                                                                    |
| Sync, when it's built | IWBT  | The feed, merging and parking, again once against one kind, with each field rule (`VALUE`, `SET`, `LIST`, `TEXT`) tried where a kind has it                                                                                                        |

_As built:_ `describeKind(serverKind, fixtures)` in
`packages/server/src/test-support/kind-kit/` runs the core's specs, from
`iwbt/core.iwbt.ts`, against tasks. A kind's own unit tests sit beside it
(`task-state.test.ts`, `event-kind.test.ts`, `comment-kind.test.ts`), and
its wiring is in `iwbt/*-doors.iwbt.ts`. Slices 1 and 2 first ran the core's
specs for every kind and every operation: about 150 specs, each with its
own server and database, which was more than CI's runners could hold.

### The rest

- **Unit:** the retry table; `idbStorage` against an in-memory IndexedDB
  (upgrades from each old layout, `blocking`, the retry on abort, a quota
  abort); leadership with fake locks and channels.
- **IWBT:** the feed's paging and its three `410` cases;
  `madeAt` and its clamps; a 401 mid-queue; a different person; both doors
  giving the same result. Each timeline in section 6.
- **One e2e spec on real Postgres** for the commit-order lock, which PGlite
  can't show with one connection.
- **IWFT**, with three additions to the fixture: a Playwright project
  against the built app, served same-origin by the in-process server
  (`webRoot`), as service workers need a build and Playwright drives them
  in Chromium only [32]; a second tab in one context; and
  `taxa.unreachable()`, which stops the server's listener, the truer
  offline for an app behind Tailscale. Specs: open with no server; add a
  task offline and see its ref arrive; the timelines that have something to
  see; two tabs, closing the leader; a new build during an edit; a
  database from an older layout with unsent changes; eviction (storage
  cleared, cookies kept); a 401 with unsent changes.
- **By hand, on an iPhone,** before each of Stages 1 to 3 ships, installed
  to the Home Screen: opens in flight mode after a restart; picks up a new
  build on launch and on resume; signs in and returns to the app; keeps
  its data a week unopened; sends what was captured in flight mode, also
  after being swiped away; still follows changes after ten minutes in the
  background; what `persist()` answers.

## 15. Observability

The web app logs to the console, which on a phone no one sees. So the
hello (at start, then at most hourly) carries the measures below and the
server logs them as one line, `sync.clientReported`. Settings → Offline
shows the same, with the outbox and parked operations.

| Measure                                                             | Log codes                                                                                | Why                                                 |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Sync lag: the log's head minus the cursor; time since the last pull | In the report                                                                            | Is this device behind?                              |
| Outbox depth and oldest age; parked count                           | In the report; `outbox.queued`, `outbox.sent`, `outbox.parked`, `outbox.moot`            | The data at risk                                    |
| Merging, by kind and field                                          | `merge.replaced`, `merge.textMerged`, `merge.textFailed` (server); `merge.putBack` (web) | Is the pattern working? Is it time for a text CRDT? |
| Eviction                                                            | `sync.replicaLost` (server), `storage.evicted` (web)                                     | Did it happen?                                      |
| Persistent storage; usage and quota                                 | `storage.persist`                                                                        | Is the copy protected?                              |
| Start-up and first copy                                             | `sync.loaded`, `sync.seeded`, with counts by kind and `ms`                               | Is the phone slow?                                  |
| Starting again, with the reason                                     | `sync.resynced`                                                                          | Restores, format changes                            |
| Storage failures                                                    | `storage.failed`, `storage.reopened`, `storage.upgraded`, `storage.blocked`              | The WebKit bugs; migrations                         |
| Leadership                                                          | `sync.leaderChanged`, with whether by steal                                              | Frozen leaders                                      |
| Updates and skew                                                    | `sw.updateFound`, `sw.applied`, `sw.tooOld`, `sync.unreadable`                           | The enum trap, caught                               |

Server: `applyOp` logs each change once, with kind, operation type and
field names, replacing the per-kind lines. As elsewhere, identifiers and
small facts, never what anyone wrote. Reads log nothing.

What people see: nothing when in step; "Offline: as of 14:02"; "Sending
3"; "3 waiting to send"; "2 couldn't be sent"; "Signed out"; "Update
needed".

## Lessons from others

| Lesson                                                    | From                                                                            | Taxa                                                                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Keep confirmed state and pending changes apart            | Superhuman [37], Fastmail [46], Linear [33], Replicache [34]                    | Follows                                                                                                          |
| Order by server arrival, not client clocks                | Figma [35], Linear [33], Fastmail [46], Weidner [52], Actual's drift guard [38] | Follows. Client time says when something was done, never what order                                              |
| Field-level last-writer-wins suffices for structured data | Figma [35], Actual [38], Trello [41]                                            | Follows, as declared field rules                                                                                 |
| One mechanism for every model, declared                   | Linear's models and sync groups [33]; Replicache's named mutators [34]          | Follows: the contract                                                                                            |
| Client-made ids avoid a class of bugs                     | Trello's "two ID problem" [41], Todoist's `temp_id_mapping` [42]                | Follows. Refs are the one server-assigned thing, confined to display                                             |
| A live channel carries a hint                             | Replicache's poke [34]                                                          | Follows                                                                                                          |
| An acknowledgement and its effect appear together         | Replicache [34], Linear [33]                                                    | Follows, by never pulling during a push                                                                          |
| A poison operation must leave the queue                   | Replicache [34], Trello [41]                                                    | Follows: parked, with what needed it                                                                             |
| Some persisted operations aren't safe to resend           | Linear [33]                                                                     | Follows by making all of them so                                                                                 |
| A feed's numbers must match commit order                  | Postgres list [49], Sequin [50]                                                 | Follows: the advisory lock                                                                                       |
| Plan for a cursor that can't be served                    | Graph, Google Calendar, JMAP, Electric [43][44][45][54]                         | Follows: `410`, built before it's needed                                                                         |
| Losing access must reach the client                       | Replicache [34], Linear [33], Graph's `@removed` [43]                           | Follows: `left_domain_id`, `GONE`, `SCOPE`                                                                       |
| One tab owns the connection                               | Notion [36], Fastmail [46], Superhuman [37]                                     | Follows, with Web Locks, not their SharedWorker                                                                  |
| Schema changes are the hard part                          | Actual [38], Linear's schema hash [33]                                          | Follows Linear: the replica is disposable; only the outbox migrates                                              |
| Reimplementing the server on the client costs a year      | Trello: "a simulacrum of the Trello server" [41]                                | Departs: `apply` is one function both run, and the server's answer wins                                          |
| Undo your own changes, as new operations                  | Linear [33], Liveblocks [53], Figma [35]                                        | Departs in mechanism: the server's undo by version                                                               |
| A bad connection is harder than none                      | Superhuman [37]                                                                 | Partly: timeouts and safe retries, nothing special for slow links                                                |
| The seven ideals of local-first                           | Ink & Switch [39]                                                               | Meets the first four. Gives up the rest: a change that hasn't reached the server "didn't happen" for anyone else |

## Stages

Each ships alone. S is days, M a week or two, L several weeks.

### Stage 0: the generic core on the server (L; little to see)

- The contract in `shared`. `apply` for tasks, from
  `packages/server/src/tasks/task-state.ts` and `checklist-changes.ts`,
  which are pure already; list functions, with `listTasks` using them.
- `applyOp`, with atomic idempotency, generic undo, and the existing
  endpoints as doors. One kind at a time: tasks, then comments, events,
  day plans. Each is a refactor the existing IWBT specs guard.
- The gaps in section 13.
- The core's specs, run once; and each kind's own unit tests as it moves.
- `X-Taxa-Client`, the web build's id, the minimum and 426. Unreachable
  told from signed out.

In slices: **1 (built)** the contract, `applyOp`, tasks on it, and the
kit; **2 (built)** comments and events; **3 (built)** day plans, checklists
(ids, anchors, positions) and sessions; **4 (built)** version handling
(`X-Taxa-Client`, 426). Stage 0 is complete.

**Unlocks:** everything after. At once: safe retries for agents and the
CLI on every call, and kinds that behave alike.

### Stage 1: the shell (S)

The service worker, update checks and notice, `drafts`. The iPhone
checklist for the first time.

**Unlocks:** the app opens with no network, and updates reach phones
predictably.

_As built:_

- **The worker:** `vite-plugin-pwa` 2, `generateSW`, `registerType:
  "prompt"`, registered by `src/update/service-worker.ts` in built apps
  only. It precaches the build's files (about 1.5 MB, 19 files), falls back
  to `index.html` for navigation, and leaves `/api` and `/auth` to the
  network. `public/manifest.webmanifest` stays the manifest.
- **Checking:** `registration.update()` on becoming visible and hourly. The
  stream's `hello` doesn't exist yet, so "a different build" isn't a check
  yet; it comes with the feed.
- **Applying:** `UpdateService` (`src/update/update-service.ts`). A waiting
  worker, or a 426, updates at once if nothing on the page is being
  written, or when the page goes out of sight; otherwise the notice shows
  and waits. Drafts are written before it reloads. A second automatic
  update within a minute shows the notice instead, so a server that keeps
  refusing can't loop the page. Another tab taking the new worker reloads
  this one (`controllerchange`). Whether anyone's writing is per tab: a tab
  that's idle can take the new worker while another is mid-edit, which then
  reloads with its draft kept.
- **Drafts:** `src/local/`. The person's database is `taxa-<userId>`
  (`LOCAL_SCHEMA` 1, one store, `drafts`), opened as the app starts; without
  IndexedDB (some private windows) drafts are kept for the page only. Each
  change is written at once, in order. Notes being written and an unsent
  comment are kept; notes found kept after a reload are saved, as leaving
  them would have; a comment comes back into its box. `taxa.lastPerson` in
  `localStorage` names whose database to open with no server.
- **Tests:** unit tests for drafts and the update rules; a browser test that
  a comment and notes survive a reload; and the built app with its worker,
  served by the test's server (`browser/fixtures/built-app.ts`), opening
  with the server gone.
- **Not done here:** the iPhone checklist, which needs Matt's phone (below);
  persistent storage (`navigator.storage.persist()`), which matters once
  there's a replica to keep.

**The iPhone checklist** (Home Screen app, after a deploy):

1. Open Taxa on wifi, close it, then open it in aeroplane mode: it should
   open and say it can't reach the server.
2. Deploy a new version; open Taxa from the background: within a moment it
   should be on the new version (something the release changed shows).
3. Start a comment, deploy, bring Taxa back: the notice should show; after
   Update the comment should still be in its box.
4. Signing in from the installed app still returns into it.

### Stage 2: the replica (L)

- **2a, server (M).** The change log and its lock, the feed, the snapshot,
  `410`, sequences on the stream, `taxa changes`.
  _Ships as:_ agents can follow changes.
- **2b, the store service in memory (L).** `useList` and `useRecord`,
  seeded from the snapshot and kept current by the feed. Pages move over
  kind by kind; TanStack Query goes for each as it does.
  _Ships as:_ live updates without refetching everything.
- **2c, IndexedDB (M).** `idbStorage`, leadership, `persist()`, hello and
  eviction detection, Settings → Offline.
  _Ships as:_ everything readable offline; controls that change things are
  disabled offline, and say so.

### Stage 3: capture offline (M)

`POST /api/ops`, the outbox and loop, retries and parking, pending refs,
`madeAt`. Enabled for operations that create, for every kind that has one.
Creates can't conflict.

**Unlocks:** jotting something down anywhere. v1, by plan.md.

### Stage 4: editing offline (M)

Every operation marked `offline`. `shown`, the merge rules (positions in
lists, the text merge), the timeline lines and Put back, undo and redo by
the table. The web app stops sending `If-Match`. It's smaller
than it would have been: the kinds and the core are done, and this turns
them on.

**Unlocks:** the app behaves the same with or without a connection.

_As built (Stages 3 and 4, built together):_

- **Every operation of every kind is `offline`**, sessions included, so
  everything the web app changes goes through `StoreService.change`
  (`packages/web/src/store/store-service.ts`): applied on the device by the
  kind's own `apply` (`store/kinds/local-apply.ts`), queued in IndexedDB
  (`store/outbox/`), and sent to `POST /api/ops` first in, first out. Only
  an undo of a change the page doesn't know (from the timeline) needs a
  connection, as does deleting for good and emptying the bin, which aren't
  operations.
- **Kinds on the device** are `ClientKind`s (`store/kinds/`): how the
  record is held and shown, how a request names things by id (`said`), and,
  for sessions, the tasks an operation moves on (`effects`), applied to
  what's shown as the server's effects will be.
- **Pending refs:** a task made here shows as `H-…` until answered, and is
  linked by id meanwhile (`tasks/task-path.ts`). Undo labels take the
  number once it's known.
- **Retries and parking** follow the table (`store/outbox/send-outcome.ts`).
  The browser's `online` event sends at once. Parked operations are listed
  under "Couldn't be sent" (`app/SyncNotices.tsx`) with Try again, Copy and
  Discard; each keeps what its record was called (`named`) for when the
  record's gone.
- **An undo refused here** for a change since, or a record gone, is asked
  of the server when it can be reached, so the notice can say who changed
  it; offline, the device's own wording is used. One the server refuses
  later is taken off the history and its reason shown.
- **The text merge** is `mergeText` in `packages/shared/src/kinds/text-merge.ts`,
  a three-way merge by block (paragraphs split at blank lines), applied by
  `mergedText` (`packages/server/src/kinds/op-text-merge.ts`) to each `TEXT`
  field an operation sets whole when it says what it had `seen`. The base is
  the field's `from` in the first activity entry after that version. A merge
  without overlap records nothing as replaced.
- **TanStack Query's mutations** run with `networkMode: "always"`: the store
  queues them, so they're never held back offline.
- **Not yet:** merging queued operations; the "deleted with a change the
  deleter hadn't seen" line; the out-of-space notice; Save without the link.

### Later

Yjs for a text field, if wanted; merging queued
operations; settings as a
kind; pruning the change log; batches on `/api/ops`.

### Changes to plan.md and design.md

- plan.md's Stage 5 puts conflict detection with the capture queue.
  Captures don't conflict, so it moves to "after v1" with full editing.
- Stage 0 here is new work before Stage 5, and worth doing whether or not
  offline follows.
- design.md's "Change feed" says the activity log is the feed. It becomes
  the two logs.

## Decisions with Matt

Agreed on 4 December 2026: 1 to 9, and that Stage 0, the generic core,
comes first, before anything offline shows. Matt: "I'm happy for you to do
the groundwork first." The rest are still open: 16 must be settled before
Stage 1 ships, and the others aren't needed before Stage 2.

1. **Both doors, or one?** _Recommend_ `POST /api/ops` for the web app
   with the existing endpoints kept for agents and the CLI, over one core.
2. **The web app stops sending `If-Match`, even online.** A change made in
   the same second as an agent's then replaces it, with a timeline line,
   where today it's refused. _Recommend yes:_ one rule.
3. **Trusting the device for "when I did this"** (`madeAt`). _Recommend
   yes,_ clamped, never for ordering. Without it, everything done offline
   is recorded as done when the phone next had signal.
4. **Editing something deleted.** Tasks accept it; events and comments
   refuse. _Recommend accepting, for all._
5. **The pattern for concurrent changes.** Server authority, intent
   operations and a merge rule per field, not CRDTs throughout.
   _Recommend this:_ Taxa's rules (numbers, repeats, permissions) need a
   server to decide, and agents need plain JSON.
6. **Text.** _Recommend_ a three-way merge by block now, and moving a
   field to Yjs only when people need to type in the same notes at once,
   or `merge.textFailed` shows overlaps are common.
7. **Never asking.** No conflict panel and no "Keep mine / Use theirs":
   a timeline line with Put back. _Recommend yes._ The cost: someone
   whose offline change replaced another's won't know unless they look.
   A count in Settings → Offline ("2 of your changes replaced others'")
   is a cheap middle, if wanted.
8. **Positions in lists.** Checklist items and day-plan entries each gain
   a fractional position, so moves merge. _Recommend yes:_ it's also what
   manual order of tasks will need.
9. **Anything a person wrote must have history.** That's what lets a
   replaced value always be put back, and so what lets Taxa never ask.
   _Recommend making it a rule of the contract._
10. **Which kinds keep history.** Day plans don't, so a reorder isn't in
    ⌘Z, as now. _Recommend leaving that:_ an order is trivial to set
    again. Events join ⌘Z, which they aren't in today.
11. **Sessions.** _Recommend_ syncing them read-only at first: their update
    is one compound request with effects on several tasks.
12. **Settings across devices.** Theme, notes mode, shortcuts and capture
    filing are per device. _Recommend leaving them,_ and making a settings
    kind when one is wanted on every device.
13. **How much to keep.** _Recommend_ every task and comment, measured
    (`sync.loaded`), with timelines cached when a page is opened.
14. **Signing out with unsent changes.** _Recommend_ trying to send, then
    asking before discarding; not keeping them for next time, as the
    research report suggested.
15. **A lapsed person's unsent changes when someone else signs in.**
    _Recommend_ keeping them, unseen, for 30 days.
16. **Does iOS matter, and Safari tabs?** If so, the checklist comes
    before Stage 1 ships and may change this design.
17. **`GONE` can name a task in another member's Inbox:** an id and
    nothing else. _Recommend accepting it._

## Risks

- **iOS is unverified.** Storage and service worker behaviour is from
  WebKit's own posts and bug tracker; sign-in in the installed app, update
  checks on resume, and locks held by a suspended app are documented
  nowhere found.
- **The outbox is the only copy of unsent work.** Eviction, a cleared
  browser or a lost phone loses it. That can be made rare and noticed, not
  impossible.
- **Stage 0 touches every write path.** It's a refactor with good tests
  behind it, done a kind at a time, but it's large and shows nothing.
- **A contract can be too general.** It's drawn from four kinds that exist.
  Sessions strain it, which is why they wait. A kind that doesn't fit
  should prompt a change to the contract, not a side path.
- **The advisory lock serialises commits.** Right at this size.
- **The replica is plain data on the device.** The phone's own encryption
  is the protection. Signing out removes it.
- **`vite-plugin-pwa` is in maintenance mode** (research report). Little of
  it is used.
- **Tailscale.** Off the tailnet, the phone is offline as far as Taxa can
  tell: more reason for all this, and for trusting failed requests over
  `navigator.onLine`.

## Sources

Read on 3 December 2026. Most pages were read through a fetch tool that
summarises, so check quotations against the page before repeating them.
Package figures are from the npm registry and bundlephobia.

Browsers and storage:

1. WebKit, Updates to Storage Policy (2023): https://webkit.org/blog/14403/updates-to-storage-policy/
2. WebKit, Full Third-Party Cookie Blocking and More (2020): https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/
3. WebKit, Tracking Prevention: https://webkit.org/tracking-prevention/
4. MDN, Storage quotas and eviction criteria: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
5. WHATWG, Storage standard: https://storage.spec.whatwg.org/
6. web.dev, Persistent storage: https://web.dev/articles/persistent-storage
7. MDN, `StorageManager.persist()`: https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist
8. WebKit bug 271401, `persist()` always false on macOS: https://bugs.webkit.org/show_bug.cgi?id=271401
9. web.dev, Storage for the web: https://web.dev/articles/storage-for-the-web
10. WebKit bug 237350, script-written cookies in Home Screen apps: https://bugs.webkit.org/show_bug.cgi?id=237350
11. Maximiliano Firtman, iOS PWA compatibility (October 2026): https://firt.dev/notes/pwa-ios/
12. WebKit, Features in Safari 17.0 (web apps on the Dock): https://webkit.org/blog/14445/webkit-features-in-safari-17-0/
13. MDN, Using IndexedDB: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB
14. `idb`, README: https://github.com/jakearchibald/idb/blob/main/README.md
15. WebKit bugs 273827 and 309386, a lost IndexedDB connection and its recovery: https://bugs.webkit.org/show_bug.cgi?id=273827 and https://bugs.webkit.org/show_bug.cgi?id=309386
16. WebKit bug 202705, transactions aborted on suspension: https://bugs.webkit.org/show_bug.cgi?id=202705
17. Nolan Lawson, Speeding up IndexedDB reads and writes (2021): https://nolanlawson.com/2021/08/22/speeding-up-indexeddb-reads-and-writes/
18. Chrome, IndexedDB durability now defaults to relaxed: https://developer.chrome.com/blog/indexeddb-durability-mode-now-defaults-to-relaxed
19. MDN, `versionchange` event: https://developer.mozilla.org/en-US/docs/Web/API/IDBDatabase/versionchange_event
20. Dexie: https://dexie.org/docs/liveQuery() , https://dexie.org/docs/DexieErrors/Dexie.PrematureCommitError , https://github.com/dexie/Dexie.js/releases
21. W3C, Web Locks API: https://w3c.github.io/web-locks/ ; MDN: https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API
22. Chrome, Page Lifecycle API: https://developer.chrome.com/docs/web-platform/page-lifecycle-api ; Freezing on Energy Saver: https://developer.chrome.com/blog/freezing-on-energy-saver
23. HTML standard, web messaging (BroadcastChannel): https://html.spec.whatwg.org/multipage/web-messaging.html
24. web.dev, The service worker lifecycle: https://web.dev/articles/service-worker-lifecycle
25. Workbox: https://developer.chrome.com/docs/workbox/handling-service-worker-updates , https://developer.chrome.com/docs/workbox/modules/workbox-precaching , https://developer.chrome.com/docs/workbox/remove-buggy-service-workers
26. MDN, `Clear-Site-Data`: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Clear-Site-Data
27. WebKit bug 199110, installed apps keeping old assets (fixed in iOS 16): https://bugs.webkit.org/show_bug.cgi?id=199110
28. Apple Developer Forums, EventSource dead after backgrounding on iOS 18: https://developer.apple.com/forums/thread/765183 ; WebKit bug 308073: https://bugs.webkit.org/show_bug.cgi?id=308073
29. Maximiliano Firtman, iOS 12.2 and PWAs (2019): https://firt.dev/ios-12.2/ ; a 2025 report of a flow returning to Safari: https://developer.apple.com/forums/thread/810832
30. MDN, `navigator.onLine`: https://developer.mozilla.org/en-US/docs/Web/API/Navigator/onLine
31. Mozilla bugs 1639542 and 1320796, IndexedDB and service workers in private browsing: https://bugzilla.mozilla.org/show_bug.cgi?id=1639542 and https://bugzilla.mozilla.org/show_bug.cgi?id=1320796
32. Playwright, Service workers: https://playwright.dev/docs/service-workers

Sync:

33. Reverse-engineering Linear's sync engine: https://github.com/wzhudev/reverse-linear-sync-engine ; Linear's own post introduces a talk: https://linear.app/blog/scaling-the-linear-sync-engine
34. Replicache: https://doc.replicache.dev/concepts/how-it-works , https://doc.replicache.dev/reference/server-push , https://doc.replicache.dev/reference/server-pull , https://doc.replicache.dev/strategies/global-version , https://doc.replicache.dev/strategies/row-version , https://github.com/rocicorp/replicache/releases/tag/v9.0.0-beta.1
35. Evan Wallace, How Figma's multiplayer technology works (2019): https://www.figma.com/blog/how-figmas-multiplayer-technology-works/ ; Realtime editing of ordered sequences (2017): https://www.figma.com/blog/realtime-editing-of-ordered-sequences/
36. Notion, How we made Notion available offline (2025): https://www.notion.com/blog/how-we-made-notion-available-offline ; How we sped up Notion in the browser with WASM SQLite (2024): https://www.notion.com/blog/how-we-sped-up-notion-in-the-browser-with-wasm-sqlite
37. Superhuman, Architecting a web app to "just work" offline (2016): https://blog.superhuman.com/architecting-a-web-app-to-just-work-offline-part-1/
38. James Long, Using CRDTs in the wild (2019): https://archive.jlongster.com/using-crdts-in-the-wild
39. Ink & Switch, Local-first software (2019): https://www.inkandswitch.com/essay/local-first/
40. Martin Kleppmann, Distributed Systems lecture notes (Cambridge, 2021/22): https://www.cl.cam.ac.uk/teaching/2122/ConcDisSys/dist-sys-notes.pdf
41. Trello's offline series (2017): https://www.atlassian.com/blog/how-we-build/sync-architecture , https://www.atlassian.com/engineering/syncing-changes , https://www.atlassian.com/engineering/sync-failure-handling , https://www.atlassian.com/engineering/sync-two-id-problem
42. Todoist, Sync API: https://developer.todoist.com/api/v1/sync/overview.md
43. Microsoft Graph, delta query: https://learn.microsoft.com/en-us/graph/delta-query-overview
44. Google Calendar API, Synchronize resources efficiently: https://developers.google.com/workspace/calendar/api/guides/sync
45. JMAP, RFC 8620: https://www.rfc-editor.org/rfc/rfc8620.html
46. Fastmail, offline architecture and sync (2024): https://www.fastmail.com/blog/offline-architecture/ and https://www.fastmail.com/blog/offline-sync/
47. CouchDB, `_changes`: https://docs.couchdb.org/en/stable/api/database/changes.html
48. Stripe, Idempotent requests: https://docs.stripe.com/api/idempotent_requests ; Brandur Leach, Implementing Stripe-like idempotency keys in Postgres (2017): https://brandur.org/idempotency-keys
49. pgsql-general, June 2016: Tom Lane, https://www.postgresql.org/message-id/30939.1465743698%40sss.pgh.pa.us ; Kevin Grittner, https://www.postgresql.org/message-id/CACjxUsMKA6k-mDOdkos3k0i-KE4HFRwkd=PXPArYy4UabTd-LA@mail.gmail.com
50. Sequin, Postgres sequences can commit out-of-order (2024): https://blog.sequinstream.com/postgres-sequences-can-commit-out-of-order/
51. Oskar Dudycz, Ordering in the Postgres outbox (2022): https://event-driven.io/en/ordering_in_postgres_outbox/
52. Matthew Weidner, Architectures for central server collaboration (2024): https://mattweidner.com/2024/06/04/server-architectures.html
53. Liveblocks, How to build undo/redo in a multiplayer environment (2022): https://liveblocks.io/blog/how-to-build-undo-redo-in-a-multiplayer-environment
54. Electric, HTTP API (`must-refetch`): https://electric.ax/docs/api/http
55. Wikipedia, Operational transformation: https://en.wikipedia.org/wiki/Operational_transformation
56. Joseph Gentle, I was wrong. CRDTs are the future (2020): https://josephg.com/blog/crdts-are-the-future/
57. Automerge, introduction: https://automerge.org/docs/hello/ ; versions of `yjs` (13.6.33), `@automerge/automerge` (3.5.0), `loro-crdt` (1.19.1) and `node-diff3` (4.0.0) from the npm registry
58. Yjs, internals: https://github.com/yjs/yjs/blob/main/INTERNALS.md
59. Ink & Switch, Peritext: a CRDT for rich-text collaboration: https://www.inkandswitch.com/peritext/
60. Khanna, Kunal and Pierce, A formal investigation of diff3 (2007): https://www.cis.upenn.edu/~bcpierce/papers/diff3-short.pdf (not read: see Not verified)

The earlier research report, _Taxa offline: research notes_ (3 December
2026), is the source for the service worker plugin, the engines ruled out,
and what the web app lacks.

## Not verified

- **Anything on a real iPhone:** whether the provider's redirect returns
  into the installed app on current iOS (the account is from 2019);
  whether iOS checks for a new service worker on resume; what happens to a
  Web Lock held by a suspended app.
- **Safari and persistence:** whether persistent mode exempts a Safari tab
  from the seven-day rule; whether macOS Dock apps are exempt; whether
  storage-pressure eviction can also take cookies.
- **Safari private browsing** today. **Which Safari release** recovers
  from a lost IndexedDB connection (bug 309386).
- **Chrome on Android** freezing a tab that holds a Web Lock.
  **SharedWorker on phones.**
- **Playwright:** whether `setOffline` applies to a service worker's own
  requests; the DevTools protocol's storage type names for clearing an
  origin but not its cookies. **`fake-indexeddb`** wasn't assessed.
- **Linear:** the write-up is a third party's, and didn't cover a cursor
  too old, or undo against someone else's later change. **Things:** no
  primary account of its sync was found; nothing rests on it.
- **Merging.** The diff3 paper [60] couldn't be read (the PDF didn't
  extract), so its edge cases are cited, not checked. Loro's
  documentation refused the request; it's named from its npm entry only.
  That Tiptap's collaboration support is built on Yjs is from memory, not
  checked. No three-way merge library was tried on Markdown; merging by
  block is a design choice here, untested.
- **The contract against the code.** It was drawn from reading the task,
  comment, event, day plan and session services, not by trying it. Three
  things in particular haven't been checked line by line: that every
  existing task operation fits a pure `apply` plus effects; whether the web
  app's ⌘Z really leaves events out (the event page has its own undo, and
  `undo-service.ts` names only tasks and comments); and how each page
  reads its data beyond `task-queries.ts`, so the size of Stage 2b is an
  estimate.
- **Not run:** nothing here is built or measured. The one thing tried was
  `pg_advisory_xact_lock` on the repo's PGlite, which works.
