# Taxa: syncing from several tabs

> **Shelved, 10 December 2026.** `main` was put back to v0.17.0's code. The
> offline app this design would change is on the `offline-shelved` branch, as
> are the fixes for the two bugs listed at the end (`b718170`) and the model
> scripts named below (`docs/research/*.mjs`, `*-model.ts`).

**Status, 2026-12-09: on hold. Not built, and not yet shown correct.** This is the best design so far: the sixth draft with thirteen changes from its third outside review. Each of three outside reviews found new faults. The last one kept the central mechanism and found faults around it. Nobody has reviewed or modelled the design as written here. Bugs in the current app are being fixed separately; the two that were waiting on this design are listed at the end.

## Summary

Every visible tab syncs for itself. No tab is in charge. What keeps tabs from harming each other is checked inside database transactions and on the server.

1. **The feed answer says which of this device's changes it includes.** One transaction saves the copy and removes those changes from the queue. The server's reply to a change never writes to the copy.
2. **The copy is saved only when it is whole:** after the last page of a catch-up, in one write.
3. **A tab that loses a save reloads from the device.** It never carries on with what it had in memory.
4. **The device's changes are sent one at a time, in the order made**, whichever tab made them.
5. **Hidden tabs let go.** Coming back into view opens a new live connection and catches up.
6. **Tabs tell each other to look again**, check for themselves every 15 seconds while visible, and read the feed every minute.
7. **Restoring a backup gives the server's log a new id**, so every device notices.

## The parts

One IndexedDB database per person holds:

- **The copy** (`records`): everything the person can see, as the server last sent it.
- **The position** (`meta`): which server log the copy follows (`feedId`), how far it has read (the cursor), and a write number that goes up with every save of the copy.
- **The queue** (`outbox`): changes made on this device, each a row with its own id.

The **feed** is the server's log of changes, read from a position onwards. Each page gives the records that changed, as they are now. The screen shows the copy with the queue's changes applied on top, in order.

## The model for concurrent work

**The server decides.** Every change, from any tab, device, agent or person, is applied by the server one at a time. Each takes effect at one place in the server's log, and that order is the only order there is. Clocks never order anything.

**Each change is all or nothing**, and applied at most once, however often it's sent, as long as it carries an id.

**A device shows the server's state at some place in the log, plus its own changes that the copy doesn't yet include.** Each of its own changes is shown once: from the queue until the copy includes it, then from the copy.

**When two changes touch the same thing, the one the server applies later wins**, by each field's rule:

| What                                              | Rule                                                                                                                  |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| A single value (title, a date, priority, status)  | The later one replaces the earlier                                                                                    |
| Notes and comment text                            | Merged by paragraph from what the writer started with; where both changed the same paragraph, the later one's is kept |
| Adding to notes                                   | Always kept                                                                                                           |
| Tags, checklist items                             | Each tag or item is its own change, so both are kept                                                                  |
| The order of a day's plan                         | Each move is its own change, once the app sends moves. Today it sends the whole order, so the later one wins          |
| A repeating task ticked twice in the app          | The second is refused: that day is already done. Anything written with it is kept                                     |
| An edit to something purged or out of sight       | Refused, and set aside with what was written                                                                          |
| An undo of something whose value is different now | Refused, saying who changed it                                                                                        |

**What a person wrote is kept**: in the record, in its history when replaced, or set aside when refused. Two things have no history: the order of a day's plan, and a session's notes.

**What this model doesn't do:**

- It isn't "last made wins". An edit made on Monday and sent on Friday replaces one made and sent on Wednesday.
- A replaced value is pointed out only when it was someone else's, not when it was your own from another device.
- Changes made together, to several tasks, are separate changes.
- Undo checks the value, not the history: if something was changed and changed back, the undo goes ahead.
- An agent, or a session, that finishes a repeating task without naming a date does the next occurrence if someone has already done this one.
- After a restore, a queued undo that names a version can undo a different change.

## The copy is saved only when whole

A page gives each record as it is now, which can be newer than the page's own position. So a copy saved part-way through several pages can already hold what a later page is about to report.

- **A catch-up is built in memory**: every page, any domain just joined, and, for a whole new copy, the feed read on from it to the end.
- **Leaving and joining apply to what's being built**, in the order the feed gives them, including records fetched earlier in the same catch-up.
- **Joining a domain replaces what the device holds for it.** The feed can pass over a removal made while the person was outside.
- **After fetching a joined domain, the feed is read again.** The catch-up ends only with a page that says "no more" and was asked for after the last domain was fetched.
- **It is shown and saved once**, at the position the last page gave.
- **A catch-up that changes nothing writes nothing**, and raises no number.
- **A record this build can't read** is stored as it came, and any older value of it is removed from what's shown.

This makes the saved copy the server's state at its position only if every value in a record that comes from another record gets a log row when it changes. Known ones: a checklist item linked to a task (fixed), and a session's items, which leave out tasks the person can't see (being fixed by holding ids and joining on the device). Nobody has listed the rest.

## How a change finishes

**The feed read names the changes this device has marked as possibly sent.** The answer lists those the server has applied. The server reads that list in the same repeatable-read transaction as the page, so the two agree. The ids go in the request's body, and the read isn't announced as a change.

**One transaction then saves the copy and deletes the listed changes from the queue.** So a change is either in the queue and not in the copy, or in the copy and not in the queue.

The save goes ahead only if:

- the position and write number are the ones this sync started from; and
- the queue holds no marked change that the read didn't ask about. Such a change may have been sent while the read was on its way. The tab then reads again.

A change not yet marked has never been sent, so the copy can't include it.

**The server's reply to a change** only records "answered", so it isn't sent again, or sets it aside if refused. If a later read asks about an answered change and the server doesn't have it (after a restore), it's sent again.

**The server keeps the id of every change it has applied**, including for purged records, without their content.

**Reading doesn't wait for sending.** A tab sends what it can, then reads either way.

## How tabs share the database

IndexedDB runs read-write transactions that share a store one at a time, across all tabs, and each happens completely or not at all. A transaction's stores are fixed when it opens. Every write checks what it relies on, in its own transaction.

| Operation                 | Stores               | Goes ahead only if                                                                                         | Otherwise                                                                             |
| ------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Save a catch-up           | all three            | Position and write number are those the sync started from; no marked change the read didn't ask about      | Write nothing. Reload from the device and read again                                  |
| Add a change              | `outbox`             | Always. Its place in the order is set here: after every row in the store                                   |                                                                                       |
| Mark as possibly sent     | `outbox`             | The change is there, not set aside and not answered; and no earlier change is unanswered and not set aside | Don't send it. Reload from the device                                                 |
| Record "answered"         | `outbox`             | The change is there                                                                                        | Write nothing                                                                         |
| Set aside after a refusal | `outbox`             | The change is there, not answered, and the refusal is for its current attempt                              | Write nothing                                                                         |
| Try again                 | `outbox`             | The change is set aside                                                                                    | Clears it and raises its attempt number, with the changes that relied on it, together |
| Discard                   | `outbox`             | The change is there                                                                                        | Removes it and the changes that relied on it, together                                |
| Take back (undo unsent)   | `outbox`             | Never marked, and nothing later depends on it (built)                                                      | Queue an undo instead                                                                 |
| Any read                  | all three, read-only |                                                                                                            | Reads the copy only if the write number has changed                                   |

- **In the save, in order:** remove stored records that the built copy no longer has; put the new ones; set the position; raise the write number; delete the confirmed changes; clear "answered" on changes asked about and not confirmed. The tab then takes the queue as stored.
- **A sync fixes the position and write number it expects when it starts.** If the tab reloads meanwhile, the older sync's save is still refused.
- **When the write number changes, a tab reloads from the device.** It reads the server only if the queue has something to send or a hint says something changed.
- **A new change may wait for one save of the copy.**

## Sending order, and changes set aside

- **One order for the whole device.** Only the earliest change that is neither answered nor set aside may be marked and sent. A change sent directly, without queueing, waits until the queue has been sent.
- **A change the server can't be reached for holds the ones behind it.** A refused one is set aside and doesn't.
- **Try again** sends under the same id. It's applied when it arrives, which may be after later changes to the same thing. A refusal from an earlier attempt is ignored; a success from any attempt counts.
- **Discard** stops trying. A copy of the request still on its way can still apply.
- **A change that relies on a queued creation since taken back** is sent, refused, and set aside with its writing.

Until a change finishes it's shown by the device's own rules. The device works out some effects on other records (a session moving its tasks). Two it doesn't: the task made from a checklist item, and the comment sent with a status change. Those appear when the server has made them.

## What a tab does, and when

| Event                                                       | What the tab does                                                                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Opens                                                       | Listens for messages, reads the database, shows it, then syncs if visible                                                |
| Becomes visible, or is restored by the back button          | Opens a new live connection, reloads if the write number changed, sends, reads the feed                                  |
| Becomes hidden                                              | Closes the live connection. Starts nothing new. Sends under way may or may not finish; another tab resends from the mark |
| Comes online, or a retry is due                             | Sends, reads the feed. Hidden tabs do nothing                                                                            |
| The live connection says something changed                  | The same                                                                                                                 |
| Hears "look again", or 15 seconds have passed while visible | Reads the queue and the write number. Reloads if the number changed; sends if there's something to send                  |
| A minute has passed while visible                           | Reads the feed                                                                                                           |
| Saves a catch-up that moved the copy                        | Refreshes views that aren't in the copy (timelines, tags, domains)                                                       |
| Writes to the queue or the copy                             | Sends "look again" to the other tabs                                                                                     |

"Look again" and the server's "something changed" are hints. Missing either is covered by the timers.

## Restoring a backup, accounts and the upgrade

- **Restoring gives the log a new id before the server starts**, by a script. A device then copies everything again; the answer lists which of its queued changes the restored server has, and the rest are sent again. Changes finished after the backup are gone.
- **Every write, every feed read and every kept answer names the person** it's for, and is refused on a mismatch.
- **The release raises the database's layout version.** Older builds write replies into the copy. A tab on an older build is told to close the database and reloads. If the new one is still waiting after five seconds, timed from when it asked, it says "Close Taxa's other tabs to finish updating".
- **The upgrade doesn't trust the old copy**, which the old reply bug may have left wrong. It's shown, but the first sync replaces it whole. The queue and drafts are kept, and "claimed" becomes "marked".
- **The server's part ships first.**

## Rules that must hold

1. A change shown as made is saved in the queue, or was refused where the person could see.
2. A change leaves the queue only when a feed answer lists it, taken back before it was ever marked, dropped with a notice because it no longer applies and holds no writing, discarded, or on signing out after the person was told how many are unsent.
3. A change marked as possibly sent is never deleted as though unsent.
4. The server applies an id at most once.
5. The saved copy is the server's state at its position, given the condition on values from other records. A change is in the queue or in the copy, never both and never neither.
6. A device's changes that were never set aside reach the server in the order made.
7. A person's database only ever receives that person's records.
8. A visible tab that can reach the server comes to show the server's state plus this device's unsent changes within about a minute, as long as changes aren't arriving faster than it can read them.
9. What's shown includes each change's effects once, for the effects the device can work out.

## What's checked, and what isn't

**Checked by a model** (`docs/research/multi-tab-model-sixth-draft.mjs`; run with `nix develop -c node <file> '<bounds>'`): the sixth draft's finishing rule, explored exhaustively within small bounds. One task, two tabs, up to two changes, an outside edit or removal, requests that arrive late or after their tab closed, a server that refuses and then accepts, Try again, a change that changes nothing, a tab closing. It checks open tabs as well as a fresh one. Six runs of up to 903,560 states found nothing. Four larger runs were cut off at 1,500,000 states with nothing found. With the save's "marked change not asked about" check switched off, it finds a change shown twice, so it can see that kind of fault.

**In that model:** lost replies, stored replies, late requests, changes that change nothing, changes set aside and tried again, two tabs saving at once, a tab still on an older copy.

**Checked by smaller models:** leaving and rejoining a domain across pages (`multi-tab-model-leave-rejoin.mjs`: joining must replace); the outside reviewer's catch-up and ordering checks (`multi-tab-external-review-3-model.ts`: per-record ordering reverses 10 of 20 schedules; one order for the device reverses none).

**Not in any model:** the thirteen changes in this version, including one order for the device, attempt numbers, the upgrade, and reading all three stores; more than one record; effects on other records; whole new copies; restores; undo as a queued change; Discard; direct sends; more than two tabs.

**Never verified by anyone:**

- Anything in a real browser: that IndexedDB behaves as the models assume, timings, a blocked upgrade.
- Anything on the iPhone, including whether the live connection survives backgrounding.
- How long saving a whole copy takes, and how long a new change waits behind it.
- That the server's feed page and its list of applied ids agree, since that read isn't built.
- Which values in records come from other records, beyond the two named.
- The old-and-new-build cutover, and a restore.

## Open questions for Matt

Each stands alone. None is answered here.

1. **One sending order for the whole device.** Today each tab sends its own view of the queue. The design sends strictly one change at a time, oldest first, across all tabs. The effect you'd see: if one change can't reach the server (offline, or the server failing), everything made after it waits behind it, even changes to other tasks. A change the server refuses doesn't hold the others up. The alternative is to work out which changes affect which records and let unrelated ones pass, which is where the last review found a fault. Is the strict order acceptable?

2. **A full re-fetch after the release.** The current app has a bug that can leave a removed task in a device's copy. The new build can't tell whether a device's copy is affected. The design has each device fetch everything again on its first sync after the release, showing the old copy until then. The cost is one slower first sync per device. The alternative is to trust the old copy and risk carrying a wrong record forward for good. Is the re-fetch acceptable?

3. **History for session notes.** Tasks and comments keep a history, so when one edit replaces another the old text can be put back. A session's closing note has none. If you edited the same paragraph of a session note on two devices, the later one would replace the earlier with no way to recover it. Giving sessions a history is new work on the server. Should session notes get a history, or is that loss acceptable?

4. **Changes made during sign-out.** Sign-out counts unsent changes, asks if any would be lost, ends the session on the server, then deletes the device's database. Ending the session is a network request and can take seconds. A change made in another window during that time is deleted without being asked about. You decided against a "closing" flag for this. A different option: if sign-out finds a change it didn't ask about, keep the queue for your next sign-in, as is already done for 30 days when a session lapses. Should it do that, or delete as now?

5. **Events when deleting a domain.** A domain can be deleted only when it has no tasks. Events aren't counted, so a domain with events can be deleted, and devices then disagree about whether those events exist. Should events block deleting a domain as tasks do, or be deleted with it, or something else?

6. **Comment drafts in two tabs.** An unposted comment is saved as a draft so a reload doesn't lose it. There's one draft slot per task. If two tabs each have a different comment half-written on the same task, only the last one typed in survives a reload, and posting one clears the slot for both. Should each tab keep its own draft, or is that acceptable?

7. **Rare server races.** The review found four cases where two requests arriving at the same instant leave the server in a state neither would alone: filing a task into a domain as it's deleted; two tag renames crossing; a session and a task change blocking each other until one is retried; a domain created twice after a crash losing its reply. Each needs exact timing and none loses writing. Should these be fixed with the other current-app bugs, or left?

## Picking this up

1. Get answers to the questions above; 1 and 2 shape the design.
2. Extend the sixth-draft model with the changes in this version: one order for the device, attempt numbers on refusals, a save refused when the sync's starting position has moved. Rerun it. Add a second record with an effect, so order across records is in the model.
3. Before any design code, run the two-page test on a real IndexedDB: a refused save writes nothing; a save and a new change don't interleave; time a whole-copy save.
4. Write the reference check: after every saved catch-up, the saved copy equals what the server would give at that same moment.
5. Then build in this order: server feed read with ids; order in the queue; one save per catch-up; the write number; finishing; tabs; the layout rise with the full re-fetch; release once.
6. Treat a new fault as a reason to change one rule and rerun the model, not to redraft.

## Decided by Matt

1. What matters most is a sensible model for concurrent work. Losing an offline edit in a rare edge case is acceptable, as are edge cases after a restore.
2. No owner tab.
3. Discard means "stop trying"; a refusal isn't made final on the server.
4. A restore loses changes confirmed since the backup, and gives the log a new id.
5. The release makes tabs on the old build reload, and can ask for other tabs to be closed.
6. Signing out gets no "closing" state.
7. The feed answer says which changes it includes.
8. A change set aside and tried again is applied when it's tried.
9. Built straight through and released once. Phone checks and reporting are put off.
10. Later: point out your own stale edits from another device; a session names the day when it finishes a repeating task.
11. 2026-12-09: the design is on hold; bugs in the current app are fixed first.

## Decided against

| Idea                                                          | Why                                                                                                                  |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| An owner tab, a SharedWorker or a service worker that syncs   | Doesn't remove the need for checks, and adds ways for all syncing to stop                                            |
| Each reply naming the change's place in the log (fifth draft) | The reply and the feed then both say whether a change is in the copy, and every gap between them needed its own rule |
| The reply carrying every affected record                      | Replies would still write to the copy outside the feed's order                                                       |
| Making a refusal final for its id                             | Needs new ids threaded through dependent changes and queued undos                                                    |
| Carrying on when another tab has saved the same position      | Two tabs can hold different contents for one position                                                                |
| The queue and the copy saved in separate transactions         | A change could be in both or neither for a moment                                                                    |
| Ordering changes per record                                   | Misses effects on other records                                                                                      |

## Two bugs in the current app that were waiting on this

- A stored or late reply can bring back a removed task.
- Two tabs can send changes to one task out of order.

Each has a small fix in today's code that doesn't depend on this design. They were proposed on 2026-12-09 and aren't built.

Earlier drafts, reviews, research and models are in `docs/research/`.
