# Second design review: the outside findings and the third draft

## Summary

**Verdict.** The outside reviewer is right on five of its seven findings and partly right on a sixth, and the third draft needs real changes before it is built. The no-owner shape stands. The result is smaller than the third draft: no day-long keeping of replies, no clean-up timer, no final refusals, and no "carry on at the same position". Nothing new was run this round; everything below is traced in code or reasoned from it, and marked.

**Findings that change the design**

1. **The copy must be saved only when it is whole.** A page saved mid-way, or a full copy saved before the feed has been read on from it, can hold records newer than its position. Then "the copy has reached this change's place in the log" stops meaning "the copy includes it". Neither the reviewer nor the draft states this; it is what makes finishing through the feed correct.
2. **The reply must carry the change's own place in the log, not the end of the log when the server replied** (reviewer's finding 3, second case). The server can read it from `change_log.op_id`, so nothing new is stored.
3. **A lost save means reload** (finding 1). Two tabs can hold different, equally valid contents at one position, and removals worked out from memory then miss records on disk.
4. **The cutover needs a database layout version rise** (finding 4). Old builds would resend a kept row, write the reply into the copy and delete the row.
5. **A restored backup can go unnoticed** (finding 2). `docs/releasing.md:112-115` makes restore the documented rollback path, and the feed id survives it.
6. **Send order across tabs is not enforced** (finding 5, first part). Order should be assigned inside the queueing transaction and checked when marking.

**Where I disagree with the reviewer**

- The lost-reply double display (finding 3, first case) is rated High. With the existing rule that a tab sends before it reads the feed, it shrinks to a narrow race, and I'd accept it for now.
- The sign-out "closing" flag (finding 7): still no.
- Sends need not carry the feed id.

**Where I disagree with the third draft**

- All six departures change. Four are replaced, one is kept in altered form, and final refusals are dropped altogether.
- Final refusals were my own earlier recommendation. Finding 5 shows what they cost, and I now think they are not worth it.

**Where the reviewer is right and my first review was not**

- The layout rise at cutover: my objection assumed the storage rules stayed the same, and they no longer do.
- Device tests should come before the server report.

**Decisions for Matt, in order**

1. Drop final refusals; Discard means "stop trying". Recommend yes.
2. A restore loses edits confirmed since the backup, devices say so once, and restoring gives the log a new id. Recommend yes.
3. The cutover release raises the layout version; a tab on the old build must reload, and a blocked upgrade says "Close Taxa's other tabs". Recommend yes.
4. Accept the rare double display for now, counting it in the report. Recommend yes.
5. Sign-out "closing" flag. Recommend no.
6. Order of work: phone tests, small fixes, reporting, then the cutover. Recommend yes.

---

## 1. The reviewer's findings, checked

| #   | Finding                                                                    | Judgement                                                     | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | -------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | "Carry on" at the same position leaves a departed domain's records on disk | **Right.** [traced]                                           | The feed filters log rows by current membership (`packages/server/src/changes/feed.ts:82-98`). `leave` scans the tab's memory only (`packages/web/src/store/store-records.ts:112-117`). A full copy landing on an unchanged position gives the same result.                                                                                                                                                                                                                                                                                                                                               |
| 2   | A restored backup can pass the position check                              | **Right.** [traced]                                           | The feed refuses only another feed id or a cursor past the head (`feed.ts:79-81`). The id is made once by migration (`packages/server/drizzle/0021_change_log.sql:25`). Its demand that sends carry the feed id is not needed: resending to a restored server is what recovers a change whose reply was lost.                                                                                                                                                                                                                                                                                             |
| 3a  | Lost reply: another tab applies the change twice                           | **Partly right.** [traced]                                    | True of the draft as written: its event table lets a tab read the feed without sending first. Today a tab re-reads the queue and sends before every feed read (`packages/web/src/store/store-service.ts:331-339`). With that rule stated, it needs tab B to read the queue before A queues, read the feed after A's change commits, A's reply to be lost, and B to go offline. PowerSync has the same rule: "While mutations are present in the upload queue, the client does not advance to a new checkpoint" ([PowerSync, consistency](https://docs.powersync.com/architecture/consistency)) [sourced]. |
| 3b  | A position sampled at reply time shows a removed task again                | **Right.** [traced]                                           | The draft defines it as "the end of the server's log when it replied". It must be the change's own last log row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 3c  | A change whose effects cross a page boundary                               | **Right, and it goes further**: see section 2, first problem. | `feed.ts:102-109` returns current values and can stop at 1,000 rows.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 4   | Optional fields don't make the rollout safe                                | **Right.** [traced]                                           | An old tab finds the row (`replica-storage.ts:207-213`), sends it, then writes the record and deletes the row (`store-service.ts:231-243`, `replica-storage.ts:223-232`). Its point about versioning refusals falls away with decision 4 below.                                                                                                                                                                                                                                                                                                                                                           |
| 5a  | Checking the row exists doesn't enforce order                              | **Right, rare.** [traced]                                     | Order comes from each tab's clock (`packages/web/src/store/outbox/outbox.ts:203-206`), and a tab mid-way through sending picks from memory (`outbox.ts:270-277`).                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 5b  | Two tabs both "Try again" and both succeed                                 | **Right for the draft.**                                      | It exists only because of final refusals.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 5c  | Dependents and queued undos name the refused attempt                       | **Right for the draft.** [traced]                             | A queued undo names the change's id (`packages/web/src/undo/undo-service.ts:374`), so retrying under a new id strands it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 6a  | A sleeping tab wakes with neither the change nor the row                   | **Right for the draft.**                                      | The fix is to never read the queue without checking the copy.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 6b  | A last message missed, nothing makes the other tab look                    | **Right.**                                                    | A tab closed just after queueing may never post. A slow recheck while visible covers it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 6c  | Drop the rule against a transaction over queue and copy                    | **Not needed.**                                               | See decision 2: nothing has to be published together.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 7   | Sign-out can delete a change just made                                     | **Possible, not worth guarding.** [traced]                    | `confirm()` recounts just before signing out (`packages/web/src/sign-in/sign-out-service.ts:56-66`), so the window is one request.                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

The reviewer's link for the sign-out service points at `auth/`; the file is in `sign-in/`.

**Bugs in today's code (`8929168`)**

- **The late reply** [run, last round]. Unfixed.
- **Joining a domain saves several times at one position** [traced] (`store-service.ts:438-445`). With finding 1's sequence this can strand a record today. It is reachable only by creating and deleting a domain while two tabs sync.
- **A paged full copy trusts the first page's feed id** [traced] (`store-service.ts:448-457`).
- **A restore that goes unnoticed** [traced], as finding 2.
- **Order across tabs** [traced], as finding 5a.
- **Unreadable records survive leaving a domain** [traced]; the draft already lists it.

**The eight rules.** The reviewer's notes are sound and are folded into the draft.

- Rule 4's keeping period is not indefinite: purging deletes ids (`packages/server/src/tasks/purging.ts:55-58`). A resend for a purged task is then refused, not applied twice [inferred].
- Its added rule (each change's effects shown once) is adopted as rule 9, with the one known exception stated.

**Browsers.** Agreed throughout. On hidden tabs the reviewer says finish only the request under way. Mine was "finish sending what's queued". The difference is small, and I take the middle: what is under way finishes, to the end of the sends in hand, and nothing new starts.

**Other systems.** Agreed.

- Linear's algorithm is third-party.
- Zero says nothing about a stored offline queue.
- PowerSync is the better precedent for waiting until local writes have come back.
- I did not read the Linear incident report or the PowerSync announcement the reviewer links.

**Its closing questions.** All five are good release checks and are in section 4. Question 1 is answered by decisions 1 and 2.

**Where it disagrees with my first review**

| Topic                      | Who is right now      | Why                                                                                                                                                           |
| -------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layout rise at cutover     | The reviewer          | I argued against it while old and new builds kept the same storage rules. Rows that stay after a reply break that.                                            |
| Sign-out closing flag      | Me                    | One person can't sign out in one window and commit an edit in another within one request.                                                                     |
| Hidden tabs                | Near enough the same  | See above.                                                                                                                                                    |
| Report to the server first | The reviewer on order | Phone tests take an hour and could change the design. The report should still ship before the cutover, or nothing shows how the cutover behaves on the phone. |

---

## 2. The third draft's departures, and problems neither raised

| Departure                                                                  | Judgement                                                                                                                                          |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finish when the feed reaches a position, not a reply carrying every record | **Keep the idea, fix the position.** It is better than my suggestion: replies stop writing the copy, which removes the late-reply bug at the root. |
| Reply kept on the row for a day                                            | **Replace.** Keep only the position on the row, and delete the row as soon as the saved copy has reached it.                                       |
| No transaction writes both queue and copy                                  | **Keep.** The clean-up uses `outbox` and `meta`.                                                                                                   |
| Carry on at the same position                                              | **Drop.** Reload.                                                                                                                                  |
| Optional fields, no layout change                                          | **Drop.** Layout version 5 at the cutover.                                                                                                         |
| Final refusals for queued changes only                                     | **Drop final refusals entirely.**                                                                                                                  |

**Problems neither raised**

1. **Saving pages as they arrive breaks the finishing rule.** [traced]
   - A feed page returns each record as it is now. So the first page of several can hold a task already changed by a change whose log row is in a later page.
   - The saved cursor is then below that change's place, the tab applies it on top, and it shows twice.
   - The same holds for a full copy before the feed is read on from its first page's cursor (`store-service.ts:460-487`), and for the tab's memory during the read.
   - So a catch-up must be built in memory and published and saved once, when the last page says there is no more.
2. **The draft's event table reads the feed without sending first** on "look again" and on a live-connection event. That would make the double display common. The code doesn't do this today.
3. **The check on what a new change relies on can refuse wrongly.** A missing row can mean the create finished and was cleared, not that it was taken back. The tab can't tell from the queue alone. It should reload queue and copy together and make the change again; the device's own rules then refuse it only if the record really isn't there.
4. **The position needs no new storage on the server.** `change_log` already holds `op_id` per row (`packages/server/src/database/schema.ts:426`; written at `packages/server/src/kinds/apply-op.ts:272`). The highest sequence for an id is fixed for ever, and it works for replays and for changes made before this release.
5. **Showing the reply's record on top is not needed.** The change is shown by the device's rules until it finishes, as it is offline today. The task number arrives with the feed read that follows the send.

---

## 3. The design, decision by decision

| #   | Decision                                                                                                                                                                                                                                                                                        | Why                                                                                                                                                                                                                                                                                 | Replaces                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1   | **The copy is saved only when whole.** A catch-up (pages, any domain copies, the feed read after a full copy) is built in memory, then shown and saved in one write, at the position the last page gave.                                                                                        | Makes "cursor has reached the change's place" exactly mean "the copy includes it", on disk and on screen. Also makes joining a domain one write.                                                                                                                                    | Pages saved as they arrive; three saves for a join                             |
| 2   | **A change finishes when the copy's cursor reaches its own last log row.** The reply gives `{feedId, position}`, read from `change_log` by `op_id`. Only that is saved on the row. A reply that changed nothing has no position, and the row is deleted at once.                                | Linear's and PowerSync's rule. Fixed for ever, so replays agree.                                                                                                                                                                                                                    | End-of-log position; reply kept a day; reply's record shown on top; `Settling` |
| 3   | **Rows are deleted by a small transaction over `outbox` and `meta`**, run after each save and at opening: delete rows whose position the saved cursor has reached, in the same log.                                                                                                             | Display never depends on it, so a crash before it harms nothing. No timer.                                                                                                                                                                                                          | "Clear after a day"                                                            |
| 4   | **Refusals work as today.** A refused change is set aside; Try again sends the same id; Discard stops trying.                                                                                                                                                                                   | Final refusals need a second server transaction, a flag for old clients, a different rule for the public API, new ids threaded through dependents and queued undos, and a single winner between tabs. They close only a copy of a request still in flight at the moment of Discard. | Final refusals                                                                 |
| 5   | **Every write to the copy raises a number in `meta` and goes ahead only if position and number are what the tab last saw. Otherwise reload.**                                                                                                                                                   | After a successful save, memory equals disk. That is the property finding 1 shows the position alone can't give.                                                                                                                                                                    | Position-only check; "carry on"                                                |
| 6   | **The queue is never read without that number.** If it has changed, the copy is reloaded in the same read.                                                                                                                                                                                      | Closes finding 6a. A cleared row can't vanish from a tab still showing an older copy.                                                                                                                                                                                               | Re-reading the queue alone                                                     |
| 7   | **Removals by domain, and of a task's comments, are worked out inside the save transaction from the stored rows.**                                                                                                                                                                              | Covers records this build can't read.                                                                                                                                                                                                                                               | Scanning memory                                                                |
| 8   | **A tab reads the feed only after re-reading the queue and getting a reply for everything in it not set aside.**                                                                                                                                                                                | Already how the code works; now a stated rule.                                                                                                                                                                                                                                      | The draft's event table                                                        |
| 9   | **Order is assigned inside the queueing transaction** (above every row there, and not below the clock). **Marking refuses if an earlier unanswered change to the same record, or one it relies on, is in the store.**                                                                           | Order becomes the order the transactions commit. No layout change; old clock-based numbers still sort.                                                                                                                                                                              | Each tab's clock                                                               |
| 10  | **Layout version 5 at the cutover**, with a "Close Taxa's other tabs" message when blocked. The upgrade keeps every row.                                                                                                                                                                        | Shuts old writers out before any new-style row exists.                                                                                                                                                                                                                              | `TAXA_MIN_CLIENT` alone                                                        |
| 11  | **Restoring a backup gives the log a new id before the server starts**, as a script. Devices then copy everything again and show a notice once. Rows whose saved position names another log are sent again under the same id and stay marked. Every page of a full copy must name the same log. | Makes every restore visible.                                                                                                                                                                                                                                                        | "Unfinished ones become unsent"                                                |
| 12  | **"Look again" on a BroadcastChannel, plus the same check every 15 seconds while visible.**                                                                                                                                                                                                     | Covers the missed last message.                                                                                                                                                                                                                                                     | Message alone                                                                  |
| 13  | **Hidden: what is under way finishes; nothing new starts. Visible: new live connection, read, send, read the feed.**                                                                                                                                                                            | As section 1.                                                                                                                                                                                                                                                                       |                                                                                |

**Traced through the hard cases** [inferred from the rules above against today's code]

| Case                                                         | What happens                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reply lost                                                   | The row stays marked. It is sent again under the same id and gets the same position.                                                                                                                                                                               |
| Crash after marking, before sending                          | Marked; sent by whichever tab runs next. At worst an undo is queued where a take-back would have done.                                                                                                                                                             |
| Crash after the reply, before saving it                      | As a lost reply.                                                                                                                                                                                                                                                   |
| Crash after saving the copy, before deleting rows            | Rows stay. No tab applies them, because the cursor has reached them. Deleted at the next save or opening.                                                                                                                                                          |
| Crash mid-way through a long catch-up                        | Nothing was saved. The next tab starts from the old cursor.                                                                                                                                                                                                        |
| Two tabs save at once                                        | One wins. The other's check fails, it reloads, and it reads on from there.                                                                                                                                                                                         |
| Tab A still on an older copy after B saved and deleted a row | A shows the older copy with the row applied, which is right. When A next reads the queue it sees the number changed and reloads both.                                                                                                                              |
| Late reply for a task since removed                          | It writes only to the queue. If the row is gone, nothing. If it is there, its position is at or below the cursor, so it isn't applied.                                                                                                                             |
| Several pages, a change's rows split between them            | The save happens after the last page, whose position is the end of the log.                                                                                                                                                                                        |
| Full copy                                                    | Snapshot pages, then the feed to its end, then one save. Answered rows at or below the new cursor are finished.                                                                                                                                                    |
| Restored backup, new log id                                  | The feed read is refused; everything is copied again. Rows naming the old log are resent. If the restored server has the id, same reply; if not, the change is applied afresh. For that one pass such a change can show twice.                                     |
| Restore without the new id                                   | Not detected if the log has grown past the device's cursor. This is why the restore is a script.                                                                                                                                                                   |
| Old build open at cutover                                    | It is told to close the database and reloads (`packages/web/src/local/app-local-db.ts:148-151`). If it can't run, the new tab waits and says so. An old tab that wakes with a reply in hand can't open the database (`packages/web/src/store/app-store.ts:62-73`). |
| Old server, new web app                                      | Not allowed: the server ships first and isn't rolled back past it.                                                                                                                                                                                                 |

**What is still open in the design.** One gap is left: tab B reads the queue, tab A then queues and sends a change, B's feed read includes it, A's reply is lost, and B goes offline. B then shows the change twice until it reconnects. Having the feed name the changes it includes (Replicache's rule) would close it and can be added later without a layout change.

---

## 4. What is left

**Decisions for Matt** are the six in the summary.

**Needing evidence**

| Question                                                                                | How                                                                                                                                          |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| iPhone: live connection after backgrounding, persistent storage, queue surviving a kill | By hand, installed app. After coming back, two edits from elsewhere at different times.                                                      |
| How long loading and saving a whole copy takes on the phone and desktop                 | Time it at real size. Decision 5 makes the loser of two saves reload, so this now matters.                                                   |
| Real IndexedDB behaves as the memory fake                                               | One browser test, two pages: a refused save writes nothing; writes don't interleave; a blocked upgrade is seen.                              |
| Cutover                                                                                 | Old and new bundles in one browser profile; hold an old reply; upgrade; wake the old tab offline; inspect from a fresh tab. A release check. |
| Restore                                                                                 | Rehearse on a test server: restore, new log id, reconnect a device with marked and answered rows.                                            |
| The test server                                                                         | It must return current values, filter by membership, page, and lose replies. Otherwise wrong code passes.                                    |
| Table sizes                                                                             | Count `idempotency_keys` and `change_log` on the live server.                                                                                |

**Ready to build?**

- The changes in section 5 are ready now.
- The cutover is ready once Matt has answered decisions 1 to 4, and the copy timings and two-page test are in.

---

## 5. Code changes safe to make now

None of these needs a layout change or depends on Matt's answers. In order:

1. **Failing test for the late reply** in `two-tabs.test.ts`, from the scratch script `/private/tmp/claude-502/-Users-matt-repos-mdr-tasky/4c3612d3-f1b8-4934-8bba-d7e526414cc0/scratchpad/fable-review/late-answer.ts`.
2. **Fix it within today's rules.**
   - `answered` takes the position the tab expects and opens `records`, `outbox` and `meta`.
   - It always deletes the row. It writes the record only if the stored position matches.
   - When it doesn't match, the store sets `#behind` so the tab reloads.
3. **A full copy checks every page's `feedId`** against the first; on a mismatch it starts again.
4. **Live connection.** Close it when hidden; open a new one and pull when visible. Hidden tabs start no pull and no retry timer; a pull under way sends what it has and skips the feed read.
5. **Order inside the queueing transaction.** `queue` reads the store and sets `seq` to the larger of `Date.now() * 1000` and the highest stored `seq` plus one. It returns the row as stored.
6. **Order when marking.** `claim` reads all rows and refuses if an earlier row, not set aside, has the same `record` or makes a record in this row's `needs`. On refusal the outbox re-reads the queue and starts its pass again.
7. **Blocked upgrades.** Pass `blocked` to `openDB`. After five seconds, show "Close Taxa's other tabs to finish updating".
8. **Person on reads.** The feed and snapshot accept an optional expected person and answer as `/api/ops` does on a mismatch (`packages/server/src/kinds/ops-routes.ts:62-63`). The web app sends it.
9. **Position on replies.**
   - Add an index on `change_log.op_id`.
   - `OpAnswerSchema` gains optional `at: { feedId, position }`: the highest `sequence` with that `op_id`, read after `writeChanges` for a new change and by query for a replay. Absent when there are no rows.
   - The web app ignores it for now.
10. **Restore script and docs.** Restore the dump, then `update server_meta set value = gen_random_uuid()::text where key = 'feed_id'`, before starting the server. Point `docs/releasing.md` at it.
11. **"Look again".** A BroadcastChannel named for the person. Post after each queue or copy write. On hearing it, or every 15 seconds while visible, call `pull()`.
12. **One save per catch-up.** Build pages, domain copies and the feed read after a full copy in a scratch `RecordsChange`. Set memory and save once at the end. `#joinedOn` becomes part of that.
13. **Removals from stored rows.** `save` takes the domains left and the tasks gone. Inside its transaction it deletes rows whose stored `value.domainId` is a left domain, and comments whose `value.taskId` is a removed task.
14. **The report to the server, the three-day notice, and "copy unsent changes as text".**

**Held for the cutover release**

- layout version 5 and the write number;
- reading queue and number together;
- replies no longer writing the copy;
- the position saved on rows and the clean-up transaction;
- removing `Settling`.

---

The fourth draft is in `multi-tab-sync-fourth-draft.md`.
