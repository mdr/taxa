# Concurrent work across tabs and devices: analysis of the fourth draft

## Summary

**Today's code (`8929168`): yes.** Ordinary concurrent use of two tabs can leave the device's copy wrong for good, and can send two changes to the server in the wrong order. Nothing made on the device is lost, and the server itself is never left inconsistent.

**The fourth draft: no, once two additions below are made.** Within the bounds I could model, I found no interleaving of tabs, replies, feed reads, closes and outside edits that leaves anything inconsistent, lost or shown wrongly. The draft as written still had one known gap; one extra rule closes it entirely.

**What the model showed**

- The late-reply bug needs no late reply. A repeated request gets the server's stored answer, which can be older than the device's copy.
- So the interim fix I gave last time (compare positions when saving a reply) does not work. The model still fails with it. Please don't build it.
- A tab can read the feed while one of its own changes is unsent, if the change was made part-way through a sync. That is the real route to the "shown twice" gap, in today's code and in the draft.

**Hazards that matter**

1. Today: a removed task comes back on the device and stays. Fixed by the draft.
2. Today: two tabs can send two changes to one task out of order. Fixed by the draft.
3. Across devices: a stale offline edit to a single-value field replaces a newer one, because the server orders by arrival. If both edits are your own, from different devices, nothing flags it. The old value is in the task's history.
4. Undoing "made a task" removes it even if someone else has changed it since.

**Hazards I'd accept**

- Brief wrong displays in today's code; the draft removes them.
- The stale-edit rule itself, which is the model Figma and Linear use.
- An edit landing on a task someone has binned.

**Decisions for Matt**

1. **Add one rule to the draft:** a feed answer is used only if, when it arrives, the queue holds no unanswered change. This closes the last gap, and decision 4 of 2026-12-08 ("accept the rare double display") is no longer needed. Recommend yes.
2. **Flag your own stale edits from another device** the way someone else's are flagged. Needs a device id on each change. Recommend yes, after the tab work.
3. **Refuse undoing "made a task" when someone else has changed it since.** Recommend yes, small, any time.
4. **One release, no interim fix.** Build the draft straight through and release once with the layout version rise. Recommend yes; the fix-now step is wrong anyway.

---

## 1. The model

**Shared state**

| Where                            | What                                                                                                                                 | Who writes it                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Server                           | Records with a version, a history of each record's changes, one numbered log of every change, and the ids of changes already applied | Every device, agent and person, one transaction per change |
| Device (one database per person) | The copy with its position; the queue of this device's changes                                                                       | Every tab of that browser                                  |
| Tab                              | The copy and queue it last read; what it is waiting on                                                                               | That tab                                                   |

**What is atomic**

- **On the server:** one change. It claims its id, locks its record, applies the kind's rules, writes history and log rows, and commits or does nothing (`packages/server/src/kinds/apply-op.ts:241-277`; the lock is at `packages/server/src/tasks/task-store.ts:32-35`). [traced]
- **On the device:** one database transaction.
- **Not atomic:** anything spanning a request, or two transactions.

**What orders changes**

- The server's log. A change takes effect at one point in it, and the numbers commit in order (`packages/server/src/changes/change-log.ts:63-86`).
- Changes from one device should arrive in the order made. Clocks never order anything.

**What each party is guaranteed**

| Party                | Guarantee                                                                                              | Today                                                 | Draft |
| -------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- | ----- |
| Server               | Its state is the result of applying accepted changes one at a time, in log order; each id at most once | Yes                                                   | Yes   |
| Device's saved copy  | Exactly the server's state at its position, and the position never goes back                           | No (hazards 1, and saves part-way through a catch-up) | Yes   |
| Tab's screen         | The copy plus this device's unfinished changes, each once                                              | No, briefly                                           | Yes   |
| Device's own changes | Sent in the order made                                                                                 | No (hazard 2)                                         | Yes   |
| Convergence          | Once everything is sent and read, every tab and device shows the server's state                        | No (hazard 1)                                         | Yes   |

**Which known model.**

- It matches server reconciliation: the server holds the one true order, and clients show the server's state with their own pending changes applied again on top. Replicache and Linear work this way, and Weidner's survey describes it ([Weidner](https://mattweidner.com/2024/06/04/server-architectures.html), cited in `docs/offline.md`; not re-read this round).
- In the draft each copy is a snapshot at a log position that only moves forward. That gives monotonic reads, read-your-own-writes through the queue, and writes in order per device.

**Where it falls short**

- It is not "last made wins". The last to arrive wins.
- A change does not check what it was based on, except text, undo, and a repeating task's date. The web app sends no `If-Match` (`packages/server/src/kinds/ops-routes.ts:39`).
- Several changes made together (a bulk action) are separate changes and can be interleaved with others.

---

## 2. Concurrent edits from different devices

All traced in code. None is model-checked: the model's "someone edits" stands in for any other device.

| Case                                           | What the server does                                                                                                                                                                                                            | Old value recoverable?       | Person told?                                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Same single-value field (title, due, priority) | Later arrival wins                                                                                                                                                                                                              | Yes, in the record's history | Only if the other change was by another person or agent (`packages/server/src/kinds/op-replaced.ts:34-36`). Your own other device: no |
| Different fields                               | Both hold                                                                                                                                                                                                                       | n/a                          | n/a                                                                                                                                   |
| Notes or a comment's text, set whole           | Merged by block from what the writer started with. Where both changed the same block, the later arrival's block wins (`packages/server/src/kinds/op-text-merge.ts:90-101`)                                                      | Yes                          | As above                                                                                                                              |
| Notes appended to                              | Always holds; applied to whatever is there (`packages/shared/src/tasks/kind/task-operations.ts:105`)                                                                                                                            | n/a                          | n/a                                                                                                                                   |
| Status                                         | The status fields change together; later arrival wins the group (`packages/shared/src/tasks/kind/task-fields.ts:40-41`)                                                                                                         | Yes                          | As above                                                                                                                              |
| Ticking a repeating task on two devices        | The web app names the date it saw. The second is refused as already done and dropped with a notice (`packages/web/src/tasks/changes/task-changes-service.ts:171-178`; `packages/shared/src/tasks/kind/task-repeating.ts:95-99`) | n/a                          | Yes                                                                                                                                   |
| Tags                                           | Added and removed one by one, so both hold. Add against remove of the same tag: later wins                                                                                                                                      | Yes                          | As above                                                                                                                              |
| Checklist                                      | Each item changed by its id. A change to an item since removed is refused (`packages/shared/src/tasks/kind/task-checklist.ts:30`)                                                                                               | The writing is kept          | Yes, under "Couldn't be sent"                                                                                                         |
| Order in a day's plan                          | A move sets one task's position, so two moves both hold. Setting the whole order: later wins                                                                                                                                    | No history for day plans     | No                                                                                                                                    |
| Edit against bin                               | Both apply. The edit lands on the binned task (the lookup doesn't exclude binned tasks, `task-store.ts:20-27`)                                                                                                                  | Yes, by restoring            | No                                                                                                                                    |
| Edit against purge, or a move out of sight     | The edit is refused as not found. It is set aside with its writing, or dropped with a notice if it had none                                                                                                                     | The writing                  | Yes                                                                                                                                   |
| Undo against a later edit                      | Refused if any field it changed no longer holds what it set; the message says who changed it (`packages/shared/src/kinds/revert.ts:41-48`, `packages/server/src/kinds/op-undo.ts:52-63`)                                        | n/a                          | Yes                                                                                                                                   |
| Undo of "made a task" against a later edit     | Not checked. The task is removed, and not to the bin (`revert.ts:79-80`)                                                                                                                                                        | Only by redoing              | No                                                                                                                                    |
| Domain membership                              | Can't change yet, except by creating or deleting a domain                                                                                                                                                                       |                              |                                                                                                                                       |
| Changes arriving after weeks offline           | Applied on arrival like any other. `madeAt` sets times such as "done at", never order (`apply-op.ts:41-46`)                                                                                                                     | Yes                          | As the first row                                                                                                                      |

**Hazards here**

- **A. A stale edit of your own wins silently.** Phone offline, title changed Monday. Laptop changes it Wednesday. Phone syncs Friday: Monday's title replaces Wednesday's. If the Wednesday change were someone else's, it would be recorded as replaced. Because it is yours, it isn't. Both versions are consistent everywhere; nothing is lost from history. Likely enough to happen with a phone and a laptop. Smallest fix: give each device's database an id, send it with each change, store it in history, and count "another device" as someone else in `replacedSince`.
- **B. Undo of "made a task" ignores later changes.** Rare, since that undo usually follows at once. Smallest fix: refuse it when the history shows a later change by anyone else.
- **C. An agent finishing a repeating task without a date** does the next occurrence if someone already did this one (`task-operations.ts:127-131`). The web app avoids it; agents can use `If-Match`. I'd accept it and say so in the agents' docs.
- **Not traced:** a session finishing a repeating task sends a plain "done" as its effect (`packages/server/src/sessions/session-effects.ts:47`). I did not follow whether two devices finishing the same session item can do two occurrences. Worth one test.

---

## 3 and 4. Interleavings within one browser, alone and with outside edits

### The model

A script explores every interleaving within bounds.

- File: `/private/tmp/claude-502/-Users-matt-repos-mdr-tasky/4c3612d3-f1b8-4934-8bba-d7e526414cc0/scratchpad/fable-review/model/model.mjs`
- Run: `nix develop -c node model.mjs <today|fix|draft> '<bounds as JSON>'` from the repo. Outputs are in the same folder as `out-*.txt`.
- **What it models:**
  - Two tabs sharing one database, with each database transaction and each request as a separate step.
  - A server that applies an id once and stores its reply.
  - A feed that returns the record as it is now, with paging.
  - Replies and feed answers that arrive late or not at all.
  - A tab closing and reopening at any step.
  - Taking back an unsent change.
  - Someone else editing or removing the task.
- **What it checks at every state:**
  - the saved copy against the server's state at its position;
  - each tab's screen for a change shown twice or missing;
  - the order the server applied the device's changes;
  - whether, if every tab then died and a fresh one synced to the end, the copy matches the server and no change is lost or stuck.
- **It finds the known bug** under today's rules, so its passes mean something.

**What it leaves out** (traced where noted):

- more than one record, and effects on other records;
- domains and leaving them (traced last round);
- whole new copies and restored backups (traced last round);
- undo as a queued change, Try again and Discard;
- refusals other than "the task is gone";
- changes sent directly without queueing;
- more than two tabs, two device changes, two losses, one close, and two syncs per tab.

It also assumes the server's transactions and IndexedDB's behave as documented.

### Results [model-checked]

| Rules                                                           | Bounds                                                             | States                                 | Result                                                            |
| --------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------- | ----------------------------------------------------------------- |
| Today                                                           | 1 change, 1 removal, 1 lost reply, 1 sync per tab                  | 2,285, exhaustive                      | Lasting wrong copy; shown twice; own change missing               |
| Today                                                           | 2 changes, 1 removal, 1 loss, 1 take-back, 2 syncs                 | 457,639, exhaustive                    | The same, plus changes applied out of order                       |
| Today plus a reply written only if its place is past the copy's | 1 change, 1 removal, 1 loss                                        | 2,219, exhaustive                      | No lasting fault; the brief ones remain                           |
| Draft as written, without the re-check rule                     | 1 change, 1 removal, 1 loss                                        | 3,756, exhaustive                      | Shown twice                                                       |
| Draft saving page by page (the third draft)                     | 1 change, 1 removal, 1 edit, pages of one row                      | 243,705, exhaustive                    | Saved copy wrong for its position; an answered change shown twice |
| **Draft with the re-check rule**                                | 1 change, 1 removal, 1 loss, 1 close, 2 syncs                      | 127,571, exhaustive                    | **None**                                                          |
| **Draft with the re-check rule**                                | 2 changes, 1 removal, 1 loss, 2 syncs                              | 451,678, exhaustive                    | **None**                                                          |
| **Draft with the re-check rule**                                | 2 changes, 1 outside edit, 2 losses, 1 take-back, pages of one row | 1,423,401, exhaustive                  | **None**                                                          |
| Draft with the re-check rule                                    | 2 changes, removal, edit, loss, close, take-back, pages of one row | 2,500,000, **cut off, not exhaustive** | None found                                                        |

An earlier version of "today plus fix" that compared positions for equality still failed with the lasting fault.

### Hazards

| #   | Shortest sequence                                                                                                                                                                                                                                                    | Where                                                     | How likely                                    | Result                                                                                  | Fix or accept                      |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------- |
| 1   | Tab A finishes sending and asks for the feed. A change is made in A. Tab B sends it. Someone removes the task. A's feed answer says "gone" and A saves it. Any tab then sends the change again and gets the stored answer, which writes the old task back (11 steps) | Today                                                     | Rare: the removal has to fall in the window   | **Lasting wrong copy**, until that task changes again                                   | Fixed by the draft. No interim fix |
| 2   | A and B each make a change to one task. A marks its change. B marks and sends its later change before A's request goes (10 steps)                                                                                                                                    | Today (`packages/web/src/store/outbox/outbox.ts:270-277`) | Rare: two windows, same task, same moment     | The older change is applied last. Consistent everywhere, but the wrong one wins         | Fixed by the draft's order rule    |
| 3   | A change is made in A during a sync. B sends it. A's feed answer already includes it while A still holds it as unsent (10 steps)                                                                                                                                     | Today; draft without the new rule                         | Uncommon                                      | **Shown twice**, until A hears the reply; while offline, until it reconnects            | Closed by the new rule             |
| 4   | A makes a change. B sends it and saves the reply. A re-reads the queue: the change is gone, and A's copy doesn't have it yet (8 steps)                                                                                                                               | Today (`outbox.ts:158-173`)                               | Fairly common with two windows                | **Own change disappears** for one request                                               | Fixed by the draft                 |
| 5   | A tab reads the copy and the queue in two reads; a reply is saved between (`packages/web/src/store/store-service.ts:362-366`)                                                                                                                                        | Today                                                     | Uncommon                                      | As 4, at opening                                                                        | Fixed by the draft                 |
| 6   | A page saved part-way through a catch-up holds a record newer than its position                                                                                                                                                                                      | Today; third draft                                        | Only when more than 1,000 changes are waiting | Today: nothing visible. With finishing by position: wrong copy and a change shown twice | The draft's single save            |

Two tabs plus an agent editing the same task is the model's "someone edits" case. Under the draft's rules it produced no violation.

---

## What this means for the design

**Must change**

1. **Add the re-check rule.** When a feed answer arrives, the tab reads the queue and the write number in one read.
   - Write number changed: reload both and start again.
   - Any unanswered change not set aside: throw the answer away, send, and read the feed again.
   - Otherwise: show and save, using the queue just read.

   Why it is enough: a change the server has applied was in the queue before it was sent, so it is always visible at this read. PowerSync has the same rule: "While mutations are present in the upload queue, the client does not advance to a new checkpoint" ([PowerSync](https://docs.powersync.com/architecture/consistency)) [sourced].

2. **Say outright that a missing row at marking means "read the queue and the write number again"**, never "drop it from memory". My first model run did the latter and lost a change from the screen.
3. **Drop the interim late-reply fix.** It needs the change's place on the reply to be right, which is the draft's own mechanism.

**Can be cut or put off, as it doesn't serve this goal**

- The report to the server, the three-day notice and "copy unsent changes as text". Useful; not concurrency.
- Phone tests, which Matt has put off. Nothing in the concurrency argument rests on them. What stays unverified is whether the live connection survives backgrounding.
- The count of "shown twice" in the report, and the "feed naming changes" idea. The re-check rule replaces both.
- The message for a restore. The new log id on restore stays.

**Keep, though small:** the 15-second check, a new connection on return, and tying the feed to the person. Each serves convergence or rule 7.

**The layout release.** Still right, and simpler: one release. With no interim fix, nothing separate is released first. The layout version rises once, and old tabs are shut out before any new-style row exists. The server's part still goes first in that release, and the cutover rehearsal stays.

---

## Replacement text for `docs/multi-tab-sync.md`

New section, after "The parts":

```markdown
## The model for concurrent work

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
| A repeating task ticked twice                    | The second is refused: that day is already done                                                                           |
| An edit to something purged or out of sight      | Refused, and set aside with what was written                                                                              |
| An undo of something changed since               | Refused, saying who changed it                                                                                            |

**Nothing a person wrote is lost.** A replaced value stays in the record's history.

**What this model doesn't do:**

- It isn't "last made wins". An edit made on Monday and sent on Friday replaces one made and sent on Wednesday.
- A replaced value is pointed out only when it was someone else's. Your own, from another device, isn't yet.
- Changes made together, to several tasks, are separate changes.
- Undoing "made a task" removes it even if someone else has changed it since.

This is the model Replicache and Linear use: one order kept by the server, with each device showing its own pending changes on top.
```

In "How tabs share the database", replace the rows for marking and reading the queue, and add one:

```markdown
| Mark as possibly sent | `outbox` | The change is still there, and no earlier unanswered change to the same record, or one it relies on, is in the store | Don't send it. Read the queue and the write number again; never just drop the change from memory |
| Use a feed answer | `outbox`, `meta`, read-only | The write number is unchanged, and the queue holds no unanswered change that isn't set aside | Write number changed: reload the copy and the queue. An unanswered change: throw the answer away, send, and read the feed again |
| Read the queue | `outbox`, `meta` | | If the write number has changed, reload the copy in the same read |
```

In "The life of a change", replace the paragraph beginning "A tab reads the feed only after" and the paragraph beginning "One gap is left":

```markdown
**A tab never shows or saves a feed answer while it has an unanswered change.** It sends before it reads. When the answer arrives it reads the queue again, because a change may have been made, and sent by another tab, while the answer was on its way. If the queue then holds an unanswered change, the answer is thrown away and the tab sends first. A change the server has applied was in the queue before it was sent, so this check always sees it. PowerSync has the same rule.

With this, no change is ever shown twice. An earlier draft left one such case open; a model of the protocol found it and confirmed this rule closes it.
```

In "Cases traced", add:

```markdown
| A change made while a feed answer is on its way | The answer is thrown away if the change is still unanswered when it arrives |
| The stored answer to a repeated request, older than the copy | It only names the change's place in the log. The copy is already past it, so nothing is applied |
```

Replace rule 9 in "Rules that must always hold":

```markdown
9. What's shown includes each change's effects once.
```

Replace "Order of work":

```markdown
## Order of work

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

Put off, as they don't bear on concurrent work: the report to the server, the stuck notice, copying unsent changes as text, and the checks on the phone.
```

In "Testing", add:

```markdown
- **A model of the protocol**, explored exhaustively within small bounds: two tabs, two changes, an outside edit or removal, lost replies, a tab closing. It finds today's late-reply bug and finds nothing under these rules. It's kept with the research and run again when a rule changes.
```

In "Decided by Matt", decision 4 (accept the rare double display) is replaced by the re-check rule, if Matt agrees. In "Decided against", remove the row "The feed naming the changes it includes", and add:

```markdown
| An interim fix to the late reply before the rest | Comparing positions doesn't work: a repeated request gets a stored answer older than the copy. The right check needs the change's place on the reply, which is this design | Never |
```
