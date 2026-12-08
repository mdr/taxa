# Taxa: syncing from several tabs

Sixth draft, 2026-12-08. It changes how a change is known to be finished: the server's feed answer now says so itself, as Replicache's does. No tab is in charge.

## Summary

Every visible tab syncs for itself. What keeps tabs from harming each other is checked inside database transactions and on the server.

What changes from today:

1. **The feed answer says which of this device's changes it includes.** One transaction saves the copy and removes those changes from the queue. The server's reply to a change never writes to the copy.
2. **The copy is saved only when it is whole:** after the last page of a catch-up, in one write.
3. **A tab that loses a save reloads the copy.** It never carries on with what it had in memory.
4. **Changes are sent in the order they were made**, whichever tab made them.
5. **Hidden tabs let go.** Coming back into view opens a new live connection and catches up.
6. **Tabs tell each other to look again**, check for themselves every 15 seconds while visible, and read the feed every minute.
7. **Restoring a backup gives the server's log a new id**, so every device notices.

Refusals, Try again and Discard stay as they are today.

This is a design. Only the parts marked "built" exist.

## The parts

One IndexedDB database per person holds:

- **The copy** (`records`): everything the person can see, as the server last sent it.
- **The position** (`meta`): which server log the copy follows (`feedId`), how far it has read (the cursor), and a number that goes up with every save.
- **The queue** (`outbox`): changes made on this device, each a row with its own id.

The **feed** is the server's log of changes, read from a position onwards. Each page gives the records that changed, as they are now. The screen shows the copy with the queue's changes applied on top, in order.

## The model for concurrent work

**The server decides.** Every change, from any tab, device, agent or person, is applied by the server one at a time. Each takes effect at one place in the server's log, and that order is the only order there is. Clocks never order anything.

**Each change is all or nothing**, and applied at most once, however often it's sent.

**A device shows the server's state at some place in the log, plus its own changes that the copy doesn't yet include.** The saved copy only ever moves forward, and is the server's state at its position. Each of the device's own changes is shown once: from the queue until the copy includes it, then from the copy.

**A device's changes to one thing reach the server in the order they were made**, unless one was set aside and tried again later.

**When two changes touch the same thing, the one the server applies later wins**, by each field's rule:

| What                                              | Rule                                                                                                                  |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| A single value (title, a date, priority, status)  | The later one replaces the earlier                                                                                    |
| Notes and comment text                            | Merged by paragraph from what the writer started with; where both changed the same paragraph, the later one's is kept |
| Adding to notes                                   | Always kept                                                                                                           |
| Tags, checklist items, the order of a day's plan  | Each tag, item or move is its own change, so both are kept                                                            |
| A repeating task ticked twice in the app          | The second is refused: that day is already done. Anything written with it is kept                                     |
| An edit to something purged or out of sight       | Refused, and set aside with what was written                                                                          |
| An undo of something whose value is different now | Refused, saying who changed it                                                                                        |

**What a person wrote is kept**: in the record, in its history when replaced, or set aside when refused. The order of a day's plan has no history.

**What this model doesn't do:**

- It isn't "last made wins". An edit made on Monday and sent on Friday replaces one made and sent on Wednesday.
- A replaced value is pointed out only when it was someone else's. Your own, from another device, isn't yet; that's planned below.
- Changes made together, to several tasks, are separate changes.
- Undo checks the value, not the history: if something was changed and changed back, the undo goes ahead.
- An agent, or a session, that finishes a repeating task without naming a date does the next occurrence if someone has already done this one.
- Two processes using one agent's identity, editing the same notes without saying what they started from, can overwrite each other.
- After a restore, a queued undo that names a version can undo a different change.

This is the model Replicache uses: one order kept by the server, each device showing its own pending changes on top, and each answer from the server saying which of those changes it includes.

## The copy is saved only when whole

A page gives each record as it is now, which can be newer than the page's own position. So a copy saved part-way through several pages can already hold what a later page is about to report.

- **A catch-up is built in memory**: every page, any domain just joined, and, for a whole new copy, the feed read on from it to the end.
- **After fetching a joined domain, the feed is read again.** The catch-up ends only with a page that says "no more" and was asked for after the last domain was fetched.
- **Joining a domain replaces what the device holds for it.** The feed can pass over a removal made while the person was outside the domain.
- **It is shown and saved once**, at the position the last page gave, which is the end of the server's log at that moment.
- **So the saved copy is the server's state at its position.** A tab that opens at any moment starts from a copy like that.
- If the tab closes part-way, nothing was saved and the next tab starts from the old position.

This holds only if every value in a record that comes from another record gets a log row when it changes. One that doesn't today: a checklist item linked to a task. That's fixed on the server, below.

Today pages are saved as they arrive, and joining a domain saves three times.

## How a change finishes

**The feed read names the changes this device has marked as possibly sent.** The answer lists those the server has applied. The server reads that list in the same transaction as the page, so the two always agree.

**One transaction then saves the copy and deletes the listed changes from the queue.** So at every moment a change is either in the queue and not in the copy, or in the copy and not in the queue.

The save goes ahead only if:

- the position and the write number are what this tab last saw; and
- the queue holds no marked change that the read didn't ask about. Such a change may have been sent, by this tab or another, while the read was on its way. The tab then reads again.

A change not yet marked has never been sent, so the copy can't include it.

**The server's reply to a change** only records that it was answered, so it isn't sent again, or sets it aside if refused. If a later read asks about an answered change and the server doesn't have it (after a restore, say), it is sent again.

**Reading doesn't wait for sending.** A tab sends what it can, then reads the feed either way.

## How tabs share the database

IndexedDB runs read-write transactions that share a store one at a time, across all tabs, and each happens completely or not at all ([W3C IndexedDB](https://w3c.github.io/IndexedDB/)). The danger is a tab acting on something it read earlier. So every write checks what it relies on, in its own transaction.

| Operation               | Stores                      | Goes ahead only if                                                                                                   | Otherwise                                                                                        |
| ----------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Save a catch-up         | `records`, `meta`, `outbox` | Position and write number unchanged; no marked change the read didn't ask about                                      | Write nothing. Reload the copy and the queue, and read again                                     |
| Add a change            | `outbox`                    | Always. Its place in the order is set here: after every row in the store                                             |                                                                                                  |
| Mark as possibly sent   | `outbox`                    | The change is still there, and no earlier unanswered change to the same record, or one it relies on, is in the store | Don't send it. Read the queue and the write number again; never just drop the change from memory |
| Record a reply          | `outbox`                    | The change is still there. A refusal never replaces "answered"                                                       | Write nothing                                                                                    |
| Take back (undo unsent) | `outbox`                    | Never marked, and nothing later depends on it (built)                                                                | Queue an undo instead                                                                            |
| Read the queue          | `outbox`, `meta`            |                                                                                                                      | If the write number has changed, reload the copy in the same read                                |
| Open the app            | all three, read-only        |                                                                                                                      |                                                                                                  |

In the save, in order: remove the records of domains left or joined again and the comments of removed tasks, worked out from the stored rows; put the new records; set the position; raise the write number; delete the confirmed changes; clear "answered" on changes asked about and not confirmed.

- **A new change may wait for one save of the copy.** That's the cost of saving the copy and the queue together.
- **After a successful save, the tab's memory and the device hold the same copy and queue.**
- **The queue is never read on its own.** A tab showing an older copy must not lose a finished change from its queue before it has the newer copy.
- **A new change that relies on a record made by a queued change** is made again after a reload if that queued change has gone. The device's own rules then refuse it only if the record really isn't there.

Today the reply is a second way into the copy with no check, and a stored reply can bring back a removed task. That's a known bug.

## The life of a change

1. **Made.** Checked by the server's rules, saved in the queue, shown at once.
2. **Marked** as possibly sent, before the request goes out. From here it's never deleted as though unsent.
3. **Sent.** Two tabs may send the same change. The server applies each id once and gives both the same reply.
4. **Answered**, or set aside if refused.
5. **Finished**, when a feed answer lists it. It leaves the queue in the transaction that saves that answer.

Until then it's shown by the device's own rules, as it is offline today, including its effects on other records. That replaces `Settling`, and works in every tab and after a reload.

### Cases traced

| Case                                                                       | What happens                                                                                                           |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Reply lost                                                                 | The next feed read lists the change, and it's finished without being sent again                                        |
| A stored reply for a task since removed                                    | The reply doesn't touch the copy                                                                                       |
| A change made, and sent by another tab, while a feed read is on its way    | The save finds a marked change it didn't ask about, and the tab reads again                                            |
| A change that changed nothing                                              | Listed by its id like any other                                                                                        |
| A change set aside, but applied by a copy of the request that arrived late | The next read lists it; it leaves "Couldn't be sent"                                                                   |
| Try again on a change set aside                                            | Shown again from the queue. The copy can't already include it, or it would have been removed                           |
| A refusal arriving after a success                                         | The success stands                                                                                                     |
| Two tabs save at once                                                      | One wins. The other reloads and reads again                                                                            |
| A tab still showing an older copy                                          | It keeps applying the change, correctly, until it reads the queue, sees the write number has changed, and reloads both |
| Far behind, several pages to read                                          | Nothing is shown or saved until the last page, whose list is the one used                                              |
| A whole new copy                                                           | Fetched, then the feed read on to the end, then saved once with that page's list                                       |
| After a restore                                                            | The restored server lists the ids it has. The others stay queued and are sent again                                    |
| Undo after sending                                                         | An undo naming the change's id is queued. The server finds the version from the id, as now                             |
| A change sent directly, not queued                                         | Its reply is held in the tab's memory, and its id asked about, until a feed answer lists it                            |

## Refusals, Try again and Discard

- **A refused change is set aside** under "Couldn't be sent", with the reason and the writing kept, in every tab. A refusal that today drops the change with a notice does so only when the change holds no writing.
- **Try again** sends it under the same id. It's applied when it arrives, which may be after later changes to the same thing.
- **Discard** stops trying. If a copy of the request is still on its way, it can still apply. That's rare, shows in the record's history, and can be undone.
- **How long the server keeps ids:** at least as long as a device may hold an unsent change. Today they're kept for good, except those of purged tasks, where a late repeat is refused because the task is gone.

## What a tab does, and when

| Event                                                       | What the tab does                                                                                                                     |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Opens                                                       | Listens for messages, reads the database, shows it, then syncs if visible                                                             |
| Becomes visible, or is restored by the back button          | Opens a **new** live connection, reads the queue and the write number, sends, reads the feed, refreshes views that aren't in the copy |
| Becomes hidden                                              | Closes the live connection. Sends already under way finish. Nothing new starts                                                        |
| Comes online, or a retry is due                             | Reads the queue, sends, reads the feed. Hidden tabs do nothing                                                                        |
| The live connection says something changed                  | The same                                                                                                                              |
| Hears "look again", or 15 seconds have passed while visible | Reads the queue and the write number. If either has changed, the same                                                                 |
| A minute has passed while visible                           | Reads the feed, whatever else has happened                                                                                            |
| Writes to the queue or the copy                             | Sends "look again" to the other tabs                                                                                                  |

- **"Look again" is only a hint**, on a BroadcastChannel. A tab closed just after a change may never send it.
- **The server's "something changed" is only a hint too.** If it fails to send one, the minute's read catches up.
- **A new connection on return** matters most on the iPhone, where one left open in the background is reported to come back dead with no error.
- **The iPhone's installed app and Safari keep separate databases.** Each is its own device as far as this design goes.

## Restoring a backup

Rolling back a release restores the database dumped before the upgrade (`docs/releasing.md`). The log's id comes back with it. If the log then grows past where a device had read, the device would carry on without noticing.

- **Restoring gives the log a new id before the server starts.** This is a script, not a step to remember.
- **A device then finds its log can't go on**, and copies everything again. The answer lists which of its queued changes the restored server has; the rest are sent again.
- **Changes already finished are gone** if they were made after the backup. A restore loses what was confirmed since.
- **A queued undo that names a version number** may now name a different change. Accepted: it shows in history and can be undone.
- **Every page of a whole new copy must name the same log**, or it starts again.

## Rules that must always hold

Each gets a named test before the code changes.

1. A change shown as made is saved in the queue, or was refused where the person could see. Saved means the transaction completed.
2. A change leaves the queue only when a feed answer lists it, taken back before it was ever marked, dropped with a notice because it no longer applies and holds no writing, discarded, or on signing out after the person was told how many are unsent.
3. A change marked as possibly sent is never deleted as though unsent.
4. The server applies an id at most once.
5. The saved copy is the server's state at its position, and a change is in the queue or in the copy, never both and never neither. **Broken today by the stored reply.**
6. Changes to one record that were never set aside reach the server in the order their queueing transactions completed, and after any change they rely on. **Broken today when two tabs change one task at the same moment.**
7. A person's database only ever receives that person's records.
8. A visible tab that can reach the server comes to show the server's state plus this device's unsent changes within about a minute, without a reload.
9. What's shown includes each change's effects once.

## Accounts and versions

- **Switching account:** sending already names the expected person. The feed and the whole copy should too, and be refused on a mismatch.
- **Signing out** counts unsent changes just before it goes. A change made in another window in that instant would be lost; one person can't do that by hand.
- **The release that makes these changes raises the database's layout version.** Older builds write replies into the copy and delete rows on a reply. A tab on an older build is told to close the database and reloads. If it can't, the new one waits and says "Close Taxa's other tabs to finish updating". The upgrade keeps every row.
- **The server's part ships first**, and isn't rolled back past it.
- **Queued changes carry a format number that nothing reads.** A tab that finds a newer one should leave that change alone and update.

## Knowing when sync is stuck

Put off, as it doesn't bear on concurrent work. When it's built: a small report to the server, a standing notice when a change has been unsent for three days, and copying unsent changes as text.

## How others do it

| System                                                                                                                   | What it does                                                                                                                                                                                       | What we take                         |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| [Replicache](https://doc.replicache.dev/reference/server-pull)                                                           | Named changes replayed over a copy. Each pull returns the data and how far each client's changes have been applied, read in one transaction; the client drops those changes as it applies the data | How a change finishes                |
| [PowerSync](https://docs.powersync.com/architecture/consistency)                                                         | The copy moves only between whole, consistent points                                                                                                                                               | Saving the copy only when whole      |
| [Zero](https://zero.rocicorp.dev/docs/offline), from Replicache's authors                                                | Disconnects tabs hidden for five minutes                                                                                                                                                           | Letting hidden tabs go               |
| [Firestore](https://github.com/firebase/firebase-js-sdk/blob/main/packages/firestore/src/local/indexeddb_persistence.ts) | One primary tab, by a lease checked inside each protected write                                                                                                                                    | Checks belong inside the transaction |

Where Taxa differs on purpose: one queue shared by all tabs, so a closed tab's changes are sent by any other; ids instead of a counter per tab, as agents use them too, so the device names the ids it's asking about; and undo worked out by the server.

## Order of work

**First, bugs that exist whatever is done about tabs**, each with its failing test:

1. Notes sent with the wrong starting text, which can duplicate a paragraph on the server.
2. A refused change dropped although it holds writing.
3. A checklist item linked to a task not reaching devices when that task is done.
4. Undoing "made a task" when someone else has changed it since.
5. Two follow-on links set at the same moment making a loop.
6. A session's effect on a task decided from a status read before the task was locked.

**Then the design**, built straight through and released once:

1. **Tests for the nine rules**, with a test server that behaves like the real one: current values, membership, paging, lost replies, stored replies, refusals that later lift.
2. **Server:** the feed read takes the device's marked ids and lists those applied; the feed and whole copy tied to the person; the restore script.
3. **Order:** set when a change is queued, checked when it's marked.
4. **One save per catch-up:** reading again after a joined domain, joining replacing, removals from stored rows, every page of a whole copy naming the same log.
5. **The write number**, and reading the queue with it.
6. **Finishing:** the save that deletes listed changes; replies stop writing to the copy; `Settling` goes.
7. **Tabs:** "look again" messages, the 15-second check, the minute's read, a new connection on return, hidden tabs letting go.
8. **The layout version rise**, with the message for a blocked upgrade. Rehearsed with the old and new builds in one browser.
9. **Release.**
10. **Rewrite the parts of `docs/offline.md`** that describe a leader tab.

After the tab work: point out your own stale edits from another device; have a session name the day when it finishes a repeating task.

Put off: the report to the server, the stuck notice, copying unsent changes as text, the message after a restore, and the checks on the phone.

## Testing

- **A model of the protocol**, explored exhaustively within small bounds: one task, two tabs, up to two changes, an outside edit or removal, requests that arrive late or after their tab has closed, a server that refuses and then accepts, Try again, a change that changes nothing, a tab closing. It checks the tabs already open as well as a fresh one. It finds nothing under these rules, and finds a change shown twice when the save's check is switched off. It leaves out domains, whole new copies, restores and undo. A second small model covers leaving and rejoining a domain.
- **A reference check:** in random sequences, after every saved catch-up the saved copy equals a fresh whole copy from the server.
- **Fixed sequences** for each rule and each traced case, stopping after every completed write, then opening a fresh tab.
- **Two real pages on a real IndexedDB:** a refused save writes nothing, a save and a new change don't interleave, a blocked upgrade is seen.
- **Two real server connections** for the follow-on and session cases.
- **Old and new builds in one browser**, before the release.
- **A restore**, on a test server, with one queued id the backup has and one it doesn't.

## Still to find out

- [ ] How long does saving a whole copy take on the desktop, and how long does a new change wait behind it?
- [ ] Which other values in a record come from another record, as a linked checklist item's tick does?
- [ ] How many ids and log rows does the server hold, and how fast do they grow?
- [ ] Put off: the checks on the iPhone.

Building the design starts when the model, the reference check and the two-page test pass. The six bug fixes can start now.

## Decided by Matt, 2026-12-08

1. What matters most is a sensible model for concurrent work. Losing an offline edit in a rare edge case is acceptable.
2. Discard means "stop trying", and a refusal isn't made final on the server.
3. A restore loses changes confirmed since the backup. Restoring gives the log a new id.
4. The release makes tabs on the old build reload, and can ask for other tabs to be closed.
5. Signing out gets no "closing" state.
6. Your own stale edits from another device are to be pointed out, after the tab work.
7. Undoing "made a task" is to be refused when someone else has changed it since.
8. It's all built, then released once. Phone checks and reporting are put off.
9. The feed answer says which changes it includes, in place of a place on each reply.
10. The bugs that exist whatever is done about tabs are fixed first.
11. A change set aside and tried again is applied when it's tried.
12. Edge cases after restoring a backup are acceptable, such as a queued undo by version number hitting another change.
13. A session is to name the day when it finishes a repeating task, after the tab work.

## Decided against

| Idea                                                              | Why                                                                                                                                                                                          | What would reopen it                                                 |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| An owner tab, with or without forced takeover                     | Doesn't remove the need for checks, and adds ways for all syncing to stop                                                                                                                    | Duplicate work between visible windows causing a problem you can see |
| A SharedWorker or service worker that syncs                       | Another runtime to support; a service worker is stopped when idle                                                                                                                            | Moving to storage that allows only one writer                        |
| Each reply naming the change's place in the log (the fifth draft) | The reply and the feed then both say whether a change is in the copy, and every gap between them needed its own rule: changes that change nothing, changes set aside, lost replies, restores | Never                                                                |
| An interim fix to the stored reply before the rest                | No check on the reply alone is right; the feed has to say                                                                                                                                    | Never                                                                |
| The reply carrying every affected record                          | Replies would still write to the copy outside the feed's order                                                                                                                               | Finishing through the feed proving too slow on screen                |
| Making a refusal final for its id                                 | Needs a second server transaction, a different rule for agents, and new ids threaded through dependent changes and queued undos                                                              | A discarded change being seen to apply                               |
| Carrying on when another tab has saved the same position          | Two tabs can hold different contents for one position                                                                                                                                        | Reloads proving slow. Then a smaller reload, not skipping it         |
| Keeping the queue and the copy in separate transactions           | A change could then be in both or neither for a moment                                                                                                                                       | A new change waiting too long behind a save                          |
| A "closing" state when signing out                                | Guards against signing out and editing in another window in the same instant                                                                                                                 | Shared devices                                                       |
| Sends refused unless they name the current log                    | Sending to a restored server is what recovers a change it lost                                                                                                                               | A restore being seen to cause harm that way                          |
| Renaming a tag offline                                            | A new feature, not needed for safe syncing                                                                                                                                                   | Wanting it                                                           |

Sources and earlier research are in the repo under `docs/research/`. The review behind this draft is `multi-tab-design-review-3.md`, and its models are `multi-tab-model-sixth-draft.mjs` and `multi-tab-model-leave-rejoin.mjs`.
