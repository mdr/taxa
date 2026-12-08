# Taxa: syncing from several tabs

Fourth draft, 2026-12-08. It replaces the third after an outside review. No tab is in charge.

## Summary

Every visible tab syncs for itself. What keeps tabs from harming each other is checked inside database transactions and on the server.

What changes from today:

1. **A change finishes through the feed.** The server's reply says where the change sits in the server's log. The reply never writes to the device's copy. The change stops being applied on screen once the copy has read that far.
2. **The copy is saved only when it is whole:** after the last page of a catch-up, in one write.
3. **A tab that loses a save reloads the copy.** It never carries on with what it had in memory.
4. **Hidden tabs let go.** Coming back into view opens a new live connection and catches up.
5. **Tabs tell each other to look again**, and check for themselves every 15 seconds while visible.
6. **Restoring a backup gives the server's log a new id**, so every device notices.

Refusals, Try again and Discard stay as they are today.

This is a design. Only the parts marked "built" exist.

## The parts

One IndexedDB database per person holds:

- **The copy** (`records`): everything the person can see, as the server last sent it.
- **The position** (`meta`): which server log the copy follows (`feedId`), how far it has read (the cursor), and a number that goes up with every write to the copy.
- **The queue** (`outbox`): changes made on this device, each a row with its own id.

The **feed** is the server's log of changes, read from a position onwards. Each page gives the records that changed, as they are now. The screen shows the copy with unfinished changes applied on top, in order.

## The copy is saved only when whole

A page gives each record as it is now, which can be newer than the page's own position. So a copy saved part-way through several pages can already hold what a later page is about to report.

- **A catch-up is built in memory**: every page, any domain just joined, and, for a whole new copy, the feed read on from it to the end.
- **It is shown and saved once**, at the position the last page gave, which is the end of the server's log at that moment.
- **So the saved copy is always the server's state at its position**, no more and no less. A tab that opens at any moment starts from a copy like that.
- If the tab closes part-way, nothing was saved and the next tab starts from the old position.

Today pages are saved as they arrive, and joining a domain saves three times.

## How tabs share the database

IndexedDB runs read-write transactions that share a store one at a time, across all tabs, and each happens completely or not at all ([W3C IndexedDB](https://w3c.github.io/IndexedDB/)). The danger is a tab acting on something it read earlier. So every write checks what it relies on, in its own transaction.

| Operation                                       | Stores               | Goes ahead only if                                                                                                   | Otherwise                                                         |
| ----------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Save the copy (a catch-up, or a whole new copy) | `records`, `meta`    | The position and the write number are what this tab last saw                                                         | Write nothing, reload the copy and the queue, read on from there  |
| Add a change                                    | `outbox`             | Always. Its place in the order is set here: after every row in the store                                             |                                                                   |
| Mark as possibly sent                           | `outbox`             | The change is still there, and no earlier unanswered change to the same record, or one it relies on, is in the store | Don't send it; re-read the queue                                  |
| Save a reply's position, or a refusal           | `outbox`             | The change is still there                                                                                            | Write nothing                                                     |
| Take back (undo unsent)                         | `outbox`             | Never marked, and nothing later depends on it (built)                                                                | Queue an undo instead                                             |
| Delete finished changes                         | `outbox`, `meta`     | The saved position has reached the change's place, in the same log                                                   | Leave them                                                        |
| Read the queue                                  | `outbox`, `meta`     |                                                                                                                      | If the write number has changed, reload the copy in the same read |
| Open the app                                    | all three, read-only |                                                                                                                      |                                                                   |

- **No write touches both the queue and the copy.** Keeping a new change never waits behind a large save.
- **After a successful save, the tab's memory and the device hold the same copy.** That's what the write number is for: two tabs can fetch different, equally valid contents for one position.
- **The queue is never read on its own.** A tab showing an older copy must not lose a finished change from its queue before it has the newer copy.
- **Removals by domain, and of a task's comments, are worked out inside the save**, from the stored rows. That covers records this build can't read.
- **A new change that relies on a record made by a queued change** is made again after a reload if that queued change has gone. The device's own rules then refuse it only if the record really isn't there.

Today the reply is a second way into the copy with no check, and a late reply can bring back a removed task. That's a known bug.

## The life of a change

1. **Made.** Checked by the server's rules, saved in the queue, shown at once.
2. **Marked** as possibly sent, before the request goes out. From here it's never deleted as though unsent.
3. **Sent.** Two tabs may send the same change. The server applies each id once and gives both the same reply.
4. **Answered.** The reply names the log (`feedId`) and the change's place in it: the last row it wrote there. That place never changes, however often the reply is asked for again. It's saved on the change's row. A change that changed nothing has no place, and its row is deleted at once.
5. **Finished**, when the copy has read to that place or past it. It's then no longer applied on top, because the copy includes it.
6. **Deleted** from the queue straight after a save that reaches it, or at the next opening.

Until a change is finished it's shown by the device's own rules, as it is offline today, including its effects on other records. That replaces `Settling`, and works in every tab and after a reload.

**A tab reads the feed only after re-reading the queue and getting a reply for every change in it that isn't set aside.** This is how the code already works. PowerSync has the same rule.

### Cases traced

| Case                                                       | What happens                                                                                                           |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Reply lost                                                 | The change stays marked and is sent again under the same id. The reply names the same place                            |
| Late reply for a task since removed                        | The reply only touches the queue. The copy is already past the change's place, so nothing is applied                   |
| The tab closes after saving the copy, before deleting rows | The rows stay and no tab applies them. They go at the next save or opening                                             |
| Two tabs save at once                                      | One wins. The other reloads and reads on                                                                               |
| A tab still showing an older copy                          | It keeps applying the change, correctly, until it reads the queue, sees the write number has changed, and reloads both |
| Far behind, several pages to read                          | Nothing is shown or saved until the last page                                                                          |
| A whole new copy                                           | Fetched, then the feed read on to the end, then saved once. Answered changes at or before its position are finished    |
| Undo after sending                                         | An undo naming the change's id is queued. The server finds the version from the id, as now                             |
| A comment on a new, unfinished task                        | Sent after the task. Sending never waits for the feed                                                                  |
| A change sent directly, not queued                         | Its reply is held in the tab's memory until the copy reaches its place                                                 |

**One gap is left.** Tab B reads the queue. Tab A then makes and sends a change. B's feed read, already under way, includes it. A's reply is lost, and B goes offline before it can send the change itself. B then shows the change applied twice until it reconnects. Nothing saved is wrong. Having the feed name the changes it includes, as Replicache does, would close it, and can be added later without changing the database. The report below counts how often it could have happened.

## Refusals, Try again and Discard

Unchanged from today.

- **A refused change is set aside** under "Couldn't be sent", with the reason and the writing kept, in every tab.
- **Try again** sends it under the same id.
- **Discard** stops trying. If a copy of the request is still on its way, it can still apply. That's rare, shows in the record's history, and can be undone. The app shouldn't promise more.
- **How long the server keeps ids:** at least as long as a device may hold an unsent change. Today they're kept for good, except those of purged tasks, where a late repeat is refused because the task is gone.

## What a tab does, and when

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

## Restoring a backup

Rolling back a release restores the database dumped before the upgrade (`docs/releasing.md`). The log's id comes back with it. If the log then grows past where a device had read, the device would carry on without noticing, missing changes and keeping records that no longer exist.

- **Restoring gives the log a new id before the server starts.** This is a script, not a step to remember.
- **A device then finds its log can't go on**, copies everything again, and says once that the server was restored and recent changes may be missing.
- **Changes whose saved place names the old log are sent again** under the same id, and stay marked. If the restored server has the id, it gives its reply; if not, the change is applied afresh. For that one pass such a change can show twice.
- **Changes already finished and deleted from the queue are gone** if they were made after the backup. A restore loses what was confirmed since.
- **Every page of a whole new copy must name the same log**, or it starts again.

## Rules that must always hold

Each gets a named test before the code changes.

1. A change shown as made is saved in the queue, or was refused where the person could see. Saved means the transaction completed.
2. A change leaves the queue only when finished, taken back before it was ever marked, dropped with a notice because it no longer applies, discarded, or on signing out after the person was told how many are unsent.
3. A change marked as possibly sent is never deleted as though unsent, through crashes and restores alike.
4. The server applies an id at most once.
5. The saved copy is the server's state at its position: nothing missing, nothing removed still there. Every write to it checks the position and the write number. **Broken today by the late reply.**
6. Changes to one record are sent in the order their queueing transactions completed, and after any change they rely on.
7. A person's database only ever receives that person's records.
8. A visible tab with a working connection comes to show the server's state plus this device's unfinished changes, without a reload and without the person doing anything.
9. What's shown includes each change's effects once. The one known exception is the gap above.

## Accounts and versions

- **Switching account:** sending already names the expected person. The feed and the whole copy should too, and be refused on a mismatch.
- **Signing out** counts unsent changes just before it goes. A change made in another window in that instant would be lost; one person can't do that by hand.
- **The release that makes these changes raises the database's layout version.** Older builds write replies into the copy and would delete rows this design keeps. A tab on an older build is told to close the database and reloads. If it can't, the new one waits and says "Close Taxa's other tabs to finish updating". The upgrade keeps every row.
- **The server's part ships first**, and isn't rolled back past it.
- **Queued changes carry a format number that nothing reads.** A tab that finds a newer one should leave that change alone and update.

## Knowing when sync is stuck

The web app's log goes only to the browser console, so nothing can be seen from a phone. Built before the release that raises the layout version:

- **A small report to the server**, hourly and when something goes wrong: how many changes are unsent and how old the oldest is, how far behind the copy is, failed saves, how often a tab had to reload the copy, whether the copy was found missing, and how often a change was sent again when the copy already included it. It carries no task content.
- **A standing notice** when a change has been unsent for three days.
- **Copy unsent changes as text**, before anything drastic such as clearing the app's data.

## How others do it

| System                                                                                                                   | What it does                                                                                                         | What we take                                                                |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [Replicache](https://doc.replicache.dev/concepts/how-it-works)                                                           | Named changes replayed over a copy. A change is dropped when a pull confirms it, with its effects in the same update | Finishing through the feed. Its way of confirming would close the gap above |
| [PowerSync](https://docs.powersync.com/architecture/consistency)                                                         | The copy moves only between whole, consistent points, and not while local changes are waiting to upload              | Saving the copy only when whole; sending before reading                     |
| [Linear](https://github.com/wzhudev/reverse-linear-sync-engine) (a third-party study)                                    | After the reply, a change waits for the log to reach the number it gave                                              | The change's place in the log                                               |
| [Zero](https://zero.rocicorp.dev/docs/offline), from Replicache's authors                                                | Disconnects tabs hidden for five minutes. Leaves out offline writes as too costly for most apps                      | Letting hidden tabs go; keeping this small                                  |
| [Firestore](https://github.com/firebase/firebase-js-sdk/blob/main/packages/firestore/src/local/indexeddb_persistence.ts) | One primary tab, by a lease checked inside each protected write                                                      | Checks belong inside the transaction                                        |

Where Taxa differs on purpose: one queue shared by all tabs, so a closed tab's changes are sent by any other; ids instead of a counter per tab, as agents use them too; and undo worked out by the server.

## Order of work

1. **On the phone, by hand:** the checks under "Still to find out".
2. **Small fixes that need no layout change:** the late reply; a new connection on return and hidden tabs letting go; order set when a change is queued and checked when it's marked; every page of a whole copy naming the same log; the message for a blocked upgrade.
3. **Server:** the change's place on replies; the feed and whole copy tied to the person; the restore script.
4. **Release `8929168` with those.**
5. **Reporting and the stuck notice.**
6. **Tests for the nine rules**, with a test server that behaves like the real one: current values, membership, paging, lost replies.
7. **One save per catch-up, and removals worked out from stored rows.** "Look again" messages and the 15-second check.
8. **The layout release:** the write number; reading the queue with it; replies stop writing to the copy; changes finish through the feed; `Settling` goes. Rehearsed first with the old and new builds in one browser.
9. **Rewrite the parts of `docs/offline.md`** that describe a leader tab.

## Testing

- **Fixed sequences** for each rule and each traced case, stopping after every completed write as well as at the end, then opening a fresh tab to see what was saved.
- **Random sequences from a seed**, with two to four tabs, a test server that can lose or delay replies and restore a backup, and tabs that hide, close and go offline. The rules are checked after every write.
- **Two real pages on a real IndexedDB:** a refused save writes nothing, two pages' writes don't interleave, a blocked upgrade is seen, and a change made offline in one window shows in the other.
- **Old and new builds in one browser**, before the layout release: hold an old reply, upgrade, wake the old tab offline, and look at the queue from a fresh tab.
- **A restore**, on a test server: restore, new log id, reconnect a device holding marked and answered changes.

## Still to find out

- [ ] iPhone app: after ten minutes in the background, does a change made elsewhere appear on return, and does a second one made later also arrive?
- [ ] iPhone app: does it get persistent storage? Does a change queued offline survive the app being killed?
- [ ] How long do loading and saving a whole copy take, on the phone and the desktop? A tab that loses a save now reloads.
- [ ] How many ids and log rows does the server hold, and how fast do they grow?

The design is ready to build in full when these are answered and Matt has decided the points below.

## For Matt to decide

1. Discard means "stop trying", and a refusal isn't made final on the server. Recommended.
2. A restore loses changes confirmed since the backup, and devices say so once. Recommended.
3. The layout release makes tabs on the old build reload, and can ask for other tabs to be closed. Recommended.
4. The rare double display is accepted for now and counted. Recommended.

## Decided against

| Idea                                                     | Why                                                                                                                                                                                                                          | What would reopen it                                                 |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| An owner tab, with or without forced takeover            | Doesn't remove the need for checks, and adds ways for all syncing to stop                                                                                                                                                    | Duplicate work between visible windows causing a problem you can see |
| A SharedWorker or service worker that syncs              | Another runtime to support; a service worker is stopped when idle                                                                                                                                                            | Moving to storage that allows only one writer                        |
| The reply carrying every affected record                 | Replies would still write to the copy outside the feed's order                                                                                                                                                               | Finishing through the feed proving too slow on screen                |
| Making a refusal final for its id                        | Needs a second server transaction, a different rule for agents, new ids threaded through dependent changes and queued undos, and one winner between tabs. It closes only a request still on its way at the moment of Discard | A discarded change being seen to apply                               |
| Carrying on when another tab has saved the same position | Two tabs can hold different contents for one position, and removals worked out from memory then miss records on the device                                                                                                   | Reloads proving slow. Then a smaller reload, not skipping it         |
| Keeping replies on the queue for a day                   | Nothing needs them once the copy has reached the change                                                                                                                                                                      | Undo labels in other tabs being wanted                               |
| The feed naming the changes it includes                  | Closes only the one rare gap                                                                                                                                                                                                 | The report showing the gap happens                                   |
| A "closing" state when signing out                       | Guards against signing out and editing in another window in the same instant                                                                                                                                                 | Shared devices                                                       |
| Sends refused unless they name the current log           | Sending to a restored server is what recovers a change whose reply was lost                                                                                                                                                  | A restore being seen to cause harm that way                          |
| Renaming a tag offline                                   | A new feature, not needed for safe syncing                                                                                                                                                                                   | Wanting it                                                           |

Sources and earlier research, in the repo: `docs/research/multi-tab-design-review.md`, `docs/research/multi-tab-browser-behaviour.md` and `docs/research/multi-tab-owner-research.md`.
