# Taxa design

Taxa is a task manager for a household, its owner first and others
later, built so that AI agents can use it as easily as people can. At its
core it's one well-structured database of tasks behind an API. The web
app, the installable phone app (PWA), the `taxa` CLI and agents are all
clients of that API.

This document records what we've decided and why. Where something is a
starting point rather than settled, it says so. [plan.md](plan.md) says
when each part gets built.

## Organising tasks

```
Domain (Personal / Work / Home)   who can see it
  └─ Project (optional)           a goal or stream of work
       └─ Task                    title, notes, status, dates, priority…
            └─ Subtask            any depth; the UI keeps it shallow
```

- **Domains** are the top level and the sharing boundary. Every project,
  and every task once it's filed, belongs to exactly one domain. A domain has **members**, and each
  person sees only the domains they belong to: one person has Personal and Work,
  another has their own, and Home has both of them. Sharing is never set per task:
  moving a task into Home is what shares it, and the UI asks first.
- Members are equal, except that only a domain's creator can delete it or
  remove members.
- **Projects** have a name, a Markdown description of the goal, a status
  (active, someday, on hold, done), and optionally a target date. Many tasks
  belong to no project and sit directly in a domain.
- **Subtasks** are tasks with a parent. Projects stay a separate type from
  tasks: they have a different lifecycle and appear in different places.
- **Checklists** hold a task's steps when its parts are known up front:
  accounts to move, passwords to change, things to pack. An item is a line
  of text and a tick, with no ref, dates or status of its own, so a task with
  eight steps stays one task. Lists show how far through it is (`3/8`), and
  its page a bar. Items are dragged by a grip into order (or moved with the
  keyboard from it). Each item added, ticked, reworded, moved or removed is a change to
  the task, in its timeline (among the changes shown with **Show all
  changes**) and undone with ⌘Z. A pasted list adds a line each. When every
  item's ticked, its page offers to mark the task done. When a repeating
  task comes round again, its ticks come off.
- An item that grows into work of its own (a date, a wait, a reply to
  chase) can be **made a task**: a new task, following on from this one, in
  the same domain. The item stays on the checklist, linked to it, and is
  ticked when that task is done; it can't be ticked by hand. Making items
  tasks may cover most of what subtasks were for.
- **Follow-ons** link a task to the one it came out of: it _follows on
  from_ that task, which shows what it _led to_. A task follows on from one
  task at most and can lead to any number, so the history is a trail, not a
  web, and never a loop. Ticking a task off offers **+ Follow-on**, which
  adds one in the same domain. It's the one kind of link between tasks;
  dependencies stay in the backlog. Once projects exist, a trail could
  become one.
- **Tags** are free-form labels (`Life Admin`, `errand`, `@phone`). A task
  can have any number. They're how we capture context and type, across
  domains: a tag's list gathers its tasks from the Inbox and every domain you
  can see. A tag is any words, kept as typed, spaces and capitals included;
  they match in any case, so `life admin` is `Life Admin`, but `life-admin`
  is a tag of its own. Tags are added from a task's page or ⋯ menu, or with
  `#` as a task is captured, where what follows the `#` is the tag until one
  is picked. Renaming a tag renames it on every task you can see. Tags are
  text on each task, not things of their own, so there's nothing to set up
  and nothing to share: someone sees a tag on the tasks they can see.
- **Assignees** come from a domain's members. In a shared domain, a task's
  assignee says whose job it is.

## Being in a domain

Domains are few and big, and each is like an account: Personal, Work, or a
big software project whose tasks belong together but apart from the rest of
life. Splits within one part of life, such as home and money, aren't domains:
they're tags, or later projects, inside one.

You're always in one domain, and the whole app follows it, like switching
accounts: Today, the Inbox, capture, search, counts, sessions and the day
plan show only that domain, and nothing from another mixes in. The sidebar
has a switcher at the top, and each device remembers which domain it's in.
The CLI and agents work in a default domain, which `--domain` overrides, so
an agent working on a project can default to that project's domain.

A view across domains (today in all of them, or a summary) may come later,
as the exception. Built only once there's a second domain to switch to.
Until then, with only one domain the sidebar has no Domains section, nor
"New domain" (`taxa domain add` adds one): just **All tasks**, its list.

What you're in is a preference about attention. What an API key can see is
a hard security boundary, and the two are kept separate.

A domain is deleted only once it's empty, the Bin included
(`taxa domain delete`). Its prefix stays taken, so its tasks' old refs, which
go by number, still find them wherever they moved.

## Tasks

| Field     | Notes                                                               |
| --------- | ------------------------------------------------------------------- |
| title     | Plain text                                                          |
| notes     | Markdown (see Rich text)                                            |
| status    | `OPEN`, `IN_PROGRESS`, `WAITING`, `DONE`, `CANCELLED`               |
| priority  | Urgent, high, normal, low                                           |
| due       | The real deadline                                                   |
| scheduled | When you plan to do it: a day, optionally with a time or time block |
| start     | Hidden until then, then back on Today to reconsider                 |
| horizon   | Soon or someday, for a task with no scheduled day                   |
| estimate  | Roughly how long it will take                                       |
| energy    | Low, medium or high: set aside for now, not shown or set anywhere   |
| assignee  | A member of the task's domain                                       |
| delegate  | An agent doing the work, while the assignee stays accountable       |

Everything except the title is optional. A quick capture is a title, into
your only domain, or, with more than one, the domain picked beside it; that
choice is remembered, in that browser, until another is chosen. Captured
without saying when, it waits in the Inbox. Today, Plan today, Soon and
Someday capture too, into a domain picked the same way, and the task is for
then, so filed: scheduled today, or put down for soon or
someday, so it's listed where it was added (while planning, at the end of the plan). A task
captured into the list you're on is highlighted there, ready for its keys;
`C` goes back to capture.

The **Inbox** is for jotting something down as it occurs to you, to sort out
later: fill it in, decide when, then file it. Every task is in a domain, from
the start (with one domain, that one; with more, the one named), and its ref
is that domain's, `H-7`. Being in the Inbox is a mark on the task, of whose
Inbox it's in: a task a person creates without a `scheduled` date or a horizon
goes in their Inbox, and one created with either is filed at once. An agent's
is filed at once, whatever it says: an agent fills a task in as it adds it,
and the Inbox is for a person's own passing thoughts. `inbox` on creating says
otherwise, as when someone asks their agent to put something there. Until it's
filed, it's seen only by the person whose Inbox it's in, even in a shared
domain, and its domain's list leaves it out. Filing is explicit, and can be
undone: the File button on its row or page, `V`, or `taxa task file`; `V` again,
the row's menu or `taxa task edit --inbox` put it back. Marking a task done or
cancelled files it too, as there's nothing left to sort out; undoing that puts
it back. Each is in its activity. Moving a task to another domain leaves it in
the Inbox or out as it was. Tasks from the old `IN-7` days moved into their
owner's oldest domain, still in the Inbox; `7` and `IN-7` still find them.

- **In progress** records who is working on the task: a person or an agent.
  Tasks in progress sort first in their lists, and the In progress view
  gathers them from everywhere.
  For agents it works as a claim, so two agents don't pick up the same task.
  A claim with no activity for a while is flagged as stale.
- **Waiting** records what it's waiting on and a follow-up date (by default
  about a week). When that date comes, the task shows up again in Today.
  On a task's page, a waiting task leads with both, to say or change: made
  to wait there, it asks on what, and offers follow-ups from tomorrow to six
  months off.
- **Done** and **cancelled** record when, and cancelled can record why.

**Changing several at once.** On any list, Select (or Space on a task, or
shift-click) turns each row's done tick into a square box, so choosing
isn't taken for completing. Click chooses, shift-click a run, ⌘A all, Esc
stops. A bar at the foot does to them all what a row's menu does to one:
Done, Status, When, Due, Priority, Move to, Tag, File, Delete. Each task
is changed as on its own, so one changed elsewhere meanwhile is refused
alone, its row saying why; the whole is one step to undo. In the CLI, the
commands that change a task take several refs.

### Human-friendly IDs

Every task gets a number from one global sequence that's never reused, and
it's shown with its domain's prefix: `H-142`, `W-143`. Prefixes are 1–5
letters, chosen per domain and unique across the installation. Because the
number alone identifies the task, a task can move between domains, or a
domain's prefix can change, without breaking references: `H-143`, `W-143`
and `143` all resolve. Input is case-insensitive and the prefix optional.
Internally everything uses UUIDv7s. Tasks created offline show as "pending"
until they sync and get their number.

### Rich text

Task notes and project descriptions are stored as GitHub-flavoured Markdown,
so agents and the CLI read and write them as plain text. The web app edits
them in a WYSIWYG editor (Tiptap or similar) with a toggle to raw Markdown.
All Markdown is normalised to one canonical style on save, whichever editor
or agent wrote it, so formatting doesn't churn and the activity log shows
only real changes. Task references such as `H-142` become links.
Links keep their own text: `⌘K` or the toolbar adds one. Clicking or
tapping a link follows it, as does `⌥`Enter with the cursor on it; `⌘`-click
opens it in a new tab. To change one, put the cursor on it (`⌥`-click, the
arrow keys, or touch and hold) and a bar by the link shows where it goes, to
open, edit or remove it. The same goes for task references in notes and the
comment box. Links go to web
pages, email, phone numbers, or a file in VS Code (`vscode://file/…`), since
browsers won't open `file://` links from a web page.

### Comments

Tasks and projects have **comments**: dated Markdown entries from people or
agents, saying what has happened ("rang the garage, they'll ring back
Thursday"). Notes are the description: what the task is, what done looks
like, and the details worth keeping, edited to stay current. Comments are
the history, added to rather than rewritten. Agents report their work as
comments (what they did, what they found, what's left) rather than editing
your notes.

- In the web app a comment is written and edited in the same editor as
  notes: its toolbar, shortcuts and links, and the same choice of formatted
  or raw Markdown. Enter sends and Shift+Enter starts a new line; in a list
  or a code block Enter carries it on (and leaves the list from an empty
  item), and `⌘`Enter sends from anywhere. Opening a comment to edit it never
  rewrites its Markdown; only a change does.
- A comment records its author (a person, or an agent with its context)
  and when. Comments are flat: no replies and no kinds. A comment is its
  person's to edit or delete, whether they or one of their agents wrote it;
  an agent can change only its own. Each
  change is logged with the comment, not the task. A deleted comment can be
  restored; deleting a task for good wipes its comments too.
- Changes to comments undo like changes to tasks: in the web app, posting,
  editing or deleting one is part of the tab's history, so ⌘Z deletes a
  comment just posted, puts back what one said, or restores one deleted,
  and ⇧⌘Z redoes it. The server undoes the change that brought a comment to
  a version (`POST /api/comments/{id}/undo`), by whoever can edit it, refusing to
  put back an edit made over since. The CLI doesn't undo comments: agents
  correct their own with `edit-comment` and `delete-comment`.
- Adding a comment doesn't change the task's version, so it never conflicts
  with someone editing the task. It counts as activity on a claim.
- A task's page has a green **Mark done** button at the top, beside its ⋯
  menu ("Done this time" for a repeating task), and `X` does the same: it's
  ticked off as in a list, with the same celebration, Undo and follow-on
  offer. Clicked again, or `X` again, takes it back.
- A task's page has a **timeline**: its changes and its comments, oldest
  first, and a box for adding one: Enter posts it, as in a chat, and
  Shift+Enter starts a new line (editing one, Enter saves it). Notes are a
  document, so there Enter starts a new line or list item. Activity-log events aren't
  stored as comments. It shows what mostly matters: made, started, waiting,
  done, cancelled, deleted, restored, moved, set to repeat, and the
  comments. Other changes (notes, title, dates, priority, tags, and each
  time a repeating task is done or skipped) are left out, until "Show all
  changes" at the top of the timeline brings them back in place.
- The timeline has no undo of its own: undo is ⌘Z, for what you've just
  done. Taking back a change from days ago is rarely what's wanted; setting
  the field again is clearer. The exception is notes, which an edit can
  lose: a notes change shows the notes before it, and can restore them, as a
  new change.
- Each is numbered within its task and named `H-142/3` (the third comment on
  H-142); deleted ones keep their numbers. In the CLI, `taxa comment add
  H-142 "…"` adds one, `taxa comment list H-142` lists them with their refs,
  and `taxa show` shows the latest three. Their authors change them with
  `taxa comment edit`, and `taxa delete` and `taxa restore`, by ref or id.
- Searching finds a task by its comments, as by its notes, and by its
  checklist's items.
- Updates already appended to notes stay there; they aren't split into
  comments.

### Repeating tasks

A task can **repeat** ("Revise Anki cards", every day). It keeps one
number for good: H-142 is the same task every day, not a new one each time.
Each time it comes round is an **occurrence**, kept as its history.

- **The rule** is structured, not RRULE text: every N days, weeks (on chosen
  weekdays), months (on a day of the month, or by position among chosen
  weekdays: "the first Saturday", "the last working day") or years, counted
  either on a schedule or from when it was last done ("3 days after it's
  done"), with a start date it counts from, so moving one occurrence doesn't
  shift the rest. "Monthly on the 31st" falls on the last day of shorter
  months, so it reads "on the last day", and 29 February on the 28th. RRULE can be produced from it for calendar sync.
- **A repeating task always has a scheduled date**: its next occurrence.
  Turning repeat on gives it the first one from today if it has none. Its
  date can be moved, but not cleared: clearing it is refused, with a hint
  to stop it repeating. Its due and start dates, if any, move with it,
  keeping their gap, and a scheduled time stays as it is.
- **Doing it** records an occurrence for its scheduled date, done (with the
  day it was actually done, and who), and moves it on to its next date:
  for a schedule, the first after both that date and today, so doing
  Monday's on Sunday makes the next one Tuesday; from completion, the
  interval after today. It stays open: a repeating task is only ever done
  when it stops repeating ("Stop and mark done"). The task page says what
  ticking does ("Done for Thu 26 Nov"), and the notice says what's next.
- **Not before its day:** an occurrence can't be done or skipped before
  the day it's for, so ticking a daily task done today can't do tomorrow's.
  Doing one early (the bins on Sunday for Monday) is refused for now; we
  may allow it later. Until its next comes round, a list shows it ticked if
  its last was done ("Done for now: next tomorrow"), and its box can't be
  ticked; the task page says "Done for now" in place of the Done button.
  Taking it out of today's plan then skips nothing. Tasks carry
  `lastOccurrence` (its date and outcome) so a list can tell.
- **Skipping** one records it as skipped and moves it on. Cancelling a
  repeating task is refused, with a hint to skip this one or stop it
  repeating, so an agent cancelling it doesn't just skip a day. Taking it
  out of today's plan skips today's.
- **Missed days**, by its setting: _carried over_ (the default for all but
  daily on a schedule), it stays, overdue, until it's done, and doing it
  late records the one occurrence; _skipped_ (the default for daily on a
  schedule), each occurrence is missed once the next has come round: those
  are recorded as missed and it moves on to the latest, today's for a daily
  one, so the bins put out a day late are still Monday's. Nothing runs
  overnight to do this: until it's next changed, it simply counts as
  today's, as anything scheduled in the past does, and its page shows the
  days missed. The next change to it (doing it, skipping it, any edit)
  records them, in the same entry, marked as automatic. Tasks in progress
  or waiting aren't moved on.
- **One operation:** `POST /tasks/{ref}/occurrences {outcome, date}`
  records an occurrence, done or skipped, for the date it's for, and is
  refused if the task has moved on from that date, so a retry, a second tab
  or an offline replay can't do it twice. `/status` with DONE does the same
  for the date it's at. Both are refused before that date has come.
  `taxa task done H-142` reads the task first and sends its date;
  `taxa task skip H-142` skips one.
- **Recording a past day:** `PUT /tasks/{ref}/occurrences/{date}
  {outcome, on}` records the occurrence for that date, done or skipped, or
  corrects one recorded already (a missed day ticked late, a skip that was
  done after all), without moving the task on. `on` is the day it was done,
  that same date by default; recording it stays the time it was recorded,
  so the history says it was recorded later. The date it's at is done as
  `POST` does it, and moves it on: for a rule from completion, from `on`.
  Asking for the outcome it has already changes nothing, so a retry is
  harmless. Refused for a day to come, a day the rule doesn't fall on, or
  one before its start date: there's no backfilling history from before it
  repeated. Correcting one voids the row it replaces, so undo can bring it
  back, unless the day has been recorded again since. On the history page,
  the day chosen offers Mark done and Mark skipped (done on that day), and
  each day in the task page's grid opens it there
  (`/tasks/H-142/history?day=2026-12-21`); a day recorded later than it was
  done says so ("Done on Mon 21 Dec, recorded Wed 23 Dec"). In the CLI,
  `taxa task done H-142 --for 2026-12-21`, `--on` for the day it was done,
  and `skip --for`.
- **Undo** works as for any change. Recording an occurrence is its own kind
  of entry in the log, and undoing it is another, as with deleting and
  restoring: undo puts the dates back and voids the occurrence, rather than
  deleting it, so redo can bring it back. Unticking a ticked repeating task,
  in a list or a session, undoes the tick.
- **On its page:** Repeat beside When, saying how it repeats and what
  happens to a missed day; its history (below); each occurrence in the
  timeline; Done and Skip this one.
- **In the CLI:** `taxa task add "Revise Anki cards" --repeat daily`, `taxa task edit
  H-142 --repeat none`, with a strict set of phrases ("every weekday",
  "every 2 weeks on monday", "monthly on the 1st", "3 days after done",
  "3 times a week").
- The day it comes round is worked out in the time zone of whoever acts on
  it, as today is for them.
- Deleting a repeating task for good wipes its occurrences with it.
- **Its history:** on its page, a grid, Monday to Sunday, of the last six
  weeks, so a pattern shows (Sundays slipping), with the last 30 days
  ("26 of 29 done") and its streak beside it, and "Show all history"
  opening the whole of it on a page of its own (`/tasks/H-142/history`):
  its current and longest streak and the share done over 30 and 90 days
  and since it began, a grid of the last twelve months in which choosing
  a day (or moving with the arrow keys) says when it was done and by whom,
  and the share done by day of the week.
  - _Counting:_ a skip doesn't break a streak and isn't counted in the
    share done, as skipping is a choice and missing isn't. The figures
    come from one function in `shared`, for the web app and the CLI alike.
  - _Rules that aren't daily_ count in their own steps: on chosen
    weekdays, the grid of weeks, with the days it isn't due as dots, not
    misses; further apart on a schedule (every 2 weeks, monthly), a
    square per occurrence, with how late each was done ("+1 day"), the
    last 12 on its page; from completion ("3 days after it's done"), the
    days between each time it was done, against the days it asks for.
  - _In the CLI:_ `taxa task history H-142`, every occurrence with the
    streak and counts above it, narrowed with `--since 2026-12-01`, or
    `--weeks 6` for a grid of weeks in text (✓ done, – skipped, ✗ missed);
    with `--json`, the occurrences and those figures.
  - The API stays as it is: the occurrences endpoint already gives the
    whole history. It can give the figures too if another client needs
    them.
- **Some times a week, on any days** ("Go running", 3 times a week): weekly
  on a schedule with `times` (1 to 6) in place of weekdays. Weeks run Monday
  to Sunday.
  - _Each run_ is an occurrence for the day it's done, once a day at most;
    a day without one is no miss, so it's never overdue and nothing is
    caught up. Skipping means "not today". Any day gone by since it began
    can be recorded (`PUT …/occurrences/{date}`).
  - _Its date_ is the day it's next for: today while the week's open,
    tomorrow once today's recorded, next Monday once the week's met. A run
    or a correction works it out from what's recorded lately, which the
    server looks up; a day gone by counts as today. Changing how many times
    recounts the week. A met week still takes another run ("4 of 3"), which
    doesn't carry over.
  - _In Today_ it waits quietly under **This week**, after the rest, with
    how far through it is ("1 of 3 this week"), until it needs every day
    left ("1 of 3: 2 to go, 2 days left"): then it's among today's, marked.
    With more to do than days left it says so, quietly. Once met it's gone
    till Monday. The CLI groups it the same way.
  - _Its history_ counts weeks: each week's count against the target it had
    then (each run records it, so asking for more later doesn't fail past
    weeks), weeks met running and how many met, the first week, begun part
    way through, not counted unless met. Days with nothing recorded show
    as dots, and any can be marked done.
  - Tasks carry `recentOccurrences` (the days recorded from the Monday of
    last week on), so a client counts this week's for its own today.
- Later: Today showing what was done today, repeating or not, for the rest
  of the day.

## Dates, times and time zones

- **Dates** (due, scheduled, start) are floating: Friday is Friday wherever
  you are. They're stored as plain dates.
- **Times** are floating by default: "21:00" is 21:00 wherever the viewer
  is. A time can be **pinned** to a zone for real-world appointments ("15:00
  London"), and the UI shows the zone. This matches iCalendar's floating and
  `TZID` times, so calendar sync can follow later.
- **Timestamps** (created, completed, the activity log) are UTC instants,
  shown in local time.
- Each person has a **current time zone**. It updates automatically from the
  browser or phone (and from the CLI's environment), and can be overridden
  or locked in settings. The server uses it to work out "today", overdue and
  follow-ups for that person and their agents. The web app and the CLI send
  theirs with each request (`X-Taxa-Time-Zone`); a person's changes theirs,
  but an agent's is ignored, as it may run anywhere. Overriding or locking
  it in settings comes later.

## Deciding what to do

- **Today** (starting point, open to change): _Planned_ is the tasks
  scheduled for today, i.e. your commitment. _Needs attention_ is what's due
  or overdue, follow-ups that have come round, and newly assigned tasks, as
  suggestions to pull in or dismiss. Unfinished planned tasks show as
  "carried over" rather than rolling forward silently.
- **When** is one choice made of the scheduled day and the horizon: today
  (scheduled today or before), on a day to come, soon, any time (neither: the
  default) or someday. A date beats a horizon, and choosing one clears the
  other. Someday tasks are listed with the rest of their domain's and
  tag's tasks, but stay out of Today's suggestions.
- **Plan today** chooses today's tasks from suggestions (due or overdue, in
  progress, soon, due this week, important) or any task found, and puts them
  in order. Putting one in schedules it for today; taking one out leaves it
  for soon. The order is a day plan, kept per person per date; Today lists
  tasks in that order, those it doesn't place after. The plan follows
  today's tasks as they change elsewhere, by an undo or in another tab: a
  task taken out and put back returns to its place.
- Below Today, **Deadlines coming up** offers what's overdue or due within
  the week and isn't planned for today nor waiting, overdue first, with + Today
  on each and a link to Deadlines. Below that, **Might want attention** offers
  what's urgent and lined up for soon. A
  task in Soon for four weeks says so, to ask whether it's still soon or
  someday. Sessions offer today's tasks first, in the order planned.
- **Hidden until** parks a task, an idea for later say, out of every list
  until a date (quick choices from tomorrow to a year). On that date it's
  back from hiding: first under Might want attention, "Back from hiding
  since 1 Feb", every day until answered, with + Today and, under ⋯, Soon,
  Keep in Someday (or wherever it is), Hide again… and Drop. Each answer
  clears the date or moves it; so does changing its When anywhere. Not a
  task with a day (a repeating one always has), which comes round anyway,
  nor one Deadlines coming up already offers.
- **Hidden tasks aren't lost:** each list ends with "3 hidden until later",
  which opens to show them, soonest back first, quieter, each saying until
  when; the list's filter and search apply to them, its sort and groups
  don't. It's closed again on leaving the list.
- **Deadlines** lists every task with a due date, someday ones too, soonest
  first, under Overdue, Today, This week, Next week and then each month, each
  saying how long it has (`in 4 days`, `3 days late`). The sidebar counts
  those overdue or due within the week, in red when any are overdue; `G D`
  goes there, and `taxa task list --due` lists the same. For deadlines set from
  outside (bills, renewals, forms) more than for planning: a warning time per
  task, to bring a long job up earlier, may come later.
- Other built-in views: **Inbox** (not yet organised), **Upcoming**,
  **Someday**, and per project.
- **Saved filters** are named queries in the query language, built by
  pointing and clicking or written out.
- Later: an agent suggests what to do now from these fields and your
  calendar.

There is no hidden priority score: the fields stay understandable, and any
cleverness lives in views and suggestions.

**Sessions** plan a one-off block of time: say how long you have (a length,
or until a time), then drag tasks in from suggestions (in progress, due soon,
high priority), in the order you'll do them. The suggestions can be narrowed
to a tag, and a task thought of while planning can be added from under the
plan: it goes, filed, at the end of the plan. A task's time in the plan is its
estimate, the same one as on its page: set or changed in the plan, it's saved
to the task, and a task with none counts as half an hour until it has one.
It's yours to read as a target or a timebox. Every task links to its page,
and a plan being made survives a look there (not a reload). While the
session runs, the task under way counts down, then counts up as "over" with
the rest of the plan sliding later; nothing moves on by itself. Done ticks
the task off, Stop here leaves it open, and either goes on to the next; Undo
(or ⌘Z) takes that back until the next change, and ⇧⌘Z redoes it. A task
deleted while under way stops there, keeping its time, and the session waits
to start the next; restored (an undo), it's back in its place in the plan. The plan can be changed at any point:
the top of what's still to do is the task under way, so putting another
above it starts that one, the other waiting next. Ending shows what got done,
what was worked on and what wasn't reached, with planned against spent time
and a note. Sessions are kept on the server, one under way per person,
so agents can see when you're in one, and the time spent on each task in
them is there for checking estimates later.

Still open: should unassigned tasks in a shared domain appear in everyone's
Today, or in a separate "unclaimed" list?

## The query language

One small language is used by saved filters, the CLI, the API
(`?q=`) and agents:

```
domain:H status:open due:<=friday
tag:errand -tag:waiting-on (priority:urgent or priority:high)
assignee:me project:"Kitchen renovation" scheduled:today
```

It's designed for agents first. People mostly use the filter builder, or
say what they want and let an agent write the query. It's strict, with
helpful errors (`unknown field 'prio', did you mean 'priority'?`), it has a
documented grammar, and a query string compiles to a JSON form that the API
also accepts. Relative dates (`today`, `friday`, `+3d`) mean the same thing
here as in CLI flags. A prefix (e.g. `cf.`) is reserved for custom fields.

Plain words in a query, not `field:value`, find tasks by their title,
notes, tags or comments: every word in one of them, in any case, those still
to do and found by title first. Until the language exists, the API's
`?search=` does just that. In the app, each list has a search box (`/`)
that narrows it as you type, its finished tasks included, by what the list
holds (not comments); and ⌘K asks the server, so finds any task, whatever
its status, by its comments too, as well as commands.

## Agents and the API

The API is the product: an HTTP JSON API with an OpenAPI spec generated from
the Zod schemas in `shared`.

- **Agents are identities.** Each agent ("Claude Code", "Morning briefing")
  belongs to a person and has its own API keys. The key decides which agent
  is acting, so an agent can't claim to be someone else. An agent can also
  send an optional, unverified context label (`TAXA_AGENT_CONTEXT="mdr/taxa
  repo"`), which is stored with its changes.
- **Keys are scoped:** read or write, optionally limited to some domains. An
  agent's access is its owner's access narrowed by its key's scopes. Keys
  are stored hashed and shown once. `taxa` keeps them in a credentials
  file readable only by its owner, as named identities: the person by
  default, and an agent with `--as` or `TAXA_AS`, which Claude Code sets
  for its sessions. That labels agents' changes honestly; it isn't a
  boundary, since an agent could pick the person's identity.
- **`taxa` reads well for both.** Printing to a terminal, it's for a
  person: tasks under headings (In progress, Today, Tomorrow, Later…), a
  task's facts on a line under its title with its checklist as a bar,
  status marks, colour for what needs attention, refs as links to the web
  app, and lines cut to the terminal's width. Printing to a pipe, as
  agents' tools do, its output is plain text whose layout doesn't change,
  and `--json` is for machines. `--color`, `NO_COLOR` and `FORCE_COLOR`
  choose otherwise.
- **Assign vs delegate:** people are assigned tasks and stay accountable.
  Agents are delegated tasks to work on.
- **The activity log** records every change with its actor (a person or an
  agent). The UI marks automated changes clearly. The server can undo any
  entry in the log (⌘Z and `taxa undo` use this): each records the version it brought the task
  to, and undoing it puts back each field it changed, unless one has been
  changed since. Undo takes things back to as they were: undoing an
  addition uncreates the task, gone from everywhere, the Bin too (kept a
  day, for redoing, then deleted for good), and undoing making a checklist
  item a task uncreates that task too, unless it's changed since. Undoing a
  deletion restores it, and an undo is itself an entry, so undoing it redoes.
  `taxa undo` names the change by its number in the log rather than taking
  the last, which may be someone else's. In the
  web app, ⌘Z undoes the tab's last change and ⇧⌘Z redoes it; an offer to
  undo something on a page (a tick, a deletion) stands only until another
  change is made, after which ⌘Z takes back that one. Whatever a page shows
  of tasks (a plan being made, a session) follows what an undo does to them.
  However slow the network, ⌘Z takes back the last change asked for, waiting
  for its answer if need be, and a change asked for after an undo waits for
  it, so builds on it; an undo that can't reach the server keeps the change,
  to try again.
- **The CLI (`taxa`)** wraps the API. It prints readable output by default,
  `--json` for machines, takes JSON on stdin, has meaningful exit codes, and
  never prompts unless asked to. It gives each task's link in the web app
  (`taxa task add`, `taxa show` and `--json`), so agents can hand people one. In v1, tasks are created with explicit
  flags (`taxa task add "Pay council tax" --domain H --due friday`). A Claude
  Code skill teaches agents to use it.
- **`--json` is the API's shape by default,** so an agent can move between
  `taxa` and the API with one set of shapes, and what `show --json` prints
  can go back in on stdin. Where a command adds to what the API gives (a
  task's link) or puts several answers together or works figures out from
  them (a repeating task's history and streaks), it prints a shape of its
  own: the API's extended, as a schema in `shared`, and the figures from
  the same function in `shared` that the web app uses, so the two agree.
- **The attention list** (`taxa attention`) is what needs a person's
  attention: follow-ups that have come round, tasks due or overdue,
  new assignments, stale claims. The Today view and agents both read it.
  Email and push notifications are later work; v1 notifies only inside the
  app.

## Concurrency, sync and offline

No CRDTs. The server is the source of truth, and the design supports
offline editing from the start, even though it ships in stages.

- **Writes are operations that express intent**, not whole-record
  snapshots: "set due date", "add tag", "complete", "move to project". Two
  people changing different fields, or adding different tags, never clash.
- **Versions:** every record has a version number. A client can send
  `If-Match` and get `409 Conflict` instead of overwriting a change it
  didn't see. The CLI and agents do this for read-modify-write.
- **Idempotency keys** make retries safe, so a timed-out create doesn't
  produce two tasks.
- **Manual order** uses fractional indexing, so reordering never renumbers
  other tasks.
- **IDs come from the client** (UUIDv7), so a task created offline is a
  real task straight away.
- **Change feed:** every change is in the activity log with an increasing
  sequence number. `GET /changes?since=N` (`taxa changes`) will tell a client
  or agent what has changed.
- **Live updates:** the web app follows `GET /api/changes/stream`, a stream
  of Server-Sent Events with one `changed` event whenever something its
  person can see changes, and fetches what it shows again (all of it,
  gathered over 200ms). Every request through the API that changes
  something and succeeds is announced, to the person who made it (or whose
  agent did) and everyone sharing a domain with them. A stream dropped and
  reopened fetches everything, for what it missed. Announcing and hearing go
  through a `ChangeFeed` (`announce`, `listen`); with one server it's
  in-process. Servers sharing a database would swap in one over Postgres
  `LISTEN/NOTIFY`, a `NOTIFY` per announcement and one connection per
  server `LISTEN`ing, with nothing else changing: a change is plain JSON for
  that reason. Once the change feed above exists, events could carry its
  sequence number as their `id`, for a reopened stream to ask only for what
  it missed.
- **Pointing out changes:** what changed elsewhere (an agent, another person,
  another tab) is tinted for a moment where it's shown, and lists move it into
  place: new items fade in, gone ones fade out, the rest glide (FLIP). A page
  tells its own changes from others' by the versions the API answered its own
  writes with (`OwnChanges`); anything else new is from elsewhere. A refetch
  that changes nothing changes no data, so nothing re-renders or moves.
- **Offline:** the web app keeps a full copy of the person's data in
  IndexedDB and queues operations while offline. Back online, the server
  replays the queue on top of whatever happened meanwhile, and the client
  catches up from the change feed. When both sides changed the same field,
  the server detects it from the operation's base version. The later change
  wins, the overwritten value is kept in the activity log, and the person
  sees a "changed while you were offline" notice with undo.
- **Deletes are soft** (`deleted_at`), so they sync like any other change
  and give us a bin. From the bin a task can be deleted forever, one at a
  time or by emptying it, after asking; one left there 30 days goes by
  itself (the server checks daily). Deleted forever (`purged_at`), the row
  stays so what pointed at it (a follow-on, a session, the log) still names
  something, but its title, notes, tags and what its log entries recorded
  are wiped, and nothing shows it or can restore it again.
- If several people ever need to edit the same notes at once, Yjs could be
  used for notes alone.

## People and sign-in

- People sign in through OpenID Connect, so any provider will do (Google
  first), checked against the people Taxa knows by email, and only when the
  provider vouches for the email. People come to have an email in Taxa
  through `TAXA_PEOPLE`, made sure of as the server starts. There's no sign-up. Someone already in Taxa by that name
  with no email yet, as the single person is, becomes them, so a server
  moves from single-person mode to sign-in keeping its tasks. Passkeys may
  come later.
- Signing in uses the authorization code flow with PKCE, a nonce and
  state, which the browser carries to the provider and back in a
  short-lived cookie. The server then sets a `__Host-` cookie: secure,
  HTTP-only, `SameSite=Lax`, for that host alone. It holds a random secret
  stored only as a hash (`sign_ins`), as API keys are. A sign-in lapses
  after 30 days unused, and ends when its person signs out.
- A request signed in by cookie that changes anything must come from
  Taxa's own pages, by its `Origin`, so another site can't make one in
  someone's name.
- Sign-in doesn't depend on where Taxa is hosted or how it's reached: it
  might move from the home server, behind Tailscale, to a cloud host such
  as Fly. Everything it needs is in environment variables (the client's
  secret either directly or as a file, such as a systemd credential); its
  addresses come from the configured public URL (`TAXA_PUBLIC_URL`), not
  from the request, so a proxy in between changes nothing; and its state
  is in Postgres, so any number of servers can share it.
- Without sign-in, Taxa runs in single-person mode: no sign-in, and
  everyone is one person (`TAXA_DEV_USER`). That's how local development
  works. The two don't go together. `docs/sign-in.md` says how to set up
  sign-in.
- Agents and the CLI use API keys (see above).

## Technology

- TypeScript throughout, in a pnpm monorepo: `shared`, `server`, `web`, `cli`.
- Server: Hono on Node, Postgres with Drizzle. Postgres 18, the same major
  version as PGlite.
- Web: React with Vite, and a PWA later. State and side effects live in
  services, after the Providerish pattern from earlier projects: a plain
  class owns a piece of state and every action that changes it, takes its
  outside world (API, cache, clock) through its constructor, and is read
  from components through selectors. Services are tested without rendering.
  TanStack Query caches server data for now. With live updates (Stage 3)
  and the offline copy (Stage 5), an app-wide store service will own the
  local copy of the person's data, the queue of operations waiting to send
  and the change feed, and TanStack Query goes.
- Tooling and conventions follow mdr/whereabouts: Vite+ (Oxfmt and
  type-aware Oxlint), Knip, Stryker, Taskfile, lint for folder size and
  package boundaries, and a Nix flake for the development shell.
- Hosting: a home server (NixOS), reached only over the owner's tailnet as
  a Tailscale Service, `https://taxa.<tailnet>.ts.net`. The flake's
  `taxa-server` package serves the built web app beside the API, and its
  NixOS module, `services.taxa`, runs it, dumping the database before a
  new build first starts (migrations only go forwards). The machine's own
  config provides Postgres 18, the Tailscale Service and backups. Agents
  must be on the tailnet to reach it.

## Testing

- **Unit tests** cover pure logic: the query language, date semantics,
  replaying operations, fractional ordering, Markdown normalisation, ID
  resolution, and the rules for Today and attention.
- **IWBT** (`*.iwbt.ts`): the real server in the test's process, on a free
  port, a fake clock and a fresh PGlite database, driven through the HTTP
  API by test actors (people, agents, and the CLI run in-process). This is
  where concurrency, conflicts, retries, offline replay, stale claims and
  scope security get tested deterministically.
- **IWFT** (`*.iwft.ts`): Playwright drives the web app against that
  in-process server. The `taxa` fixture sets up data, acts as other people
  and agents, moves the clock and checks results. Tabs are refused anything
  beyond localhost. Offline behaviour is tested with the browser set
  offline.
- **e2e**: a few specs against the real dev servers and Postgres.

## Backlog

Not in v1, but the design shouldn't rule any of them out:

- Dependencies, sequential projects (only the next
  task available)
- Google Calendar: free/busy, then time blocks. Scheduling suggestions
- Reminders by email or push. Urgent items from another domain breaking
  through. Switching domain on a schedule
- Attachments in S3-compatible storage (S3, B2, R2, Tigris), with signed URLs
- An MCP server for Claude on the web and phone
- AI in the app: what to do now, auto-tagging, an agent-drafted daily plan,
  voice brain-dump capture
- Natural-language quick add, sharing the query language's vocabulary
- Project reviews (review interval, Review mode); daily planning and
  shutdown rituals
- Custom fields; a tunable urgency score
- This Evening, headings within projects, richer saved views, a triage
  inbox, a command palette, an Eisenhower view, habits, a focus timer
- Passkeys; a native mobile app if the PWA isn't enough
- Questions from agents: a comment asking you something, showing in Needs
  attention until answered. Folding a comment into the notes
