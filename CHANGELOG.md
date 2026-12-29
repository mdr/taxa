# Changelog

What's changed in each release, for whoever uses Taxa. Each change adds a
line under **Unreleased**; a release moves them under its version and puts
them at the top of its release notes. See `docs/releasing.md`.

## Unreleased

## 0.23.0 (2026-12-29)

### New

- **Repeat a task some times a week, on any days: "Go running, 3 times a week".** On a task's page, choose **3 times a week, any days** under Repeat, and use **−** and **+** to ask for 1 to 6; in the CLI, `--repeat "3 times a week"` (or "twice a week", "once a week"). Weeks run Monday to Sunday. Until the week's done, it waits quietly under **This week** at the bottom of Today, saying how far through you are ("1 of 3 this week"), and it's never overdue. Tick it once a day; once today's is done it's "Done for now" until tomorrow. When you need every day left ("1 of 3: 2 to go, 2 days left") it moves up among today's tasks, and once the week's met it leaves Today until Monday. Extra runs still count that week ("4 of 3"), but don't carry over. Its history shows each week's count ("3/3 met") and how many weeks you've met, and any day gone by can be marked done from the history page or with `taxa task done P-120 --on 2027-01-04`. In the API, the rule is `{"every": 1, "unit": "WEEK", "from": "SCHEDULE", "times": 3}`; each run is recorded for the day it was done, with the week's `target`, and tasks carry `recentOccurrences` so a client can count this week's.

### Changed

- **A repeating task can't be done or skipped before its day.** Once today's is done, ticking it again used to do tomorrow's early. Now a list shows it ticked, "Done for now: next tomorrow", and its box can't be ticked again until tomorrow; the task's page says **Done for now** in place of the Done button. A repeating task whose next day hasn't come yet shows when it comes round. `taxa task done` and `taxa task skip`, and the API, refuse it the same way ("P-49 is next for Thu 24 Dec, which hasn't come round yet"). Tasks in the API now include `lastOccurrence`, the latest day recorded and whether it was done, skipped or missed.

## 0.22.0 (2026-12-22)

### New

- **Mark a day gone by done or skipped, from a repeating task's history.** On the history page, choose a day and click **Mark done** or **Mark skipped**, to tick off a day you forgot or correct one recorded as missed. Its streak and share done count it straight away, and ⌘Z (Ctrl+Z) takes it back. Each day in the grid on the task's page opens that day there. A day recorded later than it was done says so: "Done on Wed 7 Jan, recorded Fri 9 Jan".
- **Record a repeating task for a day gone by.** `taxa task done P-49 --for 2026-12-21` marks that day done, and `taxa task skip P-49 --for yesterday` skips it. Use it for a day you forgot to tick, or to correct one recorded as missed that you did after all. The task stays where it is, and its streak and share done count the day. `--on DATE` says which day it was actually done, if not that one. Days before it started repeating, and days to come, are refused. In the API, it's `PUT /tasks/{ref}/occurrences/{date}` with `{"outcome": "DONE"}`, and `"on"` for the day it was done; asking again for what's recorded already changes nothing.

## 0.21.0 (2026-12-18)

### New

- **A repeating task's page shows more of its history, and all of it is a click away.** The History box now shows the last six weeks as a grid, a row per week from Monday to Sunday, so days that slip stand out. Beside it are the last 30 days ("26 of 29 done") and its current and longest streak. **Show all history** opens a page with the whole of it. It has the streaks and the share done over 30 and 90 days and since it began, the last twelve months as a grid, and the share done on each day of the week. Click a day, or move with the arrow keys, to see when it was done and by whom. Skipped days don't break a streak and aren't counted as not done.
- **History suits how a task repeats.** On chosen days of the week, days it isn't due show as dots rather than looking missed. Something further apart, like every 2 weeks or monthly, shows a square for each time, with how late it was done ("+1 day"). Something that repeats a while after it's done, like "3 days after it's done", shows the days between each time it was done, against the days it asks for.
- **`taxa task history` shows all of a repeating task's history.** `taxa task history P-49` lists every time it came round, the latest first, with whether it was done, skipped or missed. Above the list are its current and longest streak and how much of it was done, such as "26 of 29 done (90%)". Skipped days don't break a streak and aren't counted as not done. `--since 2026-12-01` starts from a date, and `--weeks 6` shows the last six weeks as a grid, a row per week. With `--json`, you get the occurrences and those figures.

## 0.20.0 (2026-12-17)

### New

- **Events have links, as tasks do.** An event's page is now at its ref as well as its id, such as `/events/P-E3`, and `E3` or `p-e3` work too. `taxa event show`, `event add` and the other event commands print that link under the event's title, and give it as `url` with `--json`, including `taxa event list --json`.

### Changed

- **A field the API doesn't know is refused, not ignored.** A request whose JSON has a field Taxa doesn't recognise, such as `"estimate": 30` for `"estimateMinutes": 30`, now fails with a 400 that names it ("Unrecognized key: estimate"), and changes nothing. `taxa task add -` refuses such JSON before sending it. Before, the field was dropped without a word, and the rest went ahead.

### Fixed

- **The server and CLI run on Node 26.15.1, which fixes a critical security hole.** Before it, malformed JSON sent to the server could crash it or let someone run code on the machine it runs on ([CVE-2026-143945](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability)). Upgrade and restart the server.
- **The CLI's help mentions repeating yearly.** `taxa task add` and `taxa task edit` have always taken `--repeat yearly` and `--repeat "every 2 years"`, but the help didn't say so. A yearly task comes round on the date it's scheduled for: `--repeat yearly --scheduled 2027-11-26` is every year on 26 November.

## 0.19.0 (2026-12-12)

### Changed

- **A link in notes opens with a click.** Clicking or tapping a link, or a task's ref such as P-52, in a task's notes or the comment box now follows it, rather than putting the cursor in it. To change a link, ⌥-click it (Alt-click off a Mac), move onto it with the arrow keys, or touch and hold it on a phone; its bar now shows just under the link. ⌥Enter follows the link the cursor is on, and ⌘-click opens it in a new tab.

## 0.18.0 (2026-12-10)

### New

- **An event's place links to Google Maps.** Beside the place on an event's page, "Map" opens a Google Maps search for it in a new tab; on Today, the place itself is the link, and `taxa event show` makes it one where the terminal can. A place with a web address in it, such as a link to join a call, links to that instead ("Open link"). Nothing goes to Google until you follow the link.
- **Hidden until brings a task back to decide on.** Park an idea out of sight with Hidden until (H on its page, now with quick choices from tomorrow to a year), say in Someday. On that day it's back on Today, under Might want attention, saying "Back from hiding", every day until you answer: + Today, or under ⋯ Soon, Keep in Someday (or wherever it is), Hide again… or Drop. Changing when it's for anywhere answers it too. Hidden-until dates already past are cleared by the upgrade, so they don't all come back at once.
- **Hidden tasks can be seen in their lists.** Each list ends with "2 hidden until later" when it has any; it opens to show them, soonest back first, each saying until when. The list's filter and search apply to them.

### Changed

- **Someday no longer says it's out of sight.** Someday tasks stay in their lists and out of Today's suggestions; it's Hidden until that hides one. The When menu now says "maybe one day" beside Someday, and an empty Someday list says so.
- **A repeating task's History no longer shows an empty square for a day still to come.** Once today's is done, the strip ends with it, and the summary says when it's next ("next tomorrow"). The empty square shows only for an occurrence that's due, today or overdue, and the summary then says "due today".

## 0.17.1 (2026-12-10)

### Fixed

- **Emptying the bin no longer deletes a task restored a moment before.** If a task was restored while the bin was being emptied, it could be deleted for good anyway; now it's left as it is.
- **Undoing making a checklist item a task keeps the task if someone's commented on it.** The undo used to delete the task and its comments with it; now it's refused, as it already was when the task itself had changed.
- **Two tag renames at the same moment can't lose either.** Renaming red to blue while blue was being renamed to red could leave the tasks mixed up; renames now happen one after the other.

## 0.17.0 (2026-12-05)

### New

- **Events and comments have short references.** An event is named `H-E7` (its domain's prefix, `E`, its number), in a series of its own, separate from task numbers; a comment is named by its task and its number there, `H-142/3` for the third comment on H-142. Refs are shown in the CLI's listings and on the event page, appear as `ref` in the API, and are accepted wherever an id is: in the API's paths, in the CLI, and in the timeline. Existing events and comments are numbered in the order they were made, and ids still work everywhere. `GET /api/comments/{id}` shows one comment.
- **Plans and sessions from the CLI.** `taxa plan show|set|move` reads and orders a day's tasks, and `taxa session show|start|task|finish|end` runs a block of time through tasks, for agents that plan.
- **Say why with a change.** `taxa task done H-41 --comment "Posted the parcel"` (and `start`, `wait`, `unwait`, `cancel`, `reopen` and `edit`) saves a comment together with the change, or neither if the change is refused; if the change changes nothing (already done), the comment is still saved, as an ordinary one. The task's timeline shows them as one entry, "Marked done" with the comment under it. It's for agents mainly; the web app only shows it.
- **Filter, group and sort any task list.** Every list has **Filter** and **View** buttons in its header. Filter narrows by status (including done and cancelled), when (including Someday), deadline (overdue, this week, any), tag, having a checklist, and repeating; each filter shows as a chip under the header that you can take off, or **Clear all**. View groups tasks by status, when or tag (Deadlines still groups by due date unless you turn it off) and sorts them by due date, title, ref or recently changed. A domain's list also has a bar of its tags, with how many tasks each has, to narrow to one in a click. Your choices are kept in the page's address, so they survive a reload and can be shared as a link.
- **Move one task in a day's order without replacing the rest.** `POST /api/day-plans/{date}/move` with `{ "task": …, "after": … }` puts the task after another (or first), so two devices reordering the same day both keep their moves; `PUT` still replaces the whole order. A day's plan now has a `version`, and its changes take `If-Match` and `Idempotency-Key`.

### Changed

- **Old versions are asked to update.** The web app and `taxa` now say which version they are, and when the server needs a newer one it answers `426 Upgrade Required` (problem `CLIENT_TOO_OLD`): the web app offers an Update button, and `taxa` says to upgrade and exits with code 1. Callers that don't say (curl, older agents) are never turned away. Whoever runs the server sets the oldest allowed with `TAXA_MIN_CLIENT` (`web/0.17.0, cli/0.16.0`; unset, any is allowed).
- **A failed proxy isn't "signed out".** A 401 that doesn't come from Taxa (a proxy's, say) shows "Can't reach the server" instead of the sign-in page.

- **Breaking: the CLI is `taxa <noun> <verb>` now.** Every command moved into a group, as in `gh`: `taxa task add|list|show|edit|done|start|wait|unwait|cancel|reopen|skip|file|delete|restore|undo|log`, `taxa event add|list|show|edit|delete|restore|undo|log`, `taxa comment add|list|show|edit|delete|restore|undo|log`, `taxa checklist show|check|uncheck|add|edit|remove|move|to-task`, `taxa tag list|rename`, `taxa domain list|add|delete`, `taxa agent list|add` and `taxa key list|add|revoke`; `taxa whoami` and `taxa health` stay. `taxa event` on its own lists a group's commands. The old names (`taxa add`, `taxa done`, `taxa add-event`, `taxa events`, `taxa comments`…) are gone, not aliased: each fails with exit code 2 and says what to type instead (`taxa add is now: taxa task add`), so scripts and agent instructions need updating. The agent skill is updated.
- **`taxa show`, `delete`, `restore`, `undo` and `log` work on anything.** They tell a task (`H-142`), an event (`H-E7`) and a comment (`H-142/3`) apart from the reference, and do the right thing, so `taxa log H-E7` or `taxa undo H-142/3 --version 2` just work. A bare id is tried as each kind in turn.
- **Task lists are easier to scan.** Each row now has the tick circle, a short ref column (P-43), the title, then columns for the checklist (8/10) and when (date, Someday, repeat), so the same things line up down the list, and the list is no wider than a page of text. The circle shows status: half filled amber for in progress, a purple pause for waiting (ticking it still completes the task). A waiting task shows what it's waiting on, in full, under its title; tags are quiet text after the title; a repeating task shows a repeat icon, and its rule ("Monthly on the first Saturday") is on hover. On a phone, the ref, checklist, when and tags go in a line under the title.
- **Every change to a task can be retried safely.** Agents and scripts can send an `Idempotency-Key` header with any request that changes a task (update, status, checklist, occurrence, delete, restore, undo), not only when adding one: sent again with the same key, the change is made once and the first answer comes back. Use a new key for each change; one reused for a different change is refused.
- **`If-Match` works on every change to a task.** Checklist changes, doing or skipping an occurrence, restoring and undoing now answer 409 when the task isn't at the version given, as updates, status changes and deletes already did.
- **Every change to an event or a comment can be retried safely.** Agents and scripts can send an `Idempotency-Key` header with any request that changes one (add, edit, delete, restore, undo): sent again with the same key, the change is made once and the first answer comes back. `If-Match` now works on every one of them too, restoring and undoing included, and answers 409 when the event or comment isn't at the version given.
- **Events and comments can be edited while deleted.** The change is kept and the event or comment stays deleted until restored, as with tasks; it used to be refused with "restore it first". A comment now says when it was deleted (`deletedAt`) wherever it's shown by id.
- **Comments are formatted as you write them.** The comment box, and editing a comment, now work as notes do: a toolbar for bold, lists, quotes and the rest, the same shortcuts (**⌘B**, **⌘I**, **⌘K** for a link, Markdown as you type), and **Markdown** to write the source instead, a choice shared with notes. Enter still sends and Shift+Enter starts a new line; in a list, Enter adds the next item, Enter on an empty item leaves the list, and **⌘Enter** sends from anywhere.
- **Checklist items can be added with ids of your own.** A checklist `ADD` takes `ids`, one for each text, so an agent can refer to the new items straight away, and sending the same `ADD` again doesn't add them twice. Adding or moving an item after one that has since been removed now puts it at the end instead of answering 404.
- **Changes to a session can be retried safely, and happen with their tasks or not at all.** Changing a session takes an `Idempotency-Key`, as starting one already did. Starting, finishing or stopping a task in a session changes the task in the same step, so a failure leaves both as they were. Renaming a tag likewise renames it on every task or on none.

### Fixed

- **Taking a task off waiting no longer says it was reopened.** Its timeline now says "stopped waiting on Dave's quote", and stopping work on one says "stopped working on it"; "reopened" is kept for tasks brought back from done or cancelled. Agents and the CLI have `taxa task unwait` for it, alongside `taxa task reopen`.

## 0.16.0 (2026-12-03)

### New

- **Add events on Today.** **Add event** in Today's header opens a form for what's happening: at a time (with an end, if it has one) or on whole days, firm or might happen, in which domain, where, and any notes. Until now only agents and the CLI could add them.
- **Events have a page of their own.** Click an event in Today's **Happening today** or **Ahead** to see everything about it: when and where it is, whether it's firm or might happen, its notes, where it came from and who added it. Change any of it there: rename it, move it to another time or to whole days, **Make firm** or **Might happen**, set where it is, move it to another domain, write notes. Its timeline lists every change with who made it, and **Undo** beside an edit takes it back, an agent's included; if something has changed since, it says who changed it. **Delete event** is under **⋯**, and a deleted event's page offers **Restore**.

### Changed

- **A deleted event can still be looked up.** `taxa event <id>` and `GET /api/events/{id}` now show a deleted event, marked as deleted (`deletedAt`), instead of saying there's no such event, so it can be found and restored.

## 0.15.0 (2026-12-03)

### New

- **Events, for agents and the CLI.** Taxa can now hold what's happening, not just what to do: a talk at 19:00, a parcel due between 10:00 and 14:00, a trip from Wednesday to Friday. An event is at a time (with an end, if it has one) or on whole days, and either firm, a commitment, or loose, something that might happen. `taxa events` shows the week ahead by day; `taxa add-event`, `edit-event`, `delete-event` and `undo-event` change them, with who added each and where it came from.
- **Today shows what's happening.** Today's events sit above its tasks: whole days first, then by time, with things that might happen (a delivery window) shaded so they don't read as commitments, and who added them if it was an agent. A strip above them gives the next six days in brief: events as they start, and what's due.

## 0.14.0 (2026-12-01)

### New

- **Finished tasks leave the Inbox.** Marking a task done or cancelled files it in its domain, as there's nothing left to sort out; undo puts it back.
- **Agents' tasks are filed as they're added**, not left in your Inbox, which is for your own jotted-down thoughts. An agent puts a task in your Inbox only when you ask it to (`--inbox`).
- **An agent can mark a task started for you.** Ask an agent to mark a task in progress and it's yours: "Matt is working on this", with the timeline saying the agent started it for you. Agents still claim tasks as their own when they're doing the work (`taxa start --for-person` is the difference). If a task says someone else is working on it, **I'm working on this** next to it makes it yours.

### Fixed

- **Clearer reasons when an undo or redo can't be done.** Taxa now says who changed what since ("Can't undo that: Claude Code for Matt changed H-1's title since…", or "you changed…, undo that first"), and says redo, not undo, when it's a redo that's refused. Tasks are named by their reference, never an internal id.
- **The note when your change wasn't saved because the task changed meanwhile** no longer assumes it was someone else: it may have been an agent or another of your tabs.
- **Coming back to a list or task no longer replays changes made while you were away** as if they'd just happened; they're simply there.
- **Changes in quick succession glide from the right place**, and changes made while Taxa was first connecting are no longer missed.

## 0.13.0 (2026-11-29)

### New

- **Changes show as they happen.** When an agent, or anyone you share a domain with, changes a task, every Taxa tab and the installed app show it within a moment, without reloading or switching away and back. After the connection drops, as when a phone sleeps, Taxa catches up as soon as it's back.
- **Changes made elsewhere are pointed out, gently.** A task added, changed or removed by someone else is tinted for a moment where it is; a new one fades in, one gone fades out, and the rest glide to their places instead of jumping. On a task's page, just the fields that changed are tinted, with who changed them in the timeline. What you do yourself isn't pointed out, and a list the change doesn't touch doesn't move at all. With reduced motion set on your device, changes are tinted but nothing moves.

## 0.12.0 (2026-11-29)

### New

- **Install Taxa as an app.** On an Android phone, Chrome's menu now offers Install app, putting Taxa in your app drawer with its own icon and window, without the browser's address bar; it opens on Today. On a desktop, Chrome and Edge offer it too. The bar above it takes Taxa's colour, light or dark as you've chosen.

## 0.11.0 (2026-11-29)

### New

- **Taxa on a phone.** On a narrow screen the lists fold away behind a ☰ button in a bar across the top, sliding in over the page and away again once you pick one. A list's search gets a row of its own, and a task's details go under its title, so nothing runs off the side of the screen.
- **Search beyond the list.** When a list's search finds tasks it doesn't show (in the Inbox or other lists, not started yet, or finished), a line under what it found says how many more match elsewhere, and shows them.

### Fixed

- **Lists use the width of a desktop.** A task's details sit beside its title instead of squeezing it into a narrow column and pushing its ref onto a line of its own; a long "Waiting on…" is cut short, with the whole of it on hover.

## 0.10.0 (2026-11-29)

### New

- **Settings, and a dark mode you can choose.** The menu at the foot of the sidebar, under your name, opens Settings (or ⌘,), the keyboard shortcuts, and Sign out. In Settings, Appearance chooses System, Light or Dark for this device, remembered next time; Keyboard turns single-key shortcuts on or off.
- **Waiting, on the web.** A waiting task's page now leads with what it's waiting on and when to follow it up, both to change, and a Stop waiting button. Choosing Waiting asks on what straight away; follow-ups can be picked from tomorrow to six months off, or any date.

## 0.9.0 (2026-11-29)

### New

- **Monthly repeats by weekday.** A task can repeat on the first to fourth or the last of a weekday in the month: "monthly on the first saturday", "every 3 months on the last friday", "monthly on the last working day" or "…first weekend day". On the web, Repeat offers the one for the task's date, such as "Monthly on the first Monday". "Monthly on the last day" is understood too, and that's how the 31st now reads.

### Fixed

- **Someday tasks are listed with the rest.** A domain's list (All tasks, with one domain) and a tag's list show someday tasks too, instead of only the Someday list.
- **`taxa list` lists someday tasks too**, unless `--when` asks for some; `--all` now only adds tasks whose start date is still to come.
- **Menus stay in sight.** A menu opened near the foot of the window, such as a task's ⋯ on the last row, opens upwards instead of off the bottom; one too tall for either side scrolls within itself.

## 0.8.0 (2026-11-27)

### New

- **Change several tasks at once.** On any list, Select (or Space on a task, or shift-click) gives each row a square box to choose it by; click, shift-click for a run, ⌘A for all. A bar at the foot marks them done, or changes their status, when, due date, priority, domain or tags, files or deletes them, together; Undo, or ⌘Z, takes it all back at once.
- **`taxa` changes several tasks at once.** `done`, `skip`, `start`, `wait`, `cancel`, `reopen`, `delete`, `restore`, `file` and `edit` take several refs (`taxa done H-1 H-2 H-3`, `taxa edit H-1 H-2 --due fri`). Each is changed in turn; one that fails is reported and the rest go ahead. With `--json`, the results come as one array.
- **Task refs link to their tasks.** Write `P-52` (or `p-52`) in a task's notes or a comment and it becomes a link to that task: click it in a comment, ⌘- or Ctrl-click it in notes, as with other links there. Only your domains' prefixes count, so `UTF-8` stays text, as does a ref in code. Notes are saved as written.
- **`taxa` in colour.** In a terminal, `taxa list` groups tasks under In progress, Waiting, Today, Tomorrow, Later and Someday, with a mark for each one's status, overdue in red, due today in amber, urgent and high marked, and lines cut to fit the window. A task's ref is a link to it in the web app, in terminals that support links. `taxa show` puts the title first, its status, domain, priority and tags on one line under it, when it's planned and due on the next, the checklist as a progress bar and ticks, the notes drawn from their Markdown, and the latest comment. Changes say what they did with the task's mark and colour, and errors are in red with what to try next. Agents, pipes and scripts get the plain text they always have; `--color auto|always|never`, `NO_COLOR` and `FORCE_COLOR` choose otherwise.

### Changed

- **The Done button on a done task opens a menu** (Reopen, In progress, Waiting; for a repeating task, Not done this time) rather than quietly taking “done” back on a click. X still does.

## 0.7.0 (2026-11-26)

### New

- The sidebar says which version of Taxa you're using, such as "Taxa 0.6.0"; hover over it for the exact build.
- **Signing in with Google.** A server can have people sign in, with Google or any OpenID Connect provider, instead of everyone being one person. Anyone Taxa knows by email can, once the provider vouches for it; `TAXA_PEOPLE` gives people their emails, and someone already in Taxa by that name becomes them, tasks and all. A sign-in lasts until it's unused for 30 days, or **Sign out** at the foot of the sidebar. The CLI and agents keep their API keys. `docs/sign-in.md` says how to set it up, on NixOS (`services.taxa.signIn`) or with environment variables anywhere else.

## 0.6.0 (2026-11-26)

### New

- **Deadlines**, in the sidebar: every task with a due date, soonest first, under Overdue, Today, This week, Next week and each month, each saying how long it has. The sidebar counts those overdue or due within the week, in red when any are overdue. `G D` goes there; in the CLI, `taxa list --due`.
- Below Today, **Deadlines coming up**: what's overdue or due within the week and not yet planned for today, with + Today on each.
- **Filing** a task out of the Inbox is now its own step, once it's sorted out: the **File** button on its row or page, `V`, or "File it" in the row's menu. `V` again, or "Back to the Inbox", puts it back. In the CLI: `taxa file H-7`, `taxa edit --inbox` and `--filed`.

- A big green **Mark done** button at the top of a task's page, with a little celebration; `X` does it from the keyboard there too, as in lists. On a repeating task it says "Done this time".

### Changed

- **The Inbox** is for jotting things down to sort out later. Every task now goes in a domain from the start, with that domain's ref (`H-7`, no more `IN-7`), and waits in your Inbox until you file it. A task added for today, soon or someday, in a domain's list, or while planning is filed straight away. Inbox tasks are seen only by you, and stay out of their domain's list until filed. Your Inbox tasks have moved into your oldest domain, still in the Inbox; their old `IN-` refs still find them.
- **Energy** is gone for now: no Energy on a task's page, no "Low energy" suggestions when planning, and no `--energy` in the CLI. Any energy already set is kept, unseen, in case it comes back.
- With only one domain, there's no choosing it: no domain picker when capturing, on a task's page, in the row menu or when adding a follow-on. "Inbox" is no longer offered as a place to move a task to.

- **Might want attention**, below Today, leaves deadlines to the new box above it.
- With only one domain, the sidebar has no Domains section or "New domain": just **All tasks**, going to that domain's list. A second domain (`taxa add-domain`) brings the section back.

### Fixed

- "Due today" on a task's row is a darker amber, easier to read.
- The favicon and home-screen icon show on the live site: the built web app was missing them.

## 0.5.0 (2026-11-25)

### New

- Checklist items can be put in order: drag one by its grip, or pick it up with the keyboard. In the CLI, `taxa move-item`.

### Changed

- Undoing adding a task takes it back completely: it no longer lands in the Bin.
- Undoing making a checklist item a task takes that task back too, unless it's been changed since.
- A checklist item's "make it a task" button has a follow-on arrow instead of the open-link icon.

## 0.4.0 (2026-11-25)

### New

- **Checklists.** A task can hold a checklist of steps to tick off, for
  work whose parts you know up front: accounts to move, passwords to
  change. On a task's page, **Add a checklist**, then type items (Enter
  adds each) or paste a list. Lists show how far through it is, such as
  "3/8", and once every item's ticked, the page offers to mark the task
  done. A repeating task's ticks come off each time it comes round.
- **Make an item a task.** An item that grows into work of its own can
  become a task, following on from the first; the item stays, and is
  ticked when that task is done.
- **Checklists in the CLI:** `taxa add --item`, `taxa checklist`,
  `taxa check` and `uncheck` (by number or text), `taxa add-item`,
  `edit-item`, `remove-item` and `item-to-task`. Search finds tasks by
  their checklist items too.
- **A logo.** Taxa's mark is a specimen tag, ticked, hanging on its string,
  in moss green. It's the favicon in your browser's tabs, the icon when you
  add Taxa to a phone's home screen, and beside the name in the sidebar.

## 0.3.0 (2026-11-25)

### Changed

- **The timeline shows what matters.** A task's timeline shows when it was
  made, started, finished, moved or set to repeat, and its comments. Other
  changes (notes, title, dates, priority, tags, a repeating task done or
  skipped) are hidden until you click **Show all changes** at the top of
  the timeline.
- **No undo button on the timeline.** Undo is ⌘Z, for what you've just
  done. A notes change in the timeline instead shows the notes before it,
  with **Restore these notes**.
- **Your agents' comments are yours.** You can edit or delete comments
  written by your agents as well as your own. An agent can still change
  only its own.
- **Enter posts a comment**, as in a chat; Shift+Enter starts a new line.
  Editing a comment, Enter saves it. (It was ⌘Enter, which still works.)
- **Show finished.** The section under each list that held done tasks now
  holds cancelled ones too, as "N finished". Cancelled tasks are struck
  through and say "Cancelled".

## 0.2.0 (2026-11-25)

### New

- **Repeating tasks.** Set how a task repeats from its page (Every day,
  Every weekday, Every Friday, Monthly on the 9th, or typed, such as "every
  2 weeks on friday" or "3 days after done"), or with `--repeat` in the CLI.
  A repeating task keeps one ref. Ticking it off does it this time and moves
  it on to its next date; unticking or ⌘Z takes that back. "Skip this time"
  is in its status menu, `taxa skip` in the CLI, and taking it out of
  today's plan skips today's. Its page shows a history of recent days.
- **Missed days.** A repeating task either skips days that go by undone
  (the default for daily ones), recording them as missed when it's next
  changed and moving on to today, or carries them over until it's done.
  Choose in its Repeat menu, or with `--missed skip|carry-over`.
- **Comments.** Add comments to a task, from the web app or
  `taxa comment`, to record what's happened; agents report their work this
  way. They appear in the task's timeline, and can be edited, deleted and
  restored. ⌘Z undoes changes to them.
- **Search finds tasks by their comments.**
- **Quick capture** on Today, Plan today, Soon and Someday adds a task for
  then.
- **Deleting a domain:** `taxa delete-domain H`, once it has no tasks, the
  Bin included. Its tasks' old refs still find them.

### Changed

- **Time zone.** Your time zone follows the browser or the CLI you're using,
  so "today" is right wherever you are.

## 0.1.0 (2026-11-24)

The first release: tasks in domains and the Inbox; Today, Soon, Someday and
In progress; planning today; sessions; notes in Markdown with a formatting
editor; tags; follow-ons; keyboard shortcuts and the command menu; undo,
redo and the Bin; the `taxa` CLI; agents with their own API keys; and the
NixOS module for running the server.
