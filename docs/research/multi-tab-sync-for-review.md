# Taxa: syncing from several tabs (copy for review)

8 December 2026. This file stands alone: background, the proposed design, a model used to check it, then the current code it would change. File paths are only for reference.

## Background

**The app.** Taxa is a self-hosted task manager for one main person, with support for shared domains (groups of tasks several people can see). That person uses the web app in a handful of desktop tabs and as an installed iPhone app. AI agents change tasks at the same time, through a command line tool and an HTTP API. Those don't use the browser database.

**The stack.** TypeScript throughout: React and IndexedDB (through the `idb` library) in the browser, with a service worker that serves the app offline; Node and Postgres on the server.

**What works offline.** The app opens from a copy of the person's records on the device. Most changes can be made offline, show at once, and are sent later.

**The server:**

- A change is a named operation on one record (for example `UPDATE` or `STATUS` on a task) with a request and an id chosen by the device. It runs in one Postgres transaction, which may also change other records as effects.
- The id is claimed in that same transaction. A repeat of a change that succeeded gets the first reply. Today a refusal rolls the claim back, so the same id can be tried again.
- Each transaction appends a row per changed record to a change log, under a lock held until commit, so log numbers are committed in order.
- The **feed** takes a position and returns each record changed since, once, as it is now, or as gone, plus a new position. A page covers up to 1,000 log rows; the last page's position is the end of the log.
- A **full copy** is read in pages of 500 records. The device keeps the first page's position and reads the feed from there.
- A live connection (server-sent events) only says that something changed. It carries no data.
- Two edits to the same text are merged on the server. Undo is an operation too: it names the version or the change id to undo, and the server works out what that does.

**Records** have a version that goes up by one with each change. The copy never replaces a record with an older version of it, but it keeps no trace of a removed record.

**How it got here.** This is the fifth draft. The first two had one tab own syncing through a browser lock. Reviews of them found two bugs where one tab's late write lost records another had saved. Both came from writing an old feed position over a newer one, and both are fixed by the position check in commit `8929168`. The same bug in saving replies is known and not fixed:

1. Tab A sends a rename. The server applies it, but the reply is slow.
2. The task is then removed for good, and the feed says it's gone.
3. Tab B reads the feed, drops the task and saves the new position.
4. A's reply arrives. The device has no such task, so the version check passes and the task is written back, at a position past its removal.

**What has been checked.** The bugs were reproduced with in-memory storage. Nothing about several tabs has been tested on real IndexedDB with two pages, or on an iPhone. The table of cases in the design was traced by reading the code. Part of the protocol was also explored with the model below.

## The design

### Summary

Every visible tab syncs for itself. What keeps tabs from harming each other is checked inside database transactions and on the server.

What changes from today:

1. **A change finishes through the feed.** The server's reply says where the change sits in the server's log. The reply never writes to the device's copy. The change stops being applied on screen once the copy has read that far.
2. **A tab never uses a feed answer while it has an unanswered change.** It sends first, then reads again.
3. **The copy is saved only when it is whole:** after the last page of a catch-up, in one write.
4. **A tab that loses a save reloads the copy.** It never carries on with what it had in memory.
5. **Changes are sent in the order they were made**, whichever tab made them.
6. **Hidden tabs let go.** Coming back into view opens a new live connection and catches up.
7. **Tabs tell each other to look again**, and check for themselves every 15 seconds while visible.
8. **Restoring a backup gives the server's log a new id**, so every device notices.

Refusals, Try again and Discard stay as they are today.

This is a design. Only the parts marked "built" exist.

### The parts

One IndexedDB database per person holds:

- **The copy** (`records`): everything the person can see, as the server last sent it.
- **The position** (`meta`): which server log the copy follows (`feedId`), how far it has read (the cursor), and a number that goes up with every write to the copy.
- **The queue** (`outbox`): changes made on this device, each a row with its own id.

The **feed** is the server's log of changes, read from a position onwards. Each page gives the records that changed, as they are now. The screen shows the copy with unfinished changes applied on top, in order.

### The model for concurrent work

**The server decides.** Every change, from any tab, device, agent or person, is applied by the server one at a time. Each takes effect at one place in the server's log, and that order is the only order there is. Clocks never order anything.

**Each change is all or nothing**, and applied at most once, however often it's sent.

**A device shows the server's state at some place in the log, plus its own changes that the log hasn't yet reached.** The saved copy only ever moves forward, and is always exactly the server's state at its position. Each of the device's own changes is shown once: from the queue until the copy includes it, then from the copy.

**A device's changes reach the server in the order they were made.**

**When two changes touch the same thing, the one that arrives later wins**, by each field's rule:

| What                                             | Rule                                                                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| A single value (title, a date, priority, status) | The later arrival replaces the earlier                                                                                    |
| Notes and comment text                           | Merged by paragraph from what the writer started with; where both changed the same paragraph, the later arrival's is kept |
| Adding to notes                                  | Always kept                                                                                                               |
| Tags, checklist items, the order of a day's plan | Each tag, item or move is its own change, so both are kept                                                                |
| A repeating task ticked twice in the app         | The second is refused: that day is already done                                                                           |
| An edit to something purged or out of sight      | Refused, and set aside with what was written                                                                              |
| An undo of something changed since               | Refused, saying who changed it                                                                                            |

**Nothing a person wrote is lost.** A replaced value stays in the record's history. The order of a day's plan has no history.

**What this model doesn't do:**

- It isn't "last made wins". An edit made on Monday and sent on Friday replaces one made and sent on Wednesday.
- A replaced value is pointed out only when it was someone else's. Your own, from another device, isn't yet; that's planned below.
- Changes made together, to several tasks, are separate changes.
- Undoing "made a task" removes it even if someone else has changed it since. That's to be refused; see below.
- An agent that finishes a repeating task without naming a date does the next occurrence if someone has already done this one. Agents can guard against it with `If-Match`.

This is the model Replicache and Linear use: one order kept by the server, with each device showing its own pending changes on top.

### The copy is saved only when whole

A page gives each record as it is now, which can be newer than the page's own position. So a copy saved part-way through several pages can already hold what a later page is about to report.

- **A catch-up is built in memory**: every page, any domain just joined, and, for a whole new copy, the feed read on from it to the end.
- **It is shown and saved once**, at the position the last page gave, which is the end of the server's log at that moment.
- **So the saved copy is always the server's state at its position**, no more and no less. A tab that opens at any moment starts from a copy like that.
- If the tab closes part-way, nothing was saved and the next tab starts from the old position.

Today pages are saved as they arrive, and joining a domain saves three times.

### How tabs share the database

IndexedDB runs read-write transactions that share a store one at a time, across all tabs, and each happens completely or not at all ([W3C IndexedDB](https://w3c.github.io/IndexedDB/)). The danger is a tab acting on something it read earlier. So every write checks what it relies on, in its own transaction.

| Operation                                       | Stores                      | Goes ahead only if                                                                                                   | Otherwise                                                                                                                       |
| ----------------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Save the copy (a catch-up, or a whole new copy) | `records`, `meta`           | The position and the write number are what this tab last saw                                                         | Write nothing, reload the copy and the queue, read on from there                                                                |
| Add a change                                    | `outbox`                    | Always. Its place in the order is set here: after every row in the store                                             |                                                                                                                                 |
| Mark as possibly sent                           | `outbox`                    | The change is still there, and no earlier unanswered change to the same record, or one it relies on, is in the store | Don't send it. Read the queue and the write number again; never just drop the change from memory                                |
| Save a reply's position, or a refusal           | `outbox`                    | The change is still there                                                                                            | Write nothing                                                                                                                   |
| Take back (undo unsent)                         | `outbox`                    | Never marked, and nothing later depends on it (built)                                                                | Queue an undo instead                                                                                                           |
| Delete finished changes                         | `outbox`, `meta`            | The saved position has reached the change's place, in the same log                                                   | Leave them                                                                                                                      |
| Use a feed answer                               | `outbox`, `meta`, read-only | The write number is unchanged, and the queue holds no unanswered change that isn't set aside                         | Write number changed: reload the copy and the queue. An unanswered change: throw the answer away, send, and read the feed again |
| Read the queue                                  | `outbox`, `meta`            |                                                                                                                      | If the write number has changed, reload the copy in the same read                                                               |
| Open the app                                    | all three, read-only        |                                                                                                                      |                                                                                                                                 |

- **No write touches both the queue and the copy.** Keeping a new change never waits behind a large save.
- **After a successful save, the tab's memory and the device hold the same copy.** That's what the write number is for: two tabs can fetch different, equally valid contents for one position.
- **The queue is never read on its own.** A tab showing an older copy must not lose a finished change from its queue before it has the newer copy.
- **Removals by domain, and of a task's comments, are worked out inside the save**, from the stored rows. That covers records this build can't read.
- **A new change that relies on a record made by a queued change** is made again after a reload if that queued change has gone. The device's own rules then refuse it only if the record really isn't there.

Today the reply is a second way into the copy with no check, and a late reply can bring back a removed task. That's a known bug.

### The life of a change

1. **Made.** Checked by the server's rules, saved in the queue, shown at once.
2. **Marked** as possibly sent, before the request goes out. From here it's never deleted as though unsent.
3. **Sent.** Two tabs may send the same change. The server applies each id once and gives both the same reply.
4. **Answered.** The reply names the log (`feedId`) and the change's place in it: the last row it wrote there. That place never changes, however often the reply is asked for again. It's saved on the change's row. A change that changed nothing has no place, and its row is deleted at once.
5. **Finished**, when the copy has read to that place or past it. It's then no longer applied on top, because the copy includes it.
6. **Deleted** from the queue straight after a save that reaches it, or at the next opening.

Until a change is finished it's shown by the device's own rules, as it is offline today, including its effects on other records. That replaces `Settling`, and works in every tab and after a reload.

**A tab never shows or saves a feed answer while it has an unanswered change.** It sends before it reads. When the answer arrives it reads the queue again, because a change may have been made, and sent by another tab, while the answer was on its way. If the queue then holds an unanswered change, the answer is thrown away and the tab sends first. A change the server has applied was in the queue before it was sent, so this check always sees it. PowerSync has the same rule.

With this, no change is shown twice in ordinary syncing. The one exception is the first pass after a restored backup, described below. An earlier draft left another case open; a model of the protocol found it and confirmed this rule closes it.

#### Cases traced

| Case                                                         | What happens                                                                                                           |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Reply lost                                                   | The change stays marked and is sent again under the same id. The reply names the same place                            |
| Late reply for a task since removed                          | The reply only touches the queue. The copy is already past the change's place, so nothing is applied                   |
| The stored answer to a repeated request, older than the copy | It only names the change's place in the log. The copy is already past it, so nothing is applied                        |
| A change made while a feed answer is on its way              | The answer is thrown away if the change is still unanswered when it arrives                                            |
| The tab closes after saving the copy, before deleting rows   | The rows stay and no tab applies them. They go at the next save or opening                                             |
| Two tabs save at once                                        | One wins. The other reloads and reads on                                                                               |
| A tab still showing an older copy                            | It keeps applying the change, correctly, until it reads the queue, sees the write number has changed, and reloads both |
| Far behind, several pages to read                            | Nothing is shown or saved until the last page                                                                          |
| A whole new copy                                             | Fetched, then the feed read on to the end, then saved once. Answered changes at or before its position are finished    |
| Undo after sending                                           | An undo naming the change's id is queued. The server finds the version from the id, as now                             |
| A comment on a new, unfinished task                          | Sent after the task. Sending never waits for the feed                                                                  |
| A change sent directly, not queued                           | Its reply is held in the tab's memory until the copy reaches its place                                                 |

### Refusals, Try again and Discard

Unchanged from today.

- **A refused change is set aside** under "Couldn't be sent", with the reason and the writing kept, in every tab.
- **Try again** sends it under the same id.
- **Discard** stops trying. If a copy of the request is still on its way, it can still apply. That's rare, shows in the record's history, and can be undone. The app shouldn't promise more.
- **How long the server keeps ids:** at least as long as a device may hold an unsent change. Today they're kept for good, except those of purged tasks, where a late repeat is refused because the task is gone.

### What a tab does, and when

| Event                                                       | What the tab does                                                                                                                     |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Opens                                                       | Listens for messages, reads the database, shows it, then syncs if visible                                                             |
| Becomes visible, or is restored by the back button          | Opens a **new** live connection, reads the queue and the write number, sends, reads the feed, refreshes views that aren't in the copy |
| Becomes hidden                                              | Closes the live connection. Sends already under way finish. Nothing new starts: no feed read, no retries                              |
| Comes online, or a retry is due                             | Reads the queue, sends, reads the feed. Hidden tabs do nothing                                                                        |
| The live connection says something changed                  | The same                                                                                                                              |
| Hears "look again", or 15 seconds have passed while visible | Reads the queue and the write number. If either has changed, the same                                                                 |
| Writes to the queue or the copy                             | Sends "look again" to the other tabs                                                                                                  |

- **"Look again" is only a hint**, on a BroadcastChannel. A tab closed just after a change may never send it, which is why visible tabs also check every 15 seconds.
- **A new connection on return** matters most on the iPhone, where one left open in the background is reported to come back dead with no error.
- **The iPhone's installed app and Safari keep separate databases.** Each is its own device as far as this design goes.

### Restoring a backup

Rolling back a release restores the database dumped before the upgrade (`docs/releasing.md`). The log's id comes back with it. If the log then grows past where a device had read, the device would carry on without noticing, missing changes and keeping records that no longer exist.

- **Restoring gives the log a new id before the server starts.** This is a script, not a step to remember.
- **A device then finds its log can't go on**, and copies everything again. A message saying that the server was restored is put off.
- **Changes whose saved place names the old log are sent again** under the same id, and stay marked. If the restored server has the id, it gives its reply; if not, the change is applied afresh. For that one pass such a change can show twice.
- **Changes already finished and deleted from the queue are gone** if they were made after the backup. A restore loses what was confirmed since.
- **Every page of a whole new copy must name the same log**, or it starts again.

### Rules that must always hold

Each gets a named test before the code changes.

1. A change shown as made is saved in the queue, or was refused where the person could see. Saved means the transaction completed.
2. A change leaves the queue only when finished, taken back before it was ever marked, dropped with a notice because it no longer applies, discarded, or on signing out after the person was told how many are unsent.
3. A change marked as possibly sent is never deleted as though unsent, through crashes and restores alike.
4. The server applies an id at most once.
5. The saved copy is the server's state at its position: nothing missing, nothing removed still there. Every write to it checks the position and the write number. **Broken today by the late reply.**
6. Changes to one record are sent in the order their queueing transactions completed, and after any change they rely on. **Broken today when two tabs change one task at the same moment.**
7. A person's database only ever receives that person's records.
8. A visible tab with a working connection comes to show the server's state plus this device's unfinished changes, without a reload and without the person doing anything.
9. What's shown includes each change's effects once, apart from the first pass after a restored backup.

### Accounts and versions

- **Switching account:** sending already names the expected person. The feed and the whole copy should too, and be refused on a mismatch.
- **Signing out** counts unsent changes just before it goes. A change made in another window in that instant would be lost; one person can't do that by hand.
- **The release that makes these changes raises the database's layout version.** Older builds write replies into the copy and would delete rows this design keeps. A tab on an older build is told to close the database and reloads. If it can't, the new one waits and says "Close Taxa's other tabs to finish updating". The upgrade keeps every row.
- **The server's part ships first**, and isn't rolled back past it.
- **Queued changes carry a format number that nothing reads.** A tab that finds a newer one should leave that change alone and update.

### Knowing when sync is stuck

Put off, as it doesn't bear on concurrent work. The web app's log goes only to the browser console, so nothing can be seen from a phone. When it's built:

- **A small report to the server**, hourly and when something goes wrong: how many changes are unsent and how old the oldest is, how far behind the copy is, failed saves, how often a tab had to reload the copy, and whether the copy was found missing. It carries no task content.
- **A standing notice** when a change has been unsent for three days.
- **Copy unsent changes as text**, before anything drastic such as clearing the app's data.

### How others do it

| System                                                                                                                   | What it does                                                                                                         | What we take                                                                            |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [Replicache](https://doc.replicache.dev/concepts/how-it-works)                                                           | Named changes replayed over a copy. A change is dropped when a pull confirms it, with its effects in the same update | Finishing through the feed                                                              |
| [PowerSync](https://docs.powersync.com/architecture/consistency)                                                         | The copy moves only between whole, consistent points, and not while local changes are waiting to upload              | Saving the copy only when whole; never using a feed answer while a change is unanswered |
| [Linear](https://github.com/wzhudev/reverse-linear-sync-engine) (a third-party study)                                    | After the reply, a change waits for the log to reach the number it gave                                              | The change's place in the log                                                           |
| [Zero](https://zero.rocicorp.dev/docs/offline), from Replicache's authors                                                | Disconnects tabs hidden for five minutes. Leaves out offline writes as too costly for most apps                      | Letting hidden tabs go; keeping this small                                              |
| [Firestore](https://github.com/firebase/firebase-js-sdk/blob/main/packages/firestore/src/local/indexeddb_persistence.ts) | One primary tab, by a lease checked inside each protected write                                                      | Checks belong inside the transaction                                                    |

Where Taxa differs on purpose: one queue shared by all tabs, so a closed tab's changes are sent by any other; ids instead of a counter per tab, as agents use them too; and undo worked out by the server.

### Order of work

Built straight through and released once.

1. **Tests for the nine rules**, with a test server that behaves like the real one: current values, membership, paging, lost replies, stored answers to repeated requests.
2. **Server:** the change's place on replies; the feed and whole copy tied to the person; the restore script.
3. **Order:** set when a change is queued, checked when it's marked.
4. **One save per catch-up**, removals worked out from stored rows, and every page of a whole copy naming the same log.
5. **The write number**, and reading the queue with it.
6. **Finishing through the feed:** replies stop writing to the copy; the check before a feed answer is used; `Settling` goes.
7. **Tabs:** "look again" messages, the 15-second check, a new connection on return, hidden tabs letting go.
8. **The layout version rise**, with the message for a blocked upgrade. Rehearsed with the old and new builds in one browser.
9. **Release.**
10. **Rewrite the parts of `docs/offline.md`** that describe a leader tab.

Two changes to how devices' edits meet, separate from the tab work:

- **Refuse undoing "made a task"** when someone else has changed it since. Small, and can be done at any time.
- **Point out your own stale edits from another device**, as someone else's are now. Each device's database gets an id, sent with each change and kept in history. After the tab work.

Put off, as they don't bear on concurrent work: the report to the server, the stuck notice, copying unsent changes as text, the message after a restore, and the checks on the phone.

### Testing

- **A model of the protocol**, explored exhaustively within small bounds: one task, two tabs, up to two changes, an outside edit or removal, lost replies, a tab closing. It finds today's late-reply bug and finds nothing under these rules. The largest combination was cut off before it finished. It leaves out domains, whole new copies, restores and undo, which were traced in the code. It's kept with the research and run again when a rule changes.
- **Fixed sequences** for each rule and each traced case, stopping after every completed write as well as at the end, then opening a fresh tab to see what was saved.
- **Random sequences from a seed**, with two to four tabs, a test server that can lose or delay replies and restore a backup, and tabs that hide, close and go offline. The rules are checked after every write.
- **Two real pages on a real IndexedDB:** a refused save writes nothing, two pages' writes don't interleave, a blocked upgrade is seen, and a change made offline in one window shows in the other.
- **Old and new builds in one browser**, before the release: hold an old reply, upgrade, wake the old tab offline, and look at the queue from a fresh tab.
- **A restore**, on a test server: restore, new log id, reconnect a device holding marked and answered changes.

### Still to find out

- [ ] Can two devices finishing the same session item do two occurrences of a repeating task? Not traced; needs one test.
- [ ] How long do loading and saving a whole copy take on the desktop? A tab that loses a save now reloads.
- [ ] How many ids and log rows does the server hold, and how fast do they grow?
- [ ] Put off, iPhone app: after ten minutes in the background, does a change made elsewhere appear on return, and does a second one made later also arrive?
- [ ] Put off, iPhone app: does it get persistent storage? Does a change queued offline survive the app being killed? How long does a whole copy take there?

Building can start now. The desktop timing and the test with two real pages come before the release. Nothing in the model for concurrent work rests on the phone checks.

### Already decided

1. What matters most is a sensible model for concurrent work: no interleaving of tabs and devices should leave the app inconsistent or lose data. Losing an offline edit in a rare edge case is acceptable.
2. Discard means "stop trying", and a refusal isn't made final on the server.
3. A restore loses changes confirmed since the backup. Restoring gives the log a new id.
4. The release makes tabs on the old build reload, and can ask for other tabs to be closed.
5. A feed answer isn't used while a change is unanswered. This replaces accepting a rare double display.
6. Signing out gets no "closing" state.
7. Your own stale edits from another device are to be pointed out, after the tab work.
8. Undoing "made a task" is to be refused when someone else has changed it since.
9. It's all built, then released once, with no interim fix. Phone checks and reporting are put off.

### Decided against

| Idea                                                     | Why                                                                                                                                                                                                                          | What would reopen it                                                 |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| An owner tab, with or without forced takeover            | Doesn't remove the need for checks, and adds ways for all syncing to stop                                                                                                                                                    | Duplicate work between visible windows causing a problem you can see |
| A SharedWorker or service worker that syncs              | Another runtime to support; a service worker is stopped when idle                                                                                                                                                            | Moving to storage that allows only one writer                        |
| An interim fix to the late reply before the rest         | Comparing positions doesn't work: a repeated request gets a stored answer older than the copy. The right check needs the change's place on the reply, which is this design                                                   | Never                                                                |
| The reply carrying every affected record                 | Replies would still write to the copy outside the feed's order                                                                                                                                                               | Finishing through the feed proving too slow on screen                |
| Making a refusal final for its id                        | Needs a second server transaction, a different rule for agents, new ids threaded through dependent changes and queued undos, and one winner between tabs. It closes only a request still on its way at the moment of Discard | A discarded change being seen to apply                               |
| Carrying on when another tab has saved the same position | Two tabs can hold different contents for one position, and removals worked out from memory then miss records on the device                                                                                                   | Reloads proving slow. Then a smaller reload, not skipping it         |
| Keeping replies on the queue for a day                   | Nothing needs them once the copy has reached the change                                                                                                                                                                      | Undo labels in other tabs being wanted                               |
| A "closing" state when signing out                       | Guards against signing out and editing in another window in the same instant                                                                                                                                                 | Shared devices                                                       |
| Sends refused unless they name the current log           | Sending to a restored server is what recovers a change whose reply was lost                                                                                                                                                  | A restore being seen to cause harm that way                          |
| Renaming a tag offline                                   | A new feature, not needed for safe syncing                                                                                                                                                                                   | Wanting it                                                           |

## The model used to check it

A script that explores every interleaving of two tabs sharing one database, and a server, within bounds. `today` is the current code's rules; `draft` is this design's. `recheck` is the rule that a feed answer isn't used while a change is unanswered.

| Rules                     | Bounds                                                                      | States                  | Result                                              |
| ------------------------- | --------------------------------------------------------------------------- | ----------------------- | --------------------------------------------------- |
| Today                     | 1 change, 1 removal, 1 lost reply, 1 sync per tab                           | 2,285, all explored     | Lasting wrong copy; shown twice; own change missing |
| Today                     | 2 changes, 1 removal, 1 loss, 1 take-back, 2 syncs                          | 457,639, all explored   | The same, and changes applied out of order          |
| Draft without `recheck`   | 1 change, 1 removal, 1 loss, 1 sync                                         | 3,756, all explored     | Shown twice                                         |
| Draft saving page by page | 1 change, 1 removal, 1 edit, 1 loss, 2 syncs, pages of one row              | 243,705, all explored   | Saved copy wrong for its position; shown twice      |
| Draft                     | 1 change, 1 removal, 1 loss, 1 close, 2 syncs                               | 127,571, all explored   | No faults                                           |
| Draft                     | 2 changes, 1 removal, 1 loss, 2 syncs                                       | 451,678, all explored   | No faults                                           |
| Draft                     | 2 changes, 1 removal, 1 loss, 1 close, 1 sync                               | 295,031, all explored   | No faults                                           |
| Draft                     | 2 changes, 1 edit, 2 losses, 1 take-back, 2 syncs, pages of one row         | 1,423,401, all explored | No faults                                           |
| Draft                     | 2 changes, removal, edit, loss, close, take-back, 2 syncs, pages of one row | Stopped at 2,500,000    | None found, **not complete**                        |

**Left out:** more than one record, effects on other records, domains, whole new copies, restored backups, queued undo, Try again and Discard, refusals other than "the task is gone", changes sent without queueing, and more than two tabs.

**Simplified:**

- The check before a feed answer is used, and the save after it, are one step. In the design they are two transactions.
- A new change reaches the tab's memory and the database in one step. So does a reply.
- Sending a request and the server applying it are one step, so no request reaches the server after its tab has closed or given up on it.

```js
// A small model of one device (two tabs sharing one database) syncing one record with a server,
// explored exhaustively within bounds. Rules: today (8929168) | fix (today + late-reply fix) | draft (fourth draft).
// Usage: node model.mjs <today|fix|draft> '<json bounds>'
import { createHash } from "node:crypto"
const [, , RULES = "today", cfgArg = "{}"] = process.argv
const cfg = {
  ops: 1,
  rm: 1,
  edit: 0,
  loss: 1,
  close: 0,
  tb: 0,
  pulls: 2,
  page: 99,
  max: 3e6,
  perPage: false,
  recheck: true,
  ...JSON.parse(cfgArg)
}
const DRAFT = RULES === "draft"
const FIX = RULES === "fix"
const clone = (o) => JSON.parse(JSON.stringify(o))
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const T0 = { ver: 1, val: [] }
const freshTab = () => ({
  ph: "idle",
  ready: true,
  T: clone(T0),
  cursor: 0,
  kept: 0,
  wn: 0,
  q: [],
  cur: null,
  infl: null,
  scratch: null,
  behind: false,
  pulls: cfg.pulls
})
const init = {
  srv: { T: clone(T0), gone: false, log: [], applied: {}, hist: [clone(T0)] },
  disk: { T: clone(T0), cursor: 0, wn: 0, rows: [] },
  tabs: [freshTab(), freshTab()],
  b: { ops: cfg.ops, rm: cfg.rm, edit: cfg.edit, loss: cfg.loss, close: cfg.close, tb: cfg.tb },
  made: [],
  clock: 1,
  order: false
}
const srvCur = (s) => (s.srv.gone ? null : s.srv.T)
const bySeq = (rows) => [...rows].sort((a, b) => a.seq - b.seq)
const sendable = (t) => bySeq(t.q).find((r) => !r.parked && (!DRAFT || r.pos == null))
const shown = (t) => {
  if (!t.ready || t.T == null) return null
  const ids = bySeq(t.q)
    .filter((r) => !r.parked && !(DRAFT && r.pos != null && r.pos <= t.cursor))
    .map((r) => r.id)
  return { ver: t.T.ver, val: t.T.val.concat(ids) }
}
const feedResp = (s, since) => {
  const rows = s.srv.log.length - since
  if (rows <= 0) return { recs: [], cursor: s.srv.log.length, more: false }
  const take = Math.min(rows, cfg.page)
  const more = rows > take
  return { recs: [s.srv.gone ? { gone: true } : clone(s.srv.T)], cursor: more ? since + take : s.srv.log.length, more }
}
const applyOp = (s, id) => {
  const a = s.srv.applied[id]
  if (a) return { ok: true, pos: a.pos, rec: { ver: a.ver, val: a.val } }
  if (s.srv.gone) return { ok: false }
  const mine = s.made.findIndex((m) => m.id === id)
  if (s.made.some((m, i) => i > mine && s.srv.applied[m.id])) s.order = true
  s.srv.T = { ver: s.srv.T.ver + 1, val: s.srv.T.val.concat(id) }
  s.srv.log.push(id)
  s.srv.applied[id] = { pos: s.srv.log.length, ver: s.srv.T.ver, val: s.srv.T.val }
  s.srv.hist.push(clone(s.srv.T))
  return { ok: true, pos: s.srv.log.length, rec: clone(s.srv.T) }
}
const put = (held, rec) => (held == null || held.ver <= rec.ver ? rec : held)
const applyRecs = (held, recs) => {
  let T = held
  for (const r of recs) T = r.gone ? null : put(T, r)
  return T
}

const enabled = (s) => {
  const out = []
  s.tabs.forEach((t, i) => {
    if (t.dead) return
    if (t.ph === "idle") {
      if (t.pulls > 0) out.push([i, "pull"])
    } else if (t.ph === "reply" || t.ph === "feedR") {
      out.push([i, "deliver"])
      if (s.b.loss > 0) out.push([i, "lose"])
    } else out.push([i, "step"])
    if (t.ready && s.b.ops > 0 && shown(t) != null) out.push([i, "make"])
    if (s.b.tb > 0)
      for (const r of t.q) {
        const m = s.made.find((x) => x.id === r.id)
        const d = s.disk.rows.find((x) => x.id === r.id)
        if (
          m.tab === i &&
          !r.parked &&
          t.cur !== r.id &&
          !t.q.some((x) => x.seq > r.seq) &&
          d &&
          !d.marked &&
          !s.disk.rows.some((x) => x.seq > d.seq)
        )
          out.push([i, "tb", r.id])
      }
    if (s.b.close > 0) out.push([i, "close"])
  })
  if (!s.srv.gone && s.b.rm > 0) out.push(["x", "rm"])
  if (!s.srv.gone && s.b.edit > 0) out.push(["x", "edit"])
  return out
}
const reloadAll = (s, t) => {
  t.T = clone(s.disk.T)
  t.cursor = t.kept = s.disk.cursor
  t.wn = s.disk.wn
  t.q = clone(s.disk.rows)
  t.ready = true
  t.behind = false
  t.scratch = null
}
const perform = (s, [i, kind, arg]) => {
  if (i === "x") {
    if (kind === "rm") {
      s.srv.gone = true
      s.b.rm--
      s.srv.log.push(null)
      s.srv.hist.push(null)
    } else {
      s.srv.T = { ver: s.srv.T.ver + 1, val: s.srv.T.val.concat("e") }
      s.b.edit--
      s.srv.log.push(null)
      s.srv.hist.push(clone(s.srv.T))
    }
    return
  }
  const t = s.tabs[i],
    disk = s.disk
  if (kind === "pull") {
    t.pulls--
    t.ph = DRAFT ? "load" : t.behind || !t.ready ? "loadCopy" : "load"
    return
  }
  if (kind === "make") {
    const id = "x" + s.made.length
    const seq = DRAFT ? Math.max(0, ...disk.rows.map((r) => r.seq)) + 1 : s.clock++
    const row = { id, seq, marked: false, pos: null, parked: false }
    t.q.push(clone(row))
    disk.rows.push(row)
    s.made.push({ id, tab: i, tb: false })
    s.b.ops--
    return
  }
  if (kind === "tb") {
    disk.rows = disk.rows.filter((r) => r.id !== arg)
    t.q = t.q.filter((r) => r.id !== arg)
    s.made.find((m) => m.id === arg).tb = true
    s.b.tb--
    return
  }
  if (kind === "close") {
    s.tabs[i] = { ...freshTab(), ready: false, T: null, wn: -1, pulls: t.pulls, ph: DRAFT ? "load" : "loadCopy" }
    s.b.close--
    return
  }
  if (kind === "lose") {
    t.infl = null
    t.cur = null
    t.scratch = null
    t.ph = "idle"
    s.b.loss--
    return
  }
  if (kind === "step") {
    if (t.ph === "loadCopy") {
      t.T = clone(disk.T)
      t.cursor = t.kept = disk.cursor
      t.behind = false
      t.ready = true
      t.ph = "load"
      return
    }
    if (t.ph === "load") {
      if (DRAFT) {
        if (disk.wn !== t.wn) reloadAll(s, t)
        else t.q = clone(disk.rows)
      } else t.q = clone(disk.rows)
      t.ph = "send"
      return
    }
    if (t.ph === "send") {
      const r = sendable(t)
      if (!r) {
        t.ph = "feed"
        return
      }
      const d = disk.rows.find((x) => x.id === r.id)
      if (!d) {
        if (DRAFT) t.ph = "load"
        else t.q = t.q.filter((x) => x.id !== r.id)
        return
      }
      if (DRAFT) {
        if (d.pos != null) {
          r.pos = d.pos
          return
        }
        if (d.parked) {
          r.parked = true
          return
        }
        if (disk.rows.some((x) => x.seq < d.seq && !x.parked && x.pos == null)) {
          t.ph = "load"
          return
        }
      }
      d.marked = true
      r.marked = true
      t.cur = r.id
      t.ph = "post"
      return
    }
    if (t.ph === "post") {
      t.infl = applyOp(s, t.cur)
      t.ph = "reply"
      return
    }
    if (t.ph === "feed") {
      t.infl = feedResp(s, t.scratch ? t.scratch.cursor : t.cursor)
      t.ph = "feedR"
      return
    }
    if (t.ph === "clean") {
      disk.rows = disk.rows.filter((r) => !(r.pos != null && r.pos <= disk.cursor))
      t.q = t.q.filter((r) => !(r.pos != null && r.pos <= t.cursor))
      t.ph = "idle"
      return
    }
    throw new Error("step " + t.ph)
  }
  if (kind === "deliver" && t.ph === "reply") {
    const re = t.infl,
      id = t.cur
    t.infl = null
    t.cur = null
    t.ph = "send"
    const d = disk.rows.find((x) => x.id === id),
      r = t.q.find((x) => x.id === id)
    if (!re.ok) {
      if (r) r.parked = true
      if (d) d.parked = true
      return
    }
    if (DRAFT) {
      if (r) r.pos = re.pos
      if (d) d.pos = re.pos
      return
    }
    if (!FIX || re.pos > t.cursor) t.T = put(t.T, re.rec)
    t.q = t.q.filter((x) => x.id !== id)
    if (!FIX || re.pos > disk.cursor) disk.T = put(disk.T, re.rec)
    disk.rows = disk.rows.filter((x) => x.id !== id)
    return
  }
  if (kind === "deliver" && t.ph === "feedR") {
    const re = t.infl
    t.infl = null
    if (DRAFT && !cfg.perPage) {
      const sc = t.scratch ?? { T: clone(t.T), cursor: t.cursor }
      sc.T = applyRecs(sc.T, re.recs)
      sc.cursor = re.cursor
      t.scratch = sc
      if (re.more) {
        t.ph = "feed"
        return
      }
      t.scratch = null
      if (cfg.recheck) {
        if (disk.wn !== t.wn) {
          reloadAll(s, t)
          t.ph = "send"
          return
        }
        if (disk.rows.some((r) => !r.parked && r.pos == null)) {
          t.ph = "load"
          return
        }
        t.q = clone(disk.rows)
      }
      if (sc.cursor === t.cursor && eq(sc.T, t.T)) {
        t.ph = "clean"
        return
      }
      if (disk.cursor === t.cursor && disk.wn === t.wn) {
        disk.T = clone(sc.T)
        disk.cursor = sc.cursor
        disk.wn++
        t.T = sc.T
        t.cursor = t.kept = sc.cursor
        t.wn = disk.wn
        t.ph = "clean"
      } else {
        reloadAll(s, t)
        t.ph = "send"
      }
      return
    }
    // today: each page shown and saved as it arrives
    const moved = re.cursor !== t.cursor
    t.T = applyRecs(t.T, re.recs)
    t.cursor = re.cursor
    if (re.recs.length || moved) {
      const ok = DRAFT ? disk.cursor === t.kept && disk.wn === t.wn : disk.cursor === t.kept
      if (ok) {
        disk.T = applyRecs(disk.T, re.recs)
        disk.cursor = re.cursor
        t.kept = re.cursor
        if (DRAFT) {
          disk.wn++
          t.wn = disk.wn
        }
      } else if (DRAFT) {
        reloadAll(s, t)
        t.ph = "send"
        return
      } else {
        t.behind = true
        t.ph = "loadCopy"
        return
      }
    }
    t.ph = re.more ? "feed" : DRAFT ? "clean" : "idle"
    return
  }
  throw new Error("perform " + kind + " " + t.ph)
}

const settle = (s) => {
  const c = clone(s)
  c.b = { ops: 0, rm: 0, edit: 0, loss: 0, close: 0, tb: 0 }
  c.tabs[1].dead = true
  c.tabs[0] = { ...freshTab(), ready: false, T: null, wn: -1, pulls: 0, ph: DRAFT ? "load" : "loadCopy" }
  for (let round = 0; round < 6; round++) {
    const before = JSON.stringify([c.disk, c.srv])
    for (let n = 0; n < 200 && c.tabs[0].ph !== "idle"; n++)
      perform(
        c,
        enabled(c).find(([i, k]) => i === 0 && (k === "step" || k === "deliver"))
      )
    if (round > 0 && before === JSON.stringify([c.disk, c.srv])) break
    c.tabs[0].pulls = 1
    perform(c, [0, "pull"])
  }
  return c
}
const dups = (val) => val.find((v, i) => val.indexOf(v) !== i)
const checks = (s) => {
  const bad = []
  if (s.order) bad.push("ORDER: the server applied this device's changes out of the order they were made")
  if (DRAFT && !eq(s.disk.T, s.srv.hist[s.disk.cursor]))
    bad.push("SAVED COPY is not the server's state at its position")
  s.tabs.forEach((t, i) => {
    const sh = shown(t)
    if (!sh) return
    const d = dups(sh.val)
    if (d) {
      const r = t.q.find((x) => x.id === d)
      bad.push(`SHOWN TWICE in a tab (${r && r.pos != null ? "answered" : "unanswered"} change)`)
    }
    for (const m of s.made)
      if (m.tab === i && !m.tb && !sh.val.includes(m.id) && !t.q.some((r) => r.id === m.id && r.parked))
        bad.push("OWN CHANGE MISSING from the tab that made it")
  })
  const c = settle(s)
  if (!eq(c.disk.T, srvCur(c))) bad.push("LASTING: after everything settles, the saved copy differs from the server")
  if (c.disk.rows.some((r) => !r.parked)) bad.push("LASTING: a change stays in the queue for ever")
  if (s.made.some((m) => !m.tb && !c.srv.applied[m.id] && !c.disk.rows.some((r) => r.id === m.id && r.parked)))
    bad.push("LASTING: a change was lost (not applied, not set aside, not taken back)")
  if (!eq(shown(c.tabs[0]), srvCur(c)) && !c.disk.rows.some((r) => r.parked))
    bad.push("LASTING: a fresh tab shows something other than the server's state")
  return bad
}

const key = (s) => createHash("sha1").update(JSON.stringify(s)).digest("base64")
const seen = new Map([[key(init), null]])
let frontier = [init],
  transitions = 0,
  truncated = false
const found = new Map()
const trace = (k) => {
  const out = []
  for (let e = seen.get(k); e; e = seen.get(e[0])) out.unshift(e[1])
  return out
}
const name = ([i, kind, arg], s) =>
  i === "x"
    ? kind === "rm"
      ? "someone removes the task"
      : "someone edits the task"
    : `tab ${"AB"[i]}: ${kind}${kind === "step" || kind === "deliver" || kind === "lose" ? " " + s.tabs[i].ph : ""}${arg ? " " + arg : ""}`
for (const b of checks(init)) found.set(b, [])
while (frontier.length && !truncated) {
  const next = []
  for (const s of frontier) {
    const from = key(s)
    for (const a of enabled(s)) {
      const n = clone(s)
      perform(n, a)
      transitions++
      const k = key(n)
      if (seen.has(k)) continue
      seen.set(k, [from, name(a, s)])
      for (const b of checks(n)) if (!found.has(b)) found.set(b, trace(k))
      next.push(n)
      if (seen.size >= cfg.max) {
        truncated = true
        break
      }
    }
    if (truncated) break
  }
  frontier = next
}
console.log(`rules=${RULES} bounds=${JSON.stringify(cfg)}`)
console.log(
  `states=${seen.size} transitions=${transitions} ${truncated ? "TRUNCATED at max states: not exhaustive" : "exhaustive within bounds"}`
)
if (found.size === 0) console.log("no violations")
for (const [b, tr] of found) console.log(`\n* ${b}\n  shortest (${tr.length} steps): ${tr.join(" | ")}`)
```

## The code today

Excerpts at commit `8929168`, before any of this design. In the code an "operation" or "op" is a change, the "outbox" is the queue, an "answer" is the server's reply, "claimed" is marked as possibly sent, and "parked" is refused and set aside.

### A queued change (`web/store/outbox/queued-op.ts`)

```ts
/** A change made on this device, kept until the server's answered it (docs/offline.md, "The outbox"). */
export interface QueuedOp {
  /** Its place in the queue: first in, first sent. */
  seq: number
  /** A UUIDv7: sent again, the server answers as before and does nothing twice. */
  id: string
  format: number
  kind: KindName
  type: string
  /** The record's id, as the copy keeps it. */
  record: string
  /** As it'll be sent, saying what it means: see `ClientKind.said`. */
  request: unknown
  madeAt: Instant
  /** The record's version in the copy when it was made: what the person had seen. */
  seen: Version | undefined
  /** What it changed, applied here when it was made: for undoing it before the server's answered. */
  changes: Record<string, FieldChange>
  /** Text fields as the writer had them when they began, if they said: merged from rather than what the copy had. */
  base?: Record<string, string>
  /** What its record was called when it was made, `H-12 Fix the tap`, to name it if it's gone by the time it's refused. */
  named?: string
  /** What the activity log calls it. */
  activity: ActivityType | undefined
  /** For an undo of a change still queued: that change, to show what taking it back does. */
  undoes?: LoggedChange
  /** Records made by operations before it that it relies on: if one of those is refused, so is this. */
  needs: string[]
  /** The build that queued it. */
  madeBy: string
  /** Tries that the server failed: five, and it's parked. */
  attempts: number
  parked?: Parked
  /** Sending it's begun, here or in another tab: the server may have it, so it can't be taken back, only undone. */
  claimed?: true
}

/** Whether `later`, queued after `op`, changes the same record or relies on what `op` makes: `op` can't be taken back without it. */
export const dependsOn = (later: QueuedOp, op: QueuedOp): boolean =>
  later.seq > op.seq && !later.parked && (later.record === op.record || later.needs.includes(op.record))
```

### Device storage (`web/store/replica-storage.ts`)

```ts
const versionOf = (value: unknown): number => (value as { version?: number } | undefined)?.version ?? 0

/** Whether a record arriving may replace what's kept: not if what's kept is newer, written meanwhile by another tab. */
export const replaces = (arriving: StoredRecord, kept: StoredRecord | undefined): boolean =>
  kept === undefined || versionOf(kept.value) <= versionOf(arriving.value)

/** Whether two positions are the same: both nowhere, or the same feed read as far. */
export const samePosition = (a: Position | undefined, b: Position | undefined): boolean =>
  a?.feedId === b?.feedId && a?.cursor === b?.cursor

/** Changes that exist nowhere else are written to disk before they're taken as kept, not just to the browser's cache. */
const STRICT = { durability: "strict" } as const

/** The person's database; `reopen` closes it so the next call opens it afresh. */
export const idbStorage = (
  database: () => Promise<IDBPDatabase<LocalDb>>,
  reopen: () => void = () => undefined
): ReplicaStorage => retriedOnce(rawIdbStorage(database), reopen)

/** Where the copy kept has read to, if it's anywhere. */
const positionIn = async (
  meta: Pick<IDBPObjectStore<LocalDb, ["meta"], "meta">, "get">
): Promise<Position | undefined> => {
  const [feedId, cursor] = await Promise.all([meta.get(FEED_ID), meta.get(CURSOR)])
  return typeof feedId?.value === "string" && typeof cursor?.value === "number"
    ? { feedId: feedId.value, cursor: cursor.value }
    : undefined
}

/** A write left undone: another tab's moved the copy on since this one read it. */
const unwritten = async (tx: { done: Promise<void> }): Promise<false> => {
  await tx.done
  return false
}

const rawIdbStorage = (database: () => Promise<IDBPDatabase<LocalDb>>): ReplicaStorage => ({
  load: async () => {
    const db = await database()
    const tx = db.transaction(["records", "meta"], "readonly")
    const [records, feedId, cursor] = await Promise.all([
      tx.objectStore("records").getAll(),
      tx.objectStore("meta").get(FEED_ID),
      tx.objectStore("meta").get(CURSOR),
      tx.done
    ])
    if (typeof feedId?.value !== "string" || typeof cursor?.value !== "number") return undefined
    return { records, feedId: feedId.value, cursor: cursor.value }
  },
  position: async () => positionIn((await database()).transaction("meta").store),
  save: async ({ put, dropped, feedId, cursor }, from) => {
    const db = await database()
    const tx = db.transaction(["records", "meta"], "readwrite")
    const records = tx.objectStore("records")
    const meta = tx.objectStore("meta")
    // Checked before anything's written, in the same transaction, so no other tab's write can come between.
    if (!samePosition(await positionIn(meta), from)) return await unwritten(tx)
    const kept = await Promise.all(put.map((record) => records.get([record.kind, record.id])))
    await Promise.all([
      ...put.filter((record, index) => replaces(record, kept[index])).map((record) => records.put(record)),
      ...dropped.map(({ kind, id }) => records.delete([kind, id])),
      meta.put({ name: FEED_ID, value: feedId }),
      meta.put({ name: CURSOR, value: cursor }),
      tx.done
    ])
    return true
  },
  replace: async ({ records: all, feedId, cursor }, from) => {
    const db = await database()
    const tx = db.transaction(["records", "meta"], "readwrite")
    const records = tx.objectStore("records")
    const meta = tx.objectStore("meta")
    if (!samePosition(await positionIn(meta), from)) return await unwritten(tx)
    await records.clear()
    await Promise.all([
      ...all.map((record) => records.put(record)),
      meta.put({ name: FEED_ID, value: feedId }),
      meta.put({ name: CURSOR, value: cursor }),
      tx.done
    ])
    return true
  },
  queued: async () => (await (await database()).getAll("outbox")).sort((a, b) => a.seq - b.seq),
  queue: async (op) => {
    const tx = (await database()).transaction("outbox", "readwrite", STRICT)
    await Promise.all([tx.store.put(op), tx.done])
  },
  requeue: async (op) => {
    const tx = (await database()).transaction("outbox", "readwrite", STRICT)
    const kept = await tx.store.get(op.id)
    // Claimed by a tab sending it stays claimed.
    if (kept) await tx.store.put(kept.claimed ? { ...op, claimed: true } : op)
    await tx.done
    return kept !== undefined
  },
  has: async (id) => (await (await database()).getKey("outbox", id)) !== undefined,
  claim: async (id) => {
    const tx = (await database()).transaction("outbox", "readwrite", STRICT)
    const kept = await tx.store.get(id)
    if (kept) await tx.store.put({ ...kept, claimed: true })
    await tx.done
    return kept !== undefined
  },
  takeBack: async (op) => {
    const tx = (await database()).transaction("outbox", "readwrite", STRICT)
    const all = await tx.store.getAll()
    const kept = all.find(({ id }) => id === op.id)
    const can = kept !== undefined && !kept.claimed && !all.some((later) => dependsOn(later, kept))
    if (can) await tx.store.delete(op.id)
    await tx.done
    return can
  },
  answered: async (id, record) => {
    const db = await database()
    const tx = db.transaction(["records", "outbox"], "readwrite", STRICT)
    const kept = record ? await tx.objectStore("records").get([record.kind, record.id]) : undefined
    await Promise.all([
      ...(record && replaces(record, kept) ? [tx.objectStore("records").put(record)] : []),
      tx.objectStore("outbox").delete(id),
      tx.done
    ])
  }
})
```

### Sending the queue (`web/store/outbox/outbox.ts`)

```ts
/**
   * The queue as it's kept on the device, which other tabs share: what they
   * queued is taken in, and what they've sent or taken back is let go. Read
   * as the page starts, and before each catch-up.
   */
  async load(): Promise<void> {
    const storage = await this.#storage()
    if (storage === NO_STORAGE) return
    let kept: QueuedOp[]
    try {
      kept = await storage.queued()
    } catch (error) {
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't read the changes kept on this device", {
        error: String(error)
      })
      return
    }
    const stored = new Map(kept.filter(({ id }) => !this.#gone.has(id)).map((op) => [op.id, op]))
    // Being added or sent here, they're this tab's to settle.
    const ours = this.#queue.filter(({ id }) => this.#adding.has(id) || this.#sending === id)
    for (const op of this.#queue)
      if (!stored.has(op.id) && !ours.includes(op))
        this.#settle(op.id, (waiting) => waiting.reject(new Error("sent or taken back in another tab")))
    for (const op of ours) stored.set(op.id, op)
    // Parked in another tab: whoever waits here is told.
    for (const op of stored.values())
      if (op.parked)
        this.#settle(op.id, (waiting) => waiting.reject(new ParkedError(op.parked?.type, op.parked?.message ?? "")))
    const next = [...stored.values()].sort((a, b) => a.seq - b.seq)
    if (sameQueue(next, this.#queue)) return
    this.#queue = next
    this.#seq = Math.max(this.#seq, ...next.map(({ seq }) => seq))
    this.#host.changed()
  }

  // ...

  /** Queues a change, after any it relies on that are queued; kept on the device before it's sent. */
  async add(op: Omit<QueuedOp, "seq" | "needs">): Promise<QueuedOp> {
    const made = new Set(this.#queue.filter(({ type, kind }) => this.#creates(kind, type)).map(({ record }) => record))
    const needs = [...new Set([op.record, ...namedIn(op.request)])].filter((id) => made.has(id))
    const queued: QueuedOp = { ...op, seq: this.#nextSeq(), needs }
    this.#queue = [...this.#queue, queued]
    this.#adding.add(queued.id)
    this.#host.changed()
    try {
      await (await this.#storage()).queue(queued)
    } catch (error) {
      // Not kept, so not made: it'd be lost with the page, while it looked safe.
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't keep a change on this device", { error: String(error) })
      this.#queue = this.#queue.filter(({ id }) => id !== queued.id)
      this.#host.changed()
      throw error
    } finally {
      this.#adding.delete(queued.id)
    }
    return queued
  }

  /**
   * The next place in the queue: from the clock, in microseconds, so places
   * from two tabs interleave by when they were made, and still each one on
   * from the last here if the clock's gone back.
   */
  #nextSeq(): number {
    this.#seq = Math.max(Date.now() * 1000, this.#seq + 1)
    return this.#seq
  }

  // ...

  /**
   * Sends what's queued, one at a time, till it's all answered or the server
   * can't be reached; true if nothing's left to send but what's parked.
   */
  async send(): Promise<boolean> {
    for (;;) {
      const op = this.#queue.find(({ parked }) => !parked)
      if (!op) return this.#drained()
      if (this.#stopped) return false
      if (!(await this.#sendOne(op))) return false
    }
  }

  #drained(): boolean {
    this.#retryMs = FIRST_RETRY_MS
    if (this.#sentAfterAway > 0) this.#host.notice(`${counted(this.#sentAfterAway)} sent`)
    this.#sentAfterAway = 0
    this.#away = false
    return true
  }

  /** Whether to go on to the next. */
  async #sendOne(op: QueuedOp): Promise<boolean> {
    const kind = queuedKind(op.kind)
    // Another tab may have sent it, or taken it back, since it was read; claimed, it can't be taken back now.
    const claimed = await this.#claimed(op.id)
    // Not marked as perhaps sent, it isn't sent: it could be taken back after the server's kept it.
    if (claimed === undefined) {
      this.#later()
      return false
    }
    if (!claimed) {
      this.#let(op.id, new Error("sent or taken back in another tab"))
      return true
    }
    // Taken back here meanwhile: sending's left to go on to the next.
    if (!this.#queue.some(({ id }) => id === op.id)) return true
    this.#sending = op.id
    try {
      const answer = await this.#api.op({
        id: op.id,
        kind: op.kind,
        type: op.type,
        record: kind?.sentRecord(op.record) ?? op.record,
        request: op.request,
        seen: op.seen,
        madeAt: new Date(op.madeAt).toISOString(),
        base: textBase(op),
        person: (await this.#storage()).owner
      })
      this.#host.reached()
      this.#host.stopped(undefined)
      if (this.#away) this.#sentAfterAway++
      // Out of the queue as its answer goes into the copy, in one step, so what's shown doesn't apply it twice.
      this.#gone.add(op.id)
      this.#queue = this.#queue.filter(({ id }) => id !== op.id)
      await this.#host.answered(op, answer)
      this.#settle(op.id, (waiting) => waiting.resolve(answer))
      return true
    } catch (error) {
      // Still marked as perhaps sent, even if the network failed: the server may have kept it before the answer was lost.
      return await this.#refused(op, error)
    } finally {
      this.#sending = undefined
    }
  }

  async #refused(op: QueuedOp, error: unknown): Promise<boolean> {
    const outcome = goneFor(op, error) ? SendOutcome.MOOT : sendOutcomeOf(error)
    this.#logger.warn(LOG_CODES.sync.opRefused, "a queued change wasn't taken", {
      kind: op.kind,
      type: op.type,
      outcome,
      problem: error instanceof TaxaApiError ? error.problem.type : String(error)
    })
    switch (outcome) {
      case SendOutcome.UNREACHABLE:
        this.#away = true
        this.#host.unreachable()
        this.#later()
        return false
      case SendOutcome.FAILED:
        if (op.attempts + 1 >= MOST_FAILURES) {
          await this.#park(op, error)
          return true
        }
        await this.#replace(op.id, (each) => ({ ...each, attempts: each.attempts + 1 }))
        this.#later()
        return false
      case SendOutcome.SIGNED_OUT:
      case SendOutcome.TOO_OLD:
        this.#stopped = true
        this.#host.stopped(outcome)
        return false
      case SendOutcome.MOOT:
        this.#host.notice(
          goneFor(op, error) ? `${opText(op, undefined)} wasn't sent: it's ${GONE}` : problemMessage(error)
        )
        await this.#remove(op, error)
        return true
      case SendOutcome.PARK:
        await this.#park(op, error)
        return true
    }
  }

  /** Tries again in a while, waiting twice as long each time, up to a minute. */
  #later(): void {
    this.#timers.clear(this.#retry)
    this.#retry = this.#timers.set(() => this.#host.wake(), this.#retryMs)
    this.#retryMs = Math.min(this.#retryMs * 2, LAST_RETRY_MS)
  }

  /** Parks a change, and every later one relying on what it would have made. */
  async #park(op: QueuedOp, error: unknown): Promise<void> {
    const parked = {
      type: error instanceof TaxaApiError ? error.problem.type : undefined,
      message: problemMessage(error),
      at: op.madeAt
    }
    const relying = this.#creates(op.kind, op.type) ? op.record : undefined
    for (const each of this.#queue)
      if (each.id === op.id || (relying !== undefined && each.needs.includes(relying))) {
        await this.#replace(each.id, (queued) => ({ ...queued, parked }))
        this.#settle(each.id, (waiting) =>
          waiting.reject(each.id === op.id ? error : new ParkedError(parked.type, parked.message))
        )
      }
  }
```

### Saving a reply, and showing (`web/store/store-service.ts`)

```ts
readonly answered = async (op: QueuedOp, answer: OpAnswerBody): Promise<void> => {
    this.#settling.answered(op.id, this.state.records)
    const queued = queuedKind(op.kind)
    const id = queued && this.#people ? queued.idOf(answer.record, { ...this.#people, records: NO_RECORDS }) : op.record
    const change = this.#putAnswer(op.kind, id, answer.record)
    // The operation's left the queue: shown again even if the copy had this version already.
    if (!change) this.#show()
    try {
      await (await this.#storage()).answered(op.id, change?.saved.put[0])
    } catch (error) {
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't keep an answer on this device", { error: String(error) })
    }
  }

  // ...

  /** What's shown, worked out again: the server's copy, with what's queued here applied over it. */
  #show(): void {
    const queue = this.#outbox.queue
    const records =
      this.#replica && this.#people
        ? shownWith(
            this.#settling.over(this.#replica),
            queue,
            this.#people,
            (op, refusal) =>
              this.#logger.info(LOG_CODES.sync.unshown, "a queued change can't be shown here", {
                kind: op.kind,
                type: op.type,
                problem: refusal.type
              }),
            this.#settling.effected
          )
        : this.#replica
    this.setState({ records, queue })
  }
```

### Catching up (`web/store/store-service.ts`)

```ts
async #bringUpToDate(): Promise<void> {
    if (!this.#replica || this.#behind) await this.#loadKept()
    // What other tabs have queued, sent or taken back since.
    else await this.#outbox.load()
    try {
      // Changes made here first: they exist nowhere else. Till they're all in, the feed would only show them undone.
      if (!(await this.#outbox.send())) return
      // A page that couldn't be kept leaves the copy on the device behind its cursor: it's copied whole again.
      if (this.#feedId === undefined || this.#copyBroken) await this.#copyEverything()
      else await this.#readFeed()
      // Effects held till now are let go: what's shown is the server's copy again.
      if (this.#settling.caughtUp()) this.#show()
      this.#connection?.reached()
      this.setState({ caughtUpAt: this.#clock.now() })
    } catch (error) {
      // No answer at all, or not Taxa's: the server can't be reached.
      if (!(error instanceof TaxaApiError) || !error.fromTaxa) this.#connection?.unreachable()
      if (!isCursorTooOld(error)) {
        this.#logger.warn(LOG_CODES.sync.pullFailed, "couldn't bring the copy up to date", {
          problem: error instanceof TaxaApiError ? error.problem.type : String(error)
        })
        return
      }
      this.#logger.info(LOG_CODES.sync.startedAgain, "the feed can't go on from here: copying everything again")
      await this.#copyEverything()
    }
  }

  /** What was kept on the device, shown at once, with or without a server. */
  async #loadKept(): Promise<void> {
    this.#behind = false
    const storage = await this.#storage()
    const kept = await storage.load().catch((error: unknown) => {
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't read the copy kept on this device", { error: String(error) })
      return undefined
    })
    await this.#outbox.load()
    if (!kept) {
      // None, or it's been cleared, or can't be read: everything's copied, over whatever's there now.
      this.#feedId = undefined
      this.#kept = await storage.position().catch(() => undefined)
      this.#readings++
      return
    }
    this.#readings++
    this.#kept = { feedId: kept.feedId, cursor: kept.cursor }
    this.#cursor = kept.cursor
    this.#feedId = kept.feedId
    this.#setReplica(recordsFrom(kept.records))
    this.#logger.info(LOG_CODES.sync.loaded, "showing the copy kept on this device", { records: kept.records.length })
  }

  /** Keeps what changed on the device, with the cursor it brings the copy to. Not kept, it's fetched again next time. */
  async #keep(change: RecordsChange): Promise<void> {
    // Once a page wasn't kept, none after it is, or the cursor kept would say more's kept than is.
    if (this.#feedId === undefined || this.#copyBroken) return
    const at = { feedId: this.#feedId, cursor: this.#cursor }
    const reading = this.#readings
    const storage = await this.#storage()
    try {
      await this.#written(at, reading, (from) => storage.save({ ...change.saved, ...at }, from))
    } catch (error) {
      this.#copyBroken = true
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't keep the copy on this device", { error: String(error) })
    }
  }

  /**
   * A write to the copy on the device, made only if it's still where this
   * tab last found it, which then moves on to `at`. Whether it was made:
   * if not, another tab's moved the copy on, and what this one read since is
   * thrown away and read again from there, or it would wind the cursor back
   * past what that tab kept.
   */
  #written(at: Position, reading: number, write: (from: Position | undefined) => Promise<boolean>): Promise<boolean> {
    const done = this.#writes.then(async () => {
      if (this.#behind || reading !== this.#readings) return false
      if (await write(this.#kept)) {
        this.#kept = at
        return true
      }
      this.#behind = true
      this.#pullAgain = true
      this.#logger.info(LOG_CODES.sync.behind, "another tab moved the copy on: reading it again")
      return false
    })
    this.#writes = done.catch(() => undefined)
    return done
  }

  async #readFeed(): Promise<void> {
    for (;;) {
      if (this.#behind) return
      const page = await this.#api.changes(this.#cursor, this.#feedId)
      const change = new RecordsChange(this.#replica ?? NO_RECORDS)
      const joined = applyFeed(change, page.records, this.#unreadable)
      if (change.changed) this.#setReplica(change.records)
      if (joined.length > 0) await this.#joinedOn(change, joined, page.cursor)
      else {
        const moved = page.cursor !== this.#cursor
        this.#cursor = page.cursor
        if (change.changed || moved) await this.#keep(change)
      }
      if (!page.more) return
    }
  }

  /** A page that joined domains: kept, then the domains copied, then the cursor moved past it. */
  async #joinedOn(change: RecordsChange, joined: readonly string[], cursor: number): Promise<void> {
    // The page kept first, at the cursor before it, so what's left and joined again isn't then dropped from the device.
    if (change.changed) await this.#keep(change)
    // Copied before the cursor's kept past where it was joined, or a failure would leave its records out for good.
    for (const domain of joined) await this.#copyDomain(domain)
    this.#cursor = cursor
    await this.#keep(new RecordsChange(this.#replica ?? NO_RECORDS))
  }

  /** Every page of a snapshot, and the first page's cursor and feed. */
  async #snapshot(domain?: string): Promise<{ pages: SnapshotPage[]; first: SnapshotPage }> {
    const first = await this.#api.snapshot(domain === undefined ? {} : { domain })
    const pages = [first]
    let next = first.next
    while (next) {
      const page = await this.#api.snapshot({ ...next, ...(domain !== undefined && { domain }) })
      pages.push(page)
      next = page.next
    }
    return { pages, first }
  }

  async #copyEverything(): Promise<void> {
    const { pages, first } = await this.#snapshot()
    const change = new RecordsChange(NO_RECORDS)
    applyFeed(
      change,
      pages.flatMap(({ records }) => records),
      this.#unreadable
    )
    this.#cursor = first.cursor
    this.#feedId = first.feedId
    this.#setReplica(change.records)
    this.#logger.info(LOG_CODES.sync.copied, "copied everything", {
      records: pages.reduce((count, { records }) => count + records.length, 0)
    })
    const at = { feedId: first.feedId, cursor: first.cursor }
    const storage = await this.#storage()
    try {
      if (
        await this.#written(at, this.#readings, (from) => storage.replace({ records: change.saved.put, ...at }, from))
      )
        this.#copyBroken = false
    } catch (error) {
      this.#copyBroken = true
      this.#logger.warn(LOG_CODES.sync.unkept, "couldn't keep the copy on this device", { error: String(error) })
    }
    // Anything changed while it was paging comes again from the feed.
    await this.#readFeed()
  }

  /** A domain just joined: its records from before the cursor aren't in the feed. */
  async #copyDomain(domain: string): Promise<void> {
    const { pages } = await this.#snapshot(domain)
    const change = new RecordsChange(this.#replica ?? NO_RECORDS)
    for (const record of pages.flatMap(({ records }) => records))
      if (record.type === FeedRecordType.PUT) applyFeed(change, [record], this.#unreadable)
    if (!change.changed) return
    this.#setReplica(change.records)
    await this.#keep(change)
  }
```

### Applying queued changes over the copy (`web/store/kinds/client-kinds.ts`)

```ts
/** Applies what an operation changes besides its record, leaving alone what can't change, as the server's effects do. */
const applyEffects = (
  op: QueuedOp,
  effects: readonly Effect[],
  context: Omit<LocalContext, "records">,
  shown: Shown
): void => {
  for (const effect of effects) {
    const other = queuedKind(effect.kind)
    try {
      if (other)
        shown.put(
          effect.kind,
          effect.record,
          other.apply({ ...op, ...effect, undoes: undefined }, { ...context, records: shown.records }).value
        )
    } catch (error) {
      if (!(error instanceof Refusal)) throw error
    }
  }
}

/** The copy as it's shown: what the server last said, with every queued operation not parked applied over it, in order. */
export const shownWith = (
  replica: Records,
  queue: readonly QueuedOp[],
  context: Omit<LocalContext, "records">,
  skipped: (op: QueuedOp, refusal: Refusal) => void = () => undefined,
  effected: (opId: string, effects: readonly Effect[]) => void = () => undefined
): Records => {
  if (queue.every(({ parked }) => parked)) return replica
  const shown = new Shown(replica)
  for (const op of queue) {
    const kind = queuedKind(op.kind)
    if (op.parked || !kind) continue
    try {
      const { value, effects } = kind.apply(op, { ...context, records: shown.records })
      shown.put(op.kind, op.record, value)
      applyEffects(op, effects, context, shown)
      effected(op.id, effects)
    } catch (error) {
      // What the server will say of it is shown when it says it.
      if (error instanceof Refusal) skipped(op, error)
      else throw error
    }
  }
  return shown.records
}
```

### Effects held on screen after a reply (`web/store/settling.ts`)

```ts
/**
 * Records an answered operation changed besides its own (the tasks a session
 * moves), as they were shown, held till the feed brings the server's: its
 * answer is only of its own record, so without them they'd show unchanged
 * for a moment.
 */
export class Settling {
  /** What each queued operation was last shown changing besides its own record. */
  readonly #effects = new Map<string, readonly Effect[]>()
  readonly #held = new Map<string, Settled>()

  /** Noted as what's shown is worked out. */
  readonly effected = (opId: string, effects: readonly Effect[]): void => {
    if (effects.length > 0) this.#effects.set(opId, effects)
  }

  /** An operation's answered: what it changed besides its own record held, as shown now. */
  answered(opId: string, shown: Records | undefined): void {
    for (const { kind, record } of this.#effects.get(opId) ?? []) {
      const value = shown?.[kind].get(record)
      if (value !== undefined) this.#held.set(`${kind}:${record}`, { kind, id: record, value })
    }
    this.#effects.delete(opId)
  }

  /** The feed's been read since: the server's copy has what the effects did. */
  caughtUp(): boolean {
    const held = this.#held.size > 0
    this.#held.clear()
    return held
  }

  /** The server's copy, with what's held over it where the server's is older; what it's caught up with, let go. */
  over(replica: Records): Records {
    if (this.#held.size === 0) return replica
    let records = replica
    for (const [key, { kind, id, value }] of this.#held) {
      if (versionOf(replica[kind].get(id)) >= versionOf(value)) this.#held.delete(key)
      else records = { ...records, [kind]: new Map<string, unknown>(records[kind]).set(id, value) }
    }
    return records
  }
}
```

### When it syncs (`web/store/app-store.ts`)

```ts
// Back online, as the browser sees it: what's waiting goes at once, not at the next retry.
/** Tries again: sending too, if being signed out or too old stopped it, as they may have signed in or updated since. */
const tryAgain = (): void => {
  appStore.resume()
  void appStore.pull()
}

globalThis.addEventListener("online", tryAgain)
// Back in view: caught up, with what other tabs queued, rather than waiting on the live stream, which iOS drops while it's hidden.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") tryAgain()
})
```

### Applying a change on the server (`server/kinds/apply-op.ts`)

```ts
export const applyOp = async <State extends object, Shown, Id extends string>(
  core: Core,
  caller: Caller,
  serverKind: ServerKind<State, Shown, Id>,
  op: OpRequest,
  now: Instant
): Promise<OpAnswer<Shown>> => {
  const key = keyOf(op.id)
  const asked = key === undefined ? undefined : { key, kind: serverKind.kind.name, type: op.type }
  return inTransaction(core, caller, now, async (run) => {
    run.opId = op.id
    run.madeAt = madeAtFor(caller, op.madeAt, now)
    const kept = asked && (await claimed(run.tx, caller, asked, now))
    if (kept) return kept as OpAnswer<Shown>
    const applied = await applyWithin(run, serverKind, op)
    if (asked) await keep(run.tx, caller, asked, applied)
    return applied.answer
  })
}

/** Runs changes to several records in one transaction, writing their log lines once it's committed. */
export const inTransaction = async <Result>(
  { db, log }: Core,
  caller: Caller,
  now: Instant,
  work: (run: OpRun) => Promise<Result>
): Promise<Result> => {
  const committed: ((log: ServerLogger) => void)[] = []
  const result = await db.transaction(async (tx) => {
    const run: OpRun = { tx, caller, now, committed, changed: [] }
    const done = await work(run)
    await writeChanges(tx, run.changed, { caller, now, opId: run.opId })
    return done
  })
  for (const write of committed) write(log)
  return result
}
```

### Claiming a change id (`server/kinds/op-idempotency.ts`)

```ts
/**
 * Claims an operation's id, in the operation's own transaction, so the claim
 * and the change commit together or not at all. Undefined if it's new. If
 * it's been used, the answer kept then: a second request arriving while the
 * first is still under way waits here for it to finish.
 */
export const claimed = async (
  tx: Db,
  caller: Caller,
  { key, kind, type }: Asked,
  now: Instant
): Promise<OpAnswer<unknown> | undefined> => {
  const mine = and(eq(idempotencyKeys.userId, caller.user.id), eq(idempotencyKeys.key, key))
  const claim = await tx
    .insert(idempotencyKeys)
    .values({ userId: caller.user.id, key, createdAt: new Date(now), status: 200, body: {} })
    .onConflictDoNothing()
    .returning({ key: idempotencyKeys.key })
  if (claim.length > 0) return undefined
  const [seen] = await tx.select({ body: idempotencyKeys.body }).from(idempotencyKeys).where(mine)
  const kept = seen?.body as Partial<Kept> | undefined
  // Kept before answers said what they were for: the record alone.
  if (kept?.answer === undefined) return { record: kept, changed: false, changes: {}, replaced: [] }
  if (kept.kind !== kind || kept.type !== type)
    throw new ProblemError(
      ProblemType.INVALID_REQUEST,
      "That Idempotency-Key has been used for a different change: send a new one with each change, and the same one only to retry it."
    )
  return kept.answer
}

/** Keeps an operation's answer under its id, for any retry. */
export const keep = async (
  tx: Db,
  caller: Caller,
  { key, kind, type }: Asked,
  kept: Omit<Kept, "kind" | "type">
): Promise<void> => {
  const body: Kept = { ...kept, kind, type }
  await tx
    .update(idempotencyKeys)
    .set({ body })
    .where(and(eq(idempotencyKeys.userId, caller.user.id), eq(idempotencyKeys.key, key)))
}
```

### Pointing out replaced values (`server/kinds/op-replaced.ts`)

```ts
/**
 * The fields where a change replaced what someone else had set since its
 * asker last saw the record, at version `seen`: someone else being another
 * person, or another agent. Read from the record's activity.
 */
export const replacedSince = async (
  tx: Db,
  caller: Caller,
  entityId: EntityId,
  seen: Version,
  fields: Record<string, FieldRule>,
  changes: Record<string, FieldChange>
): Promise<Replaced[]> => {
  const later = await tx
    .select({
      version: activity.version,
      changes: activity.changes,
      userId: activity.userId,
      agentId: activity.agentId
    })
    .from(activity)
    .where(and(eq(activity.entityId, entityId), gt(activity.version, seen)))
  const theirs = later.filter(
    ({ userId, agentId }) => userId !== caller.user.id || (agentId ?? undefined) !== caller.agent?.id
  )
  return replacedBy(fields, changes, theirs)
}
```

### Merging text (`server/kinds/op-text-merge.ts`)

```ts
/** What a text merge needs to know of the operation. */
export interface MergeAsked {
  /** Its record, where the activity log has it: what was seen is read from there, if the sender didn't say. */
  entityId: EntityId | undefined
  caller: Caller
  /** What it asks: only text it sets whole is merged, not text it adds to. */
  request: unknown
  /** The version its sender last saw. */
  seen: Version | undefined
  /** Each text field as its sender had it when they changed it, if they said. */
  base: Readonly<Record<string, string>> | undefined
}

const isText = (value: unknown): value is string => typeof value === "string"

/** Whether the request sets the whole of a text field (`set.notes`, a comment's `body`), rather than adding to it. */
const setsWhole = (request: unknown, field: string): boolean => {
  const asked = request as ({ set?: Record<string, unknown> } & Record<string, unknown>) | undefined
  return isText(asked?.set?.[field]) || isText(asked?.[field])
}

/** Without the sender's base: the field before the first change to it by someone else since `seen`. */
const basesFromActivity = async (
  tx: Db,
  { entityId, caller, seen }: MergeAsked,
  fields: readonly string[]
): Promise<Record<string, string>> => {
  if (seen === undefined || entityId === undefined || fields.length === 0) return {}
  const later = await tx
    .select({ changes: activity.changes, userId: activity.userId, agentId: activity.agentId })
    .from(activity)
    .where(and(eq(activity.entityId, entityId), gt(activity.version, seen)))
    .orderBy(asc(activity.version))
  const bases: Record<string, string> = {}
  for (const field of fields) {
    // Only someone else's: the asker's own were made on what they'd seen.
    const first = later.find(
      (entry) =>
        entry.changes[field] !== undefined &&
        (entry.userId !== caller.user.id || (entry.agentId ?? undefined) !== caller.agent?.id)
    )?.changes[field]
    if (first) bases[field] = isText(first.from) ? first.from : ""
  }
  return bases
}

/**
 * Text fields an operation changes, merged three ways (docs/offline.md,
 * "Text"): the field as its sender had it when they changed it; as it is
 * now; and as the operation has it. Changes on each side to different
 * blocks are both kept. The sender says what it had (`base`), as the web app
 * does; for those that don't, it's read from the first change by someone
 * else since the version they last saw, and only whole sets are merged.
 */
export const mergedText = async <State extends object>(
  tx: Db,
  asked: MergeAsked,
  fields: Record<string, FieldRule>,
  outcome: Outcome<State>
): Promise<TextMerged<State>> => {
  const text = Object.entries(outcome.changes).filter(
    ([field, change]) => fields[field]?.rule === MergeRule.TEXT && isText(change.to) && setsWhole(asked.request, field)
  )
  if (text.length === 0) return { outcome, clean: new Set() }
  // What the sender didn't say it started from, field by field, from the log.
  const read = await basesFromActivity(
    tx,
    asked,
    text.map(([field]) => field).filter((field) => asked.base?.[field] === undefined)
  )
  const state: Record<string, unknown> = { ...(outcome.state as Record<string, unknown>) }
  let changes = { ...outcome.changes }
  const clean = new Set<string>()
  for (const [field, ours] of text) {
    const base = asked.base?.[field] ?? read[field]
    const now = isText(ours.from) ? ours.from : ""
    if (base === undefined || base === now) continue
    const merged = mergeText(base, now, ours.to as string)
    if (!merged.overlapped) clean.add(field)
    state[field] = merged.text
    changes =
      merged.text === now
        ? Object.fromEntries(Object.entries(changes).filter(([key]) => key !== field))
        : { ...changes, [field]: { ...ours, to: merged.text } }
  }
  return { outcome: { ...outcome, state: state as State, changes }, clean }
}
```

### Undoing a change (`shared/kinds/revert.ts`)

```ts
/**
 * The state with a logged change taken back, each field it changed put back
 * as it was; unless any of them has changed since, which it won't overwrite.
 */
const fieldsReverted = <State extends object>(
  kind: Kind<State>,
  state: State,
  changes: Record<string, FieldChange>
): Reverted<State> => {
  const fields = Object.keys(changes).filter((key): key is keyof State & string => key in kind.fields)
  const changedSince = fields.filter((key) => !holds(kind.fields[key], state[key], changes[key]?.to))
  if (changedSince.length > 0) return { type: RevertType.CHANGED_SINCE, fields: changedSince }
  const after = { ...state } as Record<string, unknown>
  for (const key of fields) after[key] = unloggedValue(kind.fields[key], changes[key]?.from)
  const reverted = after as State
  return {
    type: RevertType.REVERTED,
    outcome: {
      state: reverted,
      changes: { ...changesBetween(kind.fields, state, reverted), ...factsReverted(kind, changes) }
    }
  }
}

/**
 * Takes back a logged change, whoever made it: something added is deleted
 * (out of the bin too, where the kind has one), something deleted restored,
 * and anything else put back as it was, unless what it changed has changed
 * since. The undo is a change too, so taking it back redoes what it undid.
 */
export const reverted = <State extends object>(
  kind: Kind<State>,
  held: Held<State>,
  { type, changes }: LoggedChange,
  context: OpContext
): Reverted<State> => {
  const { history } = kind
  if (!history) throw new Error(`a ${kind.noun} keeps no history to undo by`)
  const done = (outcome: Outcome<State>, activity: ActivityType): Reverted<State> => ({
    type: RevertType.REVERTED,
    outcome: { ...outcome, activity }
  })
  if (type === history.created)
    return done(kind.deletion?.bin ? uncreated(held, context) : deleted(held, context), history.deleted)
  // Redoing what an undo uncreated, undone again, uncreates it again.
  if (type === history.restored)
    return done(changes["uncreated"] ? uncreated(held, context) : deleted(held, context), history.deleted)
  if (type === history.deleted) return done(restored(held), history.restored)
  const result = fieldsReverted(kind, held.state, changes)
  return result.type === RevertType.REVERTED ? done(result.outcome, history.undoneAs[type] ?? history.undone) : result
}
```

### Undo on the server (`server/kinds/op-undo.ts`)

```ts
/**
 * Takes back the change that brought a record to a version, whoever made
 * it, unless what it changed has changed since. An undo is a change too, so
 * undoing it again redoes what it undid.
 */
export const undone = async <State extends object, Shown, Id extends string>(
  { tx, caller }: OpRun,
  serverKind: ServerKind<State, Shown, Id>,
  id: EntityId,
  held: Held<State>,
  request: unknown,
  context: OpContext
): Promise<Undone<State>> => {
  const { kind } = serverKind
  const asked = checked(UndoRequestSchema, request)
  const version =
    "version" in asked ? asked.version : await versionMadeBy(tx, caller, asked.op, { kind: kind.name, record: id })
  if (version === undefined)
    throw new ProblemError(ProblemType.NOT_FOUND, `${sentenceOf(held.name)} has no change by that operation to undo.`)
  const change = await changeTo(tx, id, version)
  if (!change)
    throw new ProblemError(
      ProblemType.NOT_FOUND,
      `${sentenceOf(held.name)} has no change to version ${version} to undo.`
    )
  await serverKind.refuseUndo?.(tx, change, held.name)
  const result = ruled(() => reverted(kind, held, change, context))
  if (result.type === RevertType.REVERTED) return { outcome: result.outcome, reverts: change, undoesVersion: version }
  const redoing = await isRedo(tx, id, change.undoesVersion)
  const by = await laterChangeBy(tx, id, version, result.fields)
  const labels = [...new Set(result.fields.map((field) => kind.fields[field as keyof State & string].label))]
  throw new ProblemError(
    ProblemType.VERSION_CONFLICT,
    changedSinceText(
      { redoing, what: serverKind.refusesByRecord ? held.name : `${held.name}'s ${listed(labels)}`, by },
      caller
    )
  )
}
```

### Finishing a repeating task (`shared/tasks/kind/task-repeating.ts`)

```ts
export const repeating = (
  before: TaskState,
  after: TaskState,
  request: RepeatRequest | undefined,
  today: IsoDate
): TaskState => {
  const repeat = request ? repeatOf(request, after.scheduled ?? today) : after.repeat
  if (!repeat) return after
  if (FINISHED.has(after.status))
    throw new Refusal(ProblemType.INVALID_REQUEST, "A finished task can't repeat: reopen it first.")
  if (after.scheduled === undefined && before.repeat && before.scheduled !== undefined)
    throw new Refusal(
      ProblemType.INVALID_REQUEST,
      "A repeating task always has a day it's next for: move it to another day, or stop it repeating."
    )
  return {
    ...after,
    repeat,
    scheduled: after.scheduled ?? firstOccurrence(repeat, today),
    horizon: undefined
  }
}

/** Refuses to cancel a repeating task, which would only skip a day of it. */
export const refuseCancelling = (state: TaskState, name: string): void => {
  if (state.repeat)
    throw new Refusal(
      ProblemType.INVALID_REQUEST,
      `${name} repeats: skip this one (taxa skip ${name}), or stop it repeating (--clear repeat) before cancelling it.`
    )
}

/** An occurrence as the activity log keeps it, so the server can store it and undo can find it again. */
export const LoggedOccurrenceSchema = z.object({
  id: OccurrenceIdSchema,
  date: IsoDateSchema,
  outcome: z.enum(OccurrenceOutcome),
  on: IsoDateSchema
})

type LoggedOccurrence = z.infer<typeof LoggedOccurrenceSchema>

/** A missed day as the log keeps it. */
export const LoggedMissedSchema = z.object({ id: OccurrenceIdSchema, date: IsoDateSchema })

type LoggedMissed = z.infer<typeof LoggedMissedSchema>

export interface Recording {
  outcome: OccurrenceOutcome.DONE | OccurrenceOutcome.SKIPPED
  /** The date it's for: refused unless it's the task's scheduled date. */
  date?: IsoDate | undefined
}

/**
 * Does or skips a repeating task's occurrence, for the date the task's at,
 * and moves the task on to its next; the occurrence is logged beside the
 * fields, for the server to record. Refused if the task doesn't repeat, or
 * has moved on from the date asked for. `asSeen` is the task before missed
 * days were caught up in the same change: as whoever asked saw it.
 */
export const occurrenceRecorded = (
  state: TaskState,
  asSeen: TaskState,
  name: string,
  { outcome, date }: Recording,
  { today, newId }: OpContext
): TaskOutcome => {
  const { repeat, scheduled } = state
  if (!repeat || scheduled === undefined) throw new Refusal(ProblemType.INVALID_REQUEST, `${name} doesn't repeat.`)
  if (date !== undefined && date !== scheduled && date !== asSeen.scheduled)
    throw new Refusal(
      ProblemType.VERSION_CONFLICT,
      `${name} has moved on to ${formatDay(scheduled, today)}: ${formatDay(date, today)}'s has been done or skipped already.`
    )
  const moved = movedOn(state, nextOccurrence(repeat, { scheduled, today, outcome }))
  const logged: LoggedOccurrence = { id: occurrenceId(newId()), date: scheduled, outcome, on: today }
  return { ...moved, changes: { ...moved.changes, occurrence: { to: logged } } }
}

/**
 * A repeating task that skips missed days, caught up as of today: each day
 * it came round and went by logged as missed, and the task moved on.
 * Undefined if there's nothing to catch up, or it's in progress or waiting.
 */
const missedCaughtUp = (state: TaskState, { today, newId }: OpContext): TaskOutcome | undefined => {
  const { repeat, scheduled } = state
  if (!repeat || scheduled === undefined || state.status !== TaskStatus.OPEN) return undefined
  const caught = caughtUp(repeat, scheduled, today)
  if (!caught) return undefined
  const missed: LoggedMissed[] = caught.missed.map((date) => ({ id: occurrenceId(newId()), date }))
  const moved = movedOn(state, caught.next)
  return { ...moved, changes: { ...moved.changes, missed: { to: missed } } }
}

/** A change to a task, with any missed days caught up first, as one change: so do edits, not undo. */
export const catchingUp = (
  state: TaskState,
  context: OpContext,
  change: (caughtUp: TaskState) => TaskOutcome
): TaskOutcome => {
  const caught = missedCaughtUp(state, context)
  if (!caught) return change(state)
  const applied = change(caught.state)
  return { ...applied, changes: changesAcross(state, caught, applied) }
}
```

### Writing the change log (`server/changes/change-log.ts`)

```ts
/**
 * Writes a transaction's rows just before it commits. The lock lasts until
 * commit, so sequences are handed out and committed in the same order, and
 * a reader at N never later finds a lower number appearing (docs/offline.md,
 * "One way to say something changed").
 */
export const writeChanges = async (
  tx: Db,
  rows: readonly ChangeRow[],
  { caller, now, opId }: { caller: Caller | undefined; now: Instant; opId?: string | undefined }
): Promise<void> => {
  if (rows.length === 0) return
  await tx.execute(sql`select pg_advisory_xact_lock(${CHANGE_LOG_LOCK})`)
  const at = new Date(now)
  await tx.insert(changeLog).values(
    rows.map((row) => ({
      at,
      kind: row.kind,
      recordId: row.recordId,
      version: row.version,
      fields: row.fields,
      domainId: row.domainId,
      leftDomainId: row.leftDomainId,
      userId: row.userId,
      actorUserId: caller?.user.id,
      actorAgentId: caller?.agent?.id satisfies AgentId | undefined,
      opId
    }))
  )
}
```

### The feed and the full copy (`server/changes/feed.ts`)

```ts
/** What one record's changes come to for the caller: as it is now, or gone. */
const recordFor = async (tx: Db, caller: Caller, kind: string, id: string): Promise<FeedRecord | undefined> => {
  if (kind === MEMBERSHIP) return { type: FeedRecordType.SCOPE, domainId: id, member: await memberOf(tx, caller, id) }
  if (!isKindName(kind)) return undefined
  const value = await FEED_KINDS[kind].read(tx, caller, id)
  return value === undefined ? { type: FeedRecordType.GONE, kind, id } : { type: FeedRecordType.PUT, kind, id, value }
}

/**
 * What's changed for the caller since `since`: each record changed, once, as
 * it is now (docs/offline.md, section 4). Refuses with CURSOR_TOO_OLD when
 * it can't go on from there: another feed, or a log that's fallen behind
 * the caller, as it does when a backup's restored.
 */
export const readFeed = (
  db: Db,
  caller: Caller,
  { since, feedId }: { since: number; feedId?: string | undefined }
): Promise<FeedPage> =>
  db.transaction(async (tx) => {
    const id = await feedIdOf(tx)
    const head = await headOf(tx)
    if (feedId !== undefined && feedId !== id)
      throw tooOld("That's another server's feed: start again from a snapshot.")
    if (since > head) throw tooOld(`The feed is at ${head}, behind ${since}: start again from a snapshot.`)
    const mine = tx
      .select({ domainId: domainMembers.domainId })
      .from(domainMembers)
      .where(eq(domainMembers.userId, caller.user.id))
    const rows = await tx
      .select({ sequence: changeLog.sequence, kind: changeLog.kind, recordId: changeLog.recordId })
      .from(changeLog)
      .where(
        and(
          gt(changeLog.sequence, since),
          or(
            inArray(changeLog.domainId, mine),
            inArray(changeLog.leftDomainId, mine),
            eq(changeLog.userId, caller.user.id)
          )
        )
      )
      .orderBy(asc(changeLog.sequence))
      .limit(FEED_LIMIT)
    // Each record once, where it last changed.
    const changed = new Map(rows.map(({ kind, recordId }) => [`${kind}/${recordId}`, { kind, recordId }]))
    const records: FeedRecord[] = []
    for (const { kind, recordId } of changed.values()) {
      const record = await recordFor(tx, caller, kind, recordId)
      if (record) records.push(record)
    }
    const more = rows.length === FEED_LIMIT
    return { feedId: id, cursor: more ? rows.at(-1)!.sequence : head, more, records }
  }, CONSISTENT)

/** The kind after this one in a snapshot, if any. */
const kindAfter = (kind: KindName): KindName | undefined => SNAPSHOT_KINDS[SNAPSHOT_KINDS.indexOf(kind) + 1]

/**
 * A page of everything the caller can see, or of one domain's, kind by kind
 * and by id. The client reads every page, keeps the first page's cursor, and
 * reads the feed from there: anything changed meanwhile comes again.
 */
export const readSnapshot = (
  db: Db,
  caller: Caller,
  { kind, after, domainId }: { kind: KindName; after: string | undefined; domainId: DomainId | undefined }
): Promise<SnapshotPage> =>
  db.transaction(async (tx) => {
    const page = await FEED_KINDS[kind].page(tx, caller, { after, limit: SNAPSHOT_LIMIT, domainId })
    const records = page.map(({ id, value }): FeedRecord => ({ type: FeedRecordType.PUT, kind, id, value }))
    const last = page.at(-1)
    const following = kindAfter(kind)
    const next =
      page.length === SNAPSHOT_LIMIT && last ? { kind, after: last.id } : following ? { kind: following } : undefined
    return { feedId: await feedIdOf(tx), cursor: await headOf(tx), records, ...(next && { next }) }
  }, CONSISTENT)
```
