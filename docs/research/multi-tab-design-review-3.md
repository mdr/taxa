# Third design review: the second outside review and the fifth draft

## Summary

**Is Codex right?** Mostly yes. Of its eight findings I confirm seven (three by running, four by tracing). The eighth, the restore, is right but rare. I was wrong on one: I first reasoned its leave-and-rejoin case couldn't happen, then ran it, and it can.

**What matters in ordinary use.** Three bugs, none of them about tabs, all in today's code:

1. **Notes can be duplicated on the server** when an agent adds a paragraph while Matt is writing. Confirmed by running the real merge.
2. **A comment written with a repeating task's tick is thrown away** when the other device ticked it first.
3. **A checklist item linked to a task stays unticked on the device** after the linked task is done elsewhere.

**Keep the approach or change it?** Change one part. Keep: no owner tab, the server's log, one queue, one save per catch-up, the write number. Replace how a change finishes: the feed answer itself says which of the device's sent changes it includes, and one transaction saves the copy and removes them. This is Replicache's rule. It removes four of Codex's findings at the root. It costs one lookup on the server and one wider transaction on the device. It also needs less on the server than the fifth draft.

**Fixes that can go ahead now:** the three above, then three rarer server ones (section 5). None touches the tab design.

**Decisions for Matt**

1. Switch to "the feed answer confirms changes". Recommend yes.
2. Fix the three ordinary-use bugs now, before the tab work. Recommend yes; they are bug fixes, not stopgaps.
3. A change that was set aside and tried again is applied when it's tried, even after later changes to the same thing. Recommend accepting, and saying so.
4. After a restore, a queued undo that names a version number could undo the wrong change. Recommend accepting: restores are rare and the result is in history.
5. A session finishing a repeating task should name the day it saw, as a direct tick does. Recommend yes, later.

---

## 1. The findings, checked

| #   | Finding                                                                   | Judgement                                                                                                                                                                                                                                                                                                                                                | Where           | Likelihood                                                                       | Fix or accept                            |
| --- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | -------------------------------------------------------------------------------- | ---------------------------------------- |
| 1   | A refused repeat tick loses its comment                                   | **Right** [traced]. The request carries the comment (`packages/web/src/tasks/changes/task-changes-service.ts:174-177`); every version conflict is dropped (`packages/web/src/store/outbox/send-outcome.ts:34-35`, `packages/web/src/store/outbox/outbox.ts:360-365`); the check for writing is only used for "not found" (`outbox.ts:88-89`)             | Today's app     | Ordinary                                                                         | Fix now                                  |
| 2a  | Two follow-on links set at once make a loop                               | **Right** [traced]. The chain is read without locks after only the task itself is locked (`packages/server/src/tasks/follow-ons.ts:39-47`; `packages/server/src/kinds/apply-op.ts:169-171`)                                                                                                                                                              | Today's server  | Very rare                                                                        | Fix, standalone                          |
| 2b  | A session stop reopens a task an agent just finished                      | **Right** [traced]. Statuses are read unlocked, then used (`packages/server/src/sessions/session-effects.ts:31-47`)                                                                                                                                                                                                                                      | Today's server  | Rare                                                                             | Fix, standalone                          |
| 3a  | A domain joined on the last page puts a newer record at an older position | **Right.** My draft's text didn't say to read the feed again after a domain fetch when the page had said "no more"                                                                                                                                                                                                                                       | Draft           | Rare; clears itself                                                              | Fix in the draft                         |
| 3b  | Leave and rejoin across pages strands a purged task                       | **Right** [run]. I reasoned it couldn't happen, then ran a reduced model of the feed: purge, unrelated edit, leave, a page read while outside, rejoin. The page skips the purge row (`packages/server/src/changes/feed.ts:82-109`) and the rejoin only adds (`packages/web/src/store/store-service.ts:490-498`). With "joining replaces", no order fails | Today and draft | Needs over 1,000 waiting changes and a membership change, which can't happen yet | Fix in the draft                         |
| 3c  | A linked checklist item stays stale                                       | **Right** [traced]. The item's tick is worked out from the linked task when the parent is read (`packages/server/src/tasks/task-rows.ts:100-105`), and only the linked task gets a log row                                                                                                                                                               | Today's server  | Ordinary                                                                         | Fix now                                  |
| 4a  | A change set aside then tried again shows twice                           | **Right** [model-checked on the fifth draft's rules]                                                                                                                                                                                                                                                                                                     | Draft           | Rare                                                                             | Removed by the new mechanism             |
| 4b  | A change set aside lets later ones pass it                                | **Right.** It follows from refusals not being final                                                                                                                                                                                                                                                                                                      | Draft and today | Rare                                                                             | Accept; state rule 6 with its condition  |
| 4c  | A refusal arriving after a success                                        | **Partly.** My model found no lasting fault: the row sits under "Couldn't be sent" until the feed reaches it                                                                                                                                                                                                                                             | Draft           | Rare                                                                             | Removed by the new mechanism             |
| 5   | Notes duplicated                                                          | **Right** [run and traced]. The draft is merged on the device, then sent with the original base (`packages/web/src/notes/notes-draft-service.ts:181-194`). Output: `A / X / X / Y`, `overlapped: false`                                                                                                                                                  | Today's app     | Ordinary                                                                         | Fix now                                  |
| 6   | After a restore, an undo by version hits another change                   | **Right** [traced, `packages/server/src/kinds/op-undo.ts:41-45`]. Its second point (mapping old answers to the new log) disappears under the new mechanism                                                                                                                                                                                               | Any design      | Rare                                                                             | Accept                                   |
| 7a  | A tab stays behind while sends keep failing or arriving                   | **Right** [model-checked by Codex; follows from the rule]. Today's code has it too (`store-service.ts:336`)                                                                                                                                                                                                                                              | Draft and today | Needs sends failing while reads work                                             | Removed by the new mechanism             |
| 7b  | A missed announcement leaves a tab stale                                  | **Right** [traced, `packages/server/src/changes/change-routes.ts:46-54`]                                                                                                                                                                                                                                                                                 | Today and draft | Uncommon                                                                         | Read the feed every minute while visible |
| 8   | A change that changes nothing flickers back                               | **Right** [model-checked]                                                                                                                                                                                                                                                                                                                                | Draft           | Ordinary, brief                                                                  | Removed by the new mechanism             |

**"What holds up"**: I agree with all five points.

- The session effect sends a plain "done" to a repeating task (`session-effects.ts:47`), so it can do the next occurrence. This was my open question; Codex traced it.
- Undo compares current values, so A→B, B→C→B, undo gives A. The behaviour is fine; the wording should be "refused if the value is different now".
- An agent's text edit without a base uses the first later change by a different identity (`packages/server/src/kinds/op-text-merge.ts:52-57`). Two processes with one agent identity can overwrite each other. Accept, and document for agents.

**Model criticisms**: all fair. My first model dropped a request with its tab, refused only for a removed task, and checked a fresh tab, not the open ones. The extended models below fix all three and add a change that changes nothing.

---

## 2. What belongs to the tab design, and what doesn't

**Bugs whatever we do about tabs** (all in today's code, all fixable alone now): 1, 2a, 2b, 3c, 5, the session effect on repeating tasks, and undoing "made a task" (already decided).

**The feed's rules for domains** (3a, 3b): part of this design, because it promises the copy matches its position.

**The finishing mechanism** (4a, 4c, 7a, 8, and the second half of 6): faults in the fifth draft's rule.

**Inherent** (4b, the first half of 6): consequences of non-final refusals and of restoring.

---

## 3. Stepping back

**The design is converging in most parts and not in one.**

- One save per catch-up, the write number, order set in the queue, and no owner have each survived two reviews.
- The part that keeps producing findings is how a change finishes. The fifth draft compares a place named by a reply with the copy's position, across two requests. Each round added a rule to patch a gap between them: the send-first check, the re-check on arrival, success beating refusal, a stored place for changes that change nothing, hiding a retried change.

**The shared cause** is two sources of truth for "is this change in the copy": the reply and the feed.

**Replicache's rule removes it.** The answer that brings the data also says which of the client's changes it includes, read in the same transaction. The server's reference says the last-change marker "is read in the same transaction as the client view data" ([Replicache, pull](https://doc.replicache.dev/reference/server-pull)) [sourced].

|                                     | Fifth draft (place on the reply)                                                          | Feed answer confirms (recommended)                                                                                                               |
| ----------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Server                              | Place on every reply; an index on the log; a stored place for changes that change nothing | The feed read takes the ids the device may have sent and returns those it has applied: one lookup on the id table, in the feed's own transaction |
| Device                              | A place per row, a clean-up step, a check before using a feed answer                      | One transaction saves the copy and deletes confirmed changes                                                                                     |
| Sends must finish before reading    | Yes                                                                                       | No                                                                                                                                               |
| A change that changes nothing       | Needs a special place                                                                     | Confirmed by its id                                                                                                                              |
| A change set aside, in fact applied | Stays listed; shows twice on retry                                                        | Confirmed and removed at the next read                                                                                                           |
| Lost reply                          | Sent again to learn the place                                                             | Confirmed by the next read                                                                                                                       |
| After a restore                     | Places name the old log; one pass can show twice                                          | Nothing special                                                                                                                                  |
| Cost                                | Five rules                                                                                | A new change may wait for one save of the copy                                                                                                   |

I recommend the switch. The place-on-reply code isn't written, so nothing is thrown away but text.

---

## 4. The design, decided

| #   | Decision                                                                                                                                                                                                                                        | Replaces                                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1   | **The feed read names the device's marked changes** and the answer lists those the server has applied, read with the data                                                                                                                       | The place on replies; the stored place for no-ops                                |
| 2   | **One transaction over the copy, the position and the queue** saves a catch-up and deletes the confirmed changes. It goes ahead only if position and write number are unchanged, and the queue holds no marked change the read didn't ask about | The clean-up step; the check before using a feed answer; "no write touches both" |
| 3   | **A reply only records "answered"**, so the change isn't sent again. If a later read asks about an answered change and the server doesn't have it, "answered" is cleared and it's sent again                                                    | The place saved on the row                                                       |
| 4   | **Reading doesn't wait for sending.** A tab sends what it can, then reads either way                                                                                                                                                            | Send-first as a rule                                                             |
| 5   | **After fetching a joined domain, the feed is read again**, and the catch-up ends only on a "no more" page requested after the last domain fetch                                                                                                |                                                                                  |
| 6   | **Joining a domain replaces what the device holds for it.** In the save, removals come before additions                                                                                                                                         | Adding only                                                                      |
| 7   | **A visible tab reads the feed every minute** even when nothing prompts it                                                                                                                                                                      |                                                                                  |
| 8   | **Rule 6 gets its condition** (below)                                                                                                                                                                                                           |                                                                                  |

**The guarantees, stated so they're true**

1. A change shown as made is saved in the queue, or was refused where the person could see.
2. Writing is never dropped silently. (Needs standalone fix 2.)
3. A marked change is never deleted as though unsent.
4. The server applies an id at most once.
5. The saved copy is the server's state at its position. **Condition:** every value in a record that comes from another record has a log row when it changes. (Needs standalone fix 3; other such values aren't audited.)
6. Changes to one record that were never set aside reach the server in the order made. A change set aside and tried again is applied when it's tried.
7. A person's database only receives that person's records.
8. A visible tab that can reach the server comes to show the server's state plus this device's unsent changes within about a minute.
9. Each change's effects are shown once.

**Checked with the extended models** [model-checked]

- Files, in `/private/tmp/claude-502/-Users-matt-repos-mdr-tasky/4c3612d3-f1b8-4934-8bba-d7e526414cc0/scratchpad/fable-review/model/`:
  - `model2.mjs`: the fifth draft's rules, extended.
  - `model3.mjs`: the recommended rules.
  - `leave-rejoin.mjs`: the feed's membership rules.
  - Outputs: `out-*.txt`.
- Run from the repo: `nix develop -c node <file> '<bounds as JSON>'`.
- Both extended models add:
  - a request that is sent and arrives in separate steps and outlives its tab;
  - a server that refuses for a while and then accepts;
  - Try again;
  - a change that changes nothing;
  - a check that tabs already open converge, not only a fresh one.
- `model2.mjs` also separates checking a feed answer from saving it.

| Model                                                          | Bounds                                                                   | States                        | Result                                                       |
| -------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------- | ------------------------------------------------------------ |
| Fifth draft, no stored place for no-ops                        | 1 no-op change, someone sets the same value                              | 2,202, exhaustive             | Own change missing                                           |
| Fifth draft, retried change shown at once                      | 1 change, refuse then accept, 1 retry, 1 give-up                         | 19,718, exhaustive            | Shown twice                                                  |
| Fifth draft with all three patches                             | same, and the no-op case                                                 | 19,718 and 49,121, exhaustive | None                                                         |
| **Recommended**                                                | 1 change, removal, 1 give-up                                             | 4,616, exhaustive             | None                                                         |
| **Recommended**                                                | 1 no-op change, same value set elsewhere, 1 give-up, 2 syncs             | 58,860, exhaustive            | None                                                         |
| **Recommended**                                                | 1 change, outside edit, 2 give-ups, take-back, 2 syncs, pages of one row | 172,887, exhaustive           | None                                                         |
| **Recommended**                                                | 2 changes, refuse then accept, retry, 1 give-up                          | 525,650, exhaustive           | None                                                         |
| **Recommended**                                                | 1 change, refuse then accept, retry, removal, close, 1 give-up           | 666,246, exhaustive           | None                                                         |
| **Recommended**                                                | 2 changes, removal, close, 1 give-up                                     | 903,560, exhaustive           | None                                                         |
| Recommended, without the "marked change not asked about" check | 1 change, 1 give-up                                                      | 1,402, exhaustive             | Shown twice, so the check is needed and the model can see it |
| Recommended, four larger combinations                          | up to 2 changes, retry, removal, close, 2 syncs                          | 1,500,000 each, **cut off**   | None found                                                   |

**What the models leave out:**

- more than one record, and effects on other records;
- whole new copies, restores, and undo as a queued change;
- Discard, and changes sent without queueing;
- server faults as distinct from refusals;
- more than two tabs.

They also treat a new change as reaching memory and the database in one step. That is safe: before the database write completes no other tab can see the change and this tab doesn't send it.

**The coordinator's joining text.** Two lines are no longer true and are corrected in the draft: "Nothing a person wrote is lost" (false today, by findings 1 and 5), and rule 9's restore exception (not needed under the new mechanism).

---

## 5. Standalone fixes, in order

Each is a bug fix on its own, with its failing test first.

1. **Notes base.** In `notes-draft-service.ts` `#saveDraft`, pass `saved` (the text the draft was just merged with) as the base, not the base from before the merge.
   - Test, `notes-draft-service` unit: saved `A`; start writing; write `A\n\nY`; receive `A\n\nX`; finish writing. Expect save called with `("A\n\nX\n\nY", "A\n\nX")`.
2. **Keep refused writing.** In `outbox.ts` `#refused`, treat a version conflict as "drop with a notice" only when `holdsWriting(op)` is false; otherwise set it aside.
   - Test, `outbox.test.ts`: queue `OCCURRENCE` with `comment: "Called Jane"`; server answers 409 `VERSION_CONFLICT`. Expect the change still queued and set aside with its text. A tick with no comment is still dropped with a notice.
3. **Linked checklist.** When a task's done state changes, write a change-log row (same version, fields `["checklist"]`) for every task whose checklist has an item linked to it.
   - Test, server IWBT: parent with an item made into a task; note the feed's cursor; complete the linked task; read the feed. Expect the parent as a `PUT` with that item done.
4. **Undo of "made a task"** refused when the history shows a later change by someone else (already decided).
   - Test, core IWBT: create; another caller updates; undo the create. Expect a refusal naming who changed it.
5. **Follow-on loops.** Take one fixed `pg_advisory_xact_lock` before validating whenever a request sets `followsOn`.
   - Test, real-Postgres e2e with two connections: hold the first change open after its validation; the second must wait; after the first commits, the second is refused as a loop.
6. **Session effects.** In `moveTasks`, read each task's status with the row locked (`findTask` with `forUpdate`) before deciding.
   - Test, same e2e harness: an agent finishes a task while a session stop is held; after both commit the task is still done.

---

## 6. What would make the design finished

Building should start, without another review, when these pass:

1. **The models.** `model3.mjs` exhaustive at the six bounds above, with no violation, and its "check off" run still failing.
2. **A reference check.** After every saved catch-up in a random-sequence test, the saved copy equals a fresh full copy from the server. Sequences include a join on the last page, leave and rejoin across pages, a linked checklist item, a change that changes nothing but adds a comment, and one change whose rows cross the page limit.
3. **Two real pages on a real IndexedDB**: a refused save writes nothing; the three-store save and a queueing write don't interleave; time a full-copy save and a new change made during it.
4. **Two real server connections** through fixes 5 and 6.
5. **Cutover rehearsal** with the old and new builds in one browser, with a marked change outstanding.
6. **Restore rehearsal**: one id the backup has, one it doesn't, each confirmed or resent correctly.

If any fails, the failure names the rule to change; it doesn't need a new review of the whole.

---

The sixth draft is in `multi-tab-sync-sixth-draft.md`.
