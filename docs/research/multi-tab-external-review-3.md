# Correctness review of “Taxa: syncing from several tabs”, sixth draft

9 December 2026, against checkout `e916115`. **Revise before building the full design.** A feed acknowledgment read in the same database snapshot as the records is a good foundation. There are still executions in which every request succeeds and every tab catches up, yet a restored task is erased, a device follows an incorrect copy forever, or one person's last action on a task takes effect first.

The findings are ordered by impact. “High confidence” means the specified transitions or the cited code admit the trace. Where the result depends on how a missing part is implemented, I say so. I inspected the design, offline model, product design and relevant code without opening earlier reviews or models. This checkout has no `AGENTS.md`. I used its root `CLAUDE.md` for repository conventions. The new protocol was reviewed on paper and in the bounded model below. The database and browser traces are source-level checks unless stated otherwise. [Sixth draft](../multi-tab-sync.md) · [Offline sync](../offline.md) · [Product design](../design.md) · [Repository conventions](../../CLAUDE.md)

## Data loss, wrong commits and persistent divergence

### 1. Empty Bin can permanently purge a task another device has already restored

1. Device A asks to empty the bin. Its server transaction selects deleted task T and saves its ID in a list. It holds no row lock on T.
2. Device B restores T and commits. B sees it back in the list. An agent can even edit its notes and commit.
3. A's server transaction purges the IDs it selected. Its update matches T by ID alone, and wipes its writing, comments and activity payloads.
4. Both pull. T disappears everywhere. The successful restore and subsequent writing cannot be recovered from Taxa.

**Design and confidence.** High. This contradicts the single server order at lines 35–39. With Empty Bin first, restore should fail. With restore first, Empty Bin should skip T. The advisory lock is acquired when logging, after the selection. Single-task purge and the scheduled old-bin sweep already lock their candidates. Lock and recheck eligibility for bulk purge as well, including visibility. Test both commit orders on two connections. [Bulk and single purge](../../packages/server/src/tasks/task-purge.ts) · [Purge writes](../../packages/server/src/tasks/purging.ts) · [PostgreSQL 17 isolation](https://www.postgresql.org/docs/17/transaction-iso.html)

### 2. The account check misses direct changes and persisted identity answers

1. A tab has Alice's database and screen. In another window the session changes to Bob. Both people can edit shared task T.
2. Alice's stale tab invokes an online timeline undo of a known version. The direct-send path omits the expected person. The server sees Bob's valid cookie and applies the undo as Bob. Rejecting the next feed read cannot reverse it.
3. Independently, a refresh of `me` or `domains` in the stale tab can receive Bob's answer and write it into Alice's `meta`. An offline open of Alice's database can subsequently use Bob's cached identity or domain list.

**Design and confidence.** High for the missing checks in the checkout. Lines 151, 192–199 and 204 assume sends already name the person. Only outbox sends consistently supply the owner. The direct path also serves ordinary writes when storage is unavailable. Bind every app write, direct read whose answer is kept, and candidate response to the initiating account. Reject mismatches before applying a write or publishing/caching an answer. Obtain the expected identity independently of IndexedDB availability. [Direct sends](../../packages/web/src/store/store-service.ts) · [Server's optional check](../../packages/server/src/kinds/ops-routes.ts) · [Cached startup answers](../../packages/web/src/local/kept-answers.ts) · [Tab's database owner](../../packages/web/src/local/app-local-db.ts)

### 3. Undoing a task's creation can silently take someone else's comment with it

1. A makes and files T. B posts a substantive comment. It commits under the comment's own ID. Posting a comment does not change T's version.
2. A undoes the creation. The server looks for another actor's later activity **on T**. It finds none, accepts the undo and makes T disappear, even from the bin.
3. Without a redo, the old-bin sweep later scrubs T's comments. B's writing is gone. There need be no simultaneous transactions and neither person needs to be offline.

**Design and confidence.** High. The fix named at lines 232 and 280 is already partly present, but its predicate misses children. Also, incremental removal drops the task's comments whereas the comments snapshot tests purge and Inbox visibility, and can still return comments of an uncreated parent. Conversely, after an incremental client drops an old comment, a redo can bring back T without a row to bring back its comment. Reconcile the parent and child visibility predicates. Protect the creation undo against intervening contributions, under the same lock used to admit a new comment, and emit child invalidations on hide **and** restore. [Undo guard](../../packages/server/src/kinds/op-undo.ts) · [Actor lookup](../../packages/server/src/activity/later-change.ts) · [Snapshot filters](../../packages/server/src/changes/feed-kinds.ts) · [Local cascade](../../packages/web/src/store/store-records.ts) · [Cleanup](../../packages/server/src/tasks/task-purge.ts)

### 4. Checking later work on a checklist-created task and removing it are separate operations

1. A undoes “make this checklist item a task”. The server locks the parent and reads child C's last activity, which is still its creation.
2. B edits C's notes and commits. A has not locked C at the point of its check.
3. A obtains C's lock and invokes the internal uncreate operation. It does not repeat the activity check. B's edit disappears with C and can subsequently be scrubbed.

**Design and confidence.** High from the order of `untouched`, `uncreate` and the child lock. This is a second path past the protection in lines 53–55 and 232. Acquire the child lock before inspecting its activity and recheck after waiting. Use the same protected check for the reverse operation against a concurrently purged child. [Checklist undo](../../packages/server/src/tasks/made-tasks.ts) · [Internal task effects](../../packages/server/src/tasks/task-effects.ts) · [Core target and undo paths](../../packages/server/src/kinds/apply-op.ts)

### 5. Raising the IndexedDB version can certify an already incorrect copy

1. Under the old build, A sends an edit of T. The server commits and the reply is delayed. Another person moves T out of A's sight.
2. An old-build tab reads through the removal and persists its cursor. The delayed reply then writes T back into the shared copy. No later log row mentions T.
3. The new build upgrades the layout, keeps the rows and adopts the saved position. Every subsequent feed read from there is empty for T.

**Effect.** The device can keep showing a removed or now-private task indefinitely, including after reload. Preventing future old-build writes cannot repair this starting state.

**Design and confidence.** High if the upgrade trusts the old cursor. Lines 122, 196 and 206 explicitly acknowledge the old corruption and prescribe preserving rows. There is no initial reconstruction step. Mark the legacy replica as needing a whole replacement, preserve drafts, ordering and the outbox, and translate legacy `claimed` into “possibly sent”. Until the first verified snapshot and tail commit, distinguish the offline legacy preview from a certified copy. Rehearse the upgrade with a poisoned legacy fixture. [Old reply write](../../packages/web/src/store/replica-storage.ts) · [Old feed and reply paths](../../packages/web/src/store/store-service.ts)

### 6. Purging an idempotency receipt lets a keyed API create run twice

1. An agent creates a task with an Idempotency-Key and leaves the optional task ID to the server. The transaction commits, but the response is lost.
2. Another person deletes and purges that task. Purge removes its saved operation answer.
3. The agent retries the identical request with the same key. The server allocates a new task ID before entering the core. The claim and existence checks both succeed. A task intentionally deleted for good reappears under a new number.

**Design and confidence.** High. Line 158's “task is gone” argument works for an update addressed to the old record. It fails for the normal keyed create route above. Keep a compact per-person operation tombstone, including enough identity/result to terminate retries, while scrubbing sensitive answer bodies. Feed acknowledgment must use this durable receipt, including for successful no-ops. Without it an accepted queued edit purged before its first confirming read can instead reappear under “Couldn't be sent”. For API requests without a key the at-most-once promise already has a separate limit. Two retries of an unkeyed append after a lost reply can append twice. State the keyed precondition and preserve a stable key when a caller retries an intent. [API create](../../packages/server/src/tasks/task-ops.ts) · [Key claim](../../packages/server/src/kinds/op-idempotency.ts) · [Purge cleanup](../../packages/server/src/tasks/purging.ts)

### 7. Concurrent session notes have no user-recoverable history

1. A and B open the same session on two devices. They independently change the same paragraph of its closing note. A's text commits first. B's commits second.
2. Even with the correct editing base, the stated merge rule chooses B's paragraph. Both operations finish and leave their outboxes.
3. The session has no activity history. A's writing is absent from the current record, its history and the refused changes. A user cannot put it back. An internal idempotency body may still contain the text, but Taxa does not expose it as recoverable history. Unkeyed API writes do not even have that receipt.

**Design and confidence.** High. Line 55 singles out day-plan _order_ as lacking history. The session note is a writable TEXT field on a kind with no history or activity binding. Give replaced note text a recoverable history or store it in a record that has one. This affects normal online edits with successful replies. [Session field and history declarations](../../packages/shared/src/sessions/kind/session-kind.ts) · [Conditional activity write](../../packages/server/src/kinds/apply-op.ts)

### 8. A live comment edit can overwrite a different paragraph after the feed catches up

1. A opens a comment containing paragraphs “one” and “two”, then edits the second to “TWO”. B, using the same author account on another device, changes the first to “ONE”.
2. A receives B's feed update while the editor is open. A's draft still contains “one / TWO”.
3. A saves. The operation supplies no editing-start base. The outbox derives it from the current record, “ONE / two”. The server sees that as its current text and accepts “one / TWO” whole. B's independent paragraph disappears from the live comment.

**Design and confidence.** High. The base problem at line 229 also applies to comments through a separate editor. The history can help recover the text, but the promised merge at line 48 fails with normal online timing. Capture the base in `startEditing`, carry it unchanged through queueing and retries, and test the feed arrival between opening and saving. [Comment editor](../../packages/web/src/tasks/comments/comments-service.ts) · [Outbox text base](../../packages/web/src/store/outbox/outbox.ts) · [Server merge](../../packages/server/src/kinds/op-text-merge.ts)

### 9. Per-record send ordering misses effects on other records

1. In tab A the person starts existing task T in session S. Its queued operation names S and will put T in progress. It is marked, but the request is delayed.
2. In tab B they mark T waiting. T already exists. The second row targets T and has no dependency on a pending create. The specified mark check lets it pass.
3. The server applies “waiting” and then starts T in S. Starting a waiting task is allowed. After both confirmations the task says “in progress”. The device showed “waiting” when replaying its queue in creation order.

**Design and confidence.** High for the guard at lines 108–111 and rule 6 with today's dependency representation. All 20 interleavings of the two mark/apply/answer sequences were enumerated, and 10 end in the reversed state. This is one user's work on one device with no refusal. A direct timeline undo at line 151 can similarly pass a previously queued same-task edit because the direct request never acquires a queue position. Give such operations a shared ordering mechanism. A simple initial implementation allows only the earliest eligible unanswered row to start, lets any tab retry that row, and orders online-only actions in the same sequence. More parallelism requires tracking all conflicting effects, including state-dependent ones. [Queue dependencies](../../packages/web/src/store/outbox/queued-op.ts) · [Session status transitions](../../packages/shared/src/sessions/kind/session-state.ts) · [Bounded model](multi-tab-external-review-3-model.ts)

For a concrete direct-send case, T's last confirmed change set its title from X to Y. A queues a change to Z that has not reached the server. B invokes the timeline undo of the change to Y. It bypasses the queue, succeeds while the current title is Y and sets it to X. A's older edit then commits Z. In device order the change to Z should have made B's undo fail the value check. The user instead gets a successful undo of a value they had already superseded.

### 10. Ordinary day-plan drags overwrite independent moves, and an open editor ignores incoming order

1. A and B both open the ordered plan `[a,b,c,d]`. A moves b before a. B moves d before c from its old view.
2. The web app sends the complete arrays `[b,a,c,d]` and `[a,b,d,c]`. Both succeed, in that order. A's move is lost without history. Item-level moves would have preserved both as `[b,a,d,c]`.
3. A's plan editor receives the new ordered task list. Once initialized, `showToday` iterates the existing entries and keeps their order when the IDs are unchanged. A can keep seeing its original order indefinitely and overwrite B on the next drag.

**Design and confidence.** High. The field table at lines 45–55 describes per-move requests. The ordinary drag path queues `DayPlanOp.SET`, even though a server MOVE exists. Send individual placement/removal intents from the UI, reserve full replacement for explicit replacement, and render incoming authoritative order with outstanding local moves reapplied. Test both the saved plan and the two already-open editors. [Plan editor and submission](../../packages/web/src/days/day-plan-service.ts) · [SET and MOVE](../../packages/shared/src/days/kind/day-plan-operations.ts)

### 11. Deleting an empty domain and filing into it can both succeed

1. A starts creating a task in domain D and resolves D as live. Pause before the task insert.
2. B finds no tasks in D, soft-deletes D, writes a membership change and commits.
3. A inserts the task against D's still-existing primary key and commits. A valid creation reply names a domain which cannot be selected. A device processing the membership removal and another taking a snapshot can also disagree about D's contents.

**Design and confidence.** High. There is no serial order that permits both successes. The “empty” scan and domain lookup lack a common lock, and task visibility joins the membership without requiring a live domain. An even simpler snapshot discrepancy needs no overlapping transactions. Create an event in a domain with no tasks, load it on A, then delete the domain. The deletion checks tasks only, retains membership rows, and tells A to drop D. A fresh device's events snapshot still includes the event. Define what an empty domain means for events and give every point read, snapshot and notification the same live-domain predicate. Lock the domain across admission and deletion, or use serializable transactions with retry. [Product rule](../design.md#being-in-a-domain) · [Delete and resolve domain](../../packages/server/src/domains/domain-store.ts) · [Task creation](../../packages/server/src/tasks/task-server-kind.ts) · [Event and task snapshot readers](../../packages/server/src/changes/feed-kinds.ts)

### 12. Concurrent comment additions can fail, and a comment can be accepted after its parent is purged

1. A and B post distinct comments on T. Both insert statements can evaluate the same `max(number) + 1` before either commits. The unique index admits one. The other request fails despite valid content. Under a burst the same queued comment can exhaust its retry budget.
2. For a separate race, A resolves the visible parent of a new comment while T is in the bin. Pause before insert. B purges T and its comments, leaving a scrubbed task row. A then inserts against that still-valid foreign key. The internal code can read the parent by ID without a visibility check and commit the comment after the purge. Regular clients cannot see the accepted writing, and it escaped the scrub.

**Design and confidence.** High for both code paths under Read Committed. The first collision alone causes an error, and a subsequent retry normally succeeds. The second is silent and survives a refresh. Lock the parent before validating it, allocating the ordinal and inserting, and use that same exclusion in purge, uncreate and scope changes. [Comment creation and numbering](../../packages/server/src/comments/comment-server-kind.ts) · [Visible and internal task lookup](../../packages/server/src/tasks/task-store.ts) · [Purge](../../packages/server/src/tasks/purging.ts) · [Unique constraint](../../packages/server/src/database/schema.ts)

### 13. A session can permanently omit a task that becomes visible again

1. S contains planned task T. A device takes its first copy while T is soft-deleted, or outside the person's domains. S's snapshot omits the entire item, including its minutes and outcome.
2. B restores T or makes T visible again. No one edits S. The feed delivers T. Reading on to the end, including a domain copy if needed, supplies no personal session row for S.
3. A's session view still omits T. A fresh copy taken now includes it. An edit based on the incomplete plan can then remove the item from the server.

**Design and confidence.** High. This answers the open question at line 266. The UI refreshes embedded tasks it already knows by ID, but it cannot synthesize a missing session item. In the other direction it can retain a soft-deleted item because the task map also holds the bin. A raw session record can retain an old embedded task body even when the UI filters it. Prefer stable session item data plus a visibility-aware local join, or emit personal session invalidations for all relevant changes, including access and restores. Do not expose hidden task data merely to support the join. [Server session projection](../../packages/server/src/sessions/session-rows.ts) · [Session feed](../../packages/server/src/changes/feed-kinds.ts) · [Client join](../../packages/web/src/sessions/session-queries.ts)

### 14. Two tag renames can produce a server state impossible in either order

1. The only tagged tasks are X with “red” and Y with “blue”. A asks the API to rename red to blue. Its transaction enumerates X.
2. Before either writes, B asks to rename blue to red. Its transaction enumerates Y.
3. A updates X and commits. B updates Y and commits. The result is X blue, Y red. In either serial execution both would have the same tag.

**Design and confidence.** High at the normal Read Committed isolation level. The task targets are disjoint, so row locks and ordered log sequence allocation cannot prevent this. The feed will faithfully copy the wrong joint result. This is the existing **online** rename, independent of the decision against offline rename. Make predicate-based operations serializable with retry, or protect the affected tag namespace across selection and writes, including other operations that can add or remove tags. [Rename transaction](../../packages/server/src/tags/tag-service.ts) · [Change-log lock](../../packages/server/src/changes/change-log.ts)

### 15. The app can tick a different occurrence from the one the person saw

1. A's control shows Monday for repeating T. A clicks Done while an earlier same-tab action is still completing. The click is queued in the page's change order with Monday's task object.
2. B completes Monday and commits. A's feed catches up to Tuesday before its queued click is processed.
3. A's change service substitutes its latest cached T and derives the occurrence date from that. It submits Tuesday. The server correctly accepts a second completion.

**Design and confidence.** High from the code path. The existing integration test covers B acting before A **hears** the update. It does not cover A hearing it after the click but before converting it to a request. This violates the normal app case at line 51 and is separate from the accepted undated agent/session behavior. Freeze the occurrence identity at the UI action boundary and retain it through queueing, reload and retry. [Task change construction](../../packages/web/src/tasks/changes/task-changes-service.ts) · [Per-tab ordering](../../packages/web/src/tasks/changes/change-order.ts) · [Existing test](../../packages/web/src/tasks/changes/task-changes-service.iwbt.ts)

### 16. Two editors share one recovery slot for different drafts

1. A types a comment on T. B types a different comment on T, and its draft write completes. Both use the same recovery key.
2. A posts its own comment and its unconditional draft deletion completes. B's window is then reloaded or discarded.
3. B's writing has neither a queued row nor a draft. No refusal, history entry or notice reveals the loss. Even without the deletion, whichever tab wrote last can be the only draft recovered.

**Design and confidence.** High from the editor and storage paths. This is silent on an ordinary reload, including the forced reload at line 206. Notes have a related race. Their conditional cleanup reads a draft and later deletes it in a second transaction, so a different draft can be written between the two. Keep independent recoverable drafts per editing session and make consume/delete conditional on the draft revision in one transaction. Queue insertion and consuming that revision should also survive a close between them. [Comment draft key and cleanup](../../packages/web/src/tasks/comments/comments-service.ts) · [Draft scheduling](../../packages/web/src/local/drafts.ts) · [Draft transactions](../../packages/web/src/local/local-db.ts)

### 17. A logout count precedes a network round trip during which another tab can save

1. A counts zero unsent rows and starts ending its server session. The reply is slow. The user switches to B and writes a comment. Its IndexedDB transaction completes.
2. The server has already ended the session, so B's send cannot succeed. A finally receives the logout response and deletes the database based on its earlier zero count.
3. B reloads on the database version change. Its comment has gone without the warning required by rule 2.

**Design and confidence.** High. Lines 205 and 300 consciously accept a near-simultaneous edit. The interval includes a network request and can last human-scale seconds. The reportable distinction is silent loss of an edit the user had time to make normally. If a “closing” flag remains undesirable, preserve newly queued rows for the original person when final cleanup finds an unapproved ID. Count or compare-and-delete by row identity, since one row can finish while another replaces it without changing the count. [Sign-out count](../../packages/web/src/sign-in/sign-out-service.ts) · [Network then database deletion](../../packages/web/src/sign-in/app-sign-out.ts)

### 18. Removing rows only from the stored starting copy can retain data fetched during catch-up

1. D has just been joined and the device has no D records on disk. A stages T and its comment C from the joined-domain snapshot.
2. Before the required final feed read, membership ends. The server sends a scope removal. There need be no individual tombstone for T or C.
3. If the implementation calculates removals _only_ from the original stored rows as in line 115 and then puts its accumulated new records, it deletes zero rows and writes T and C. No subsequent change need mention either one.

**Design and confidence.** Conditional on this interpretation of the save algorithm. An in-memory implementation that actually applies each scope removal to the current staged state passes this trace. Specify that removals affect staged puts as well as persisted rows, compute the final delta after all scope events, and resolve comments using their parent's effective location. Also test the reverse case, a task moved into a surviving domain during the same pass. The model below uses replacement on the staged state. [Scope processing](../../packages/web/src/store/store-records.ts) · [Audience-filtered feed](../../packages/server/src/changes/feed.ts)

## Progress, recovery and implementation gaps

### 19. Two idle visible windows can keep each other syncing forever

1. A reads an empty final page at head H, saves H, increments the write number and broadcasts.
2. B reads the new number. Lines 165–171 tell it to sync. It gets the same empty page, saves H again, increments and broadcasts.
3. A observes B's number and does the same. Repeat with no outside writes, queue entries or lost messages.

**Effect and confidence.** High for a literal implementation of lines 107–115 and 169–171. A stream of reads, IndexedDB writes and broadcasts persists on an idle account. A competing long catch-up can repeatedly lose its compare-and-swap. Today's `#readFeed` skips an unchanged cursor and unchanged data. Preserve such a no-op case, extended to acknowledgment and queue-state changes, and distinguish “reload what another tab already fetched” from “the server needs reading”. A negative acknowledgment can require a real queue update even at the same cursor. Test that two visible tabs become idle after a finite number of messages. [Current pull](../../packages/web/src/store/store-service.ts)

### 20. Waiting for an unbounded moving head or an unchanging marked set can starve every save

1. A starts from an old cursor. Before each subsequent request an agent commits another page's worth of relevant changes. Every page reports more. All requests succeed, but A never publishes anything. Closing A discards all its progress.
2. A different execution needs very little server traffic. A finishes a costly catch-up. Before its save, B marks one new ID absent from the final request. The save correctly fails. Arrange one new mark per attempt. Both the external changes and acknowledgment cleanup can be postponed indefinitely.
3. With no successful saves, marked IDs accumulate. Every final read must name all of them. If the eventual transport has a finite URL/body/parameter limit, a device that crosses it can stay stuck even after the writers stop. Simply splitting the IDs across unrelated read snapshots loses the acknowledgment proof.

**Design and confidence.** High for both starvation schedules at lines 69–99 and 199. The transport cutoff is **unconfirmed** because the new endpoint has not been specified. Today's page size is 1,000 visible log rows. The minute bound needs a progress assumption. Give catch-ups a finite consistent target, for example a server snapshot token that also covers values, scopes and receipts. A cursor ceiling alone is insufficient with current-value reads. Bound outstanding marks or briefly defer _new markings_ during a final read, with crash-safe recovery, while still allowing new edits to queue. Specify a bounded acknowledgment transport and test both exhaustion and recovery. [Server paging](../../packages/server/src/changes/feed.ts) · [Current GET interface](../../packages/server/src/changes/feed-routes.ts)

### 21. A parked row can either block later changes forever or be sent again without Try again

1. A marks edit E on T. The server refuses it and A parks it. B queues independent edit F on the same T. The literal guard at line 109 sees an earlier **unanswered** row. E is never answered, so B cannot send F, even if the cause of E's refusal is permanent.
2. Conversely, B selected E before A parked it and is paused before its mark transaction. It resumes afterwards. E is still present and has no earlier conflict. Those are the only checks in the table. B starts a _new_ request for E even though every screen now calls it set aside.
3. A related stale response can undo Try again. Two copies of attempt 1 are refused. A receives its refusal and parks E. The user retries. Before attempt 2 is claimed, B's delayed refusal from attempt 1 parks the row again. No copy of attempt 2 need ever be sent.

**Design and confidence.** High as missing transitions in lines 97–111 and 142–158. An already-transmitted request that eventually applies is explicitly accepted. The second trace starts a fresh one from a parked row. Give parked, ready, marked and answered rows explicit send eligibility, define whether each blocks _ordering_ or a _prerequisite_, and condition negative replies, Retry and Discard on the stored row's current attempt/state. Keep “ever marked” sticky and keep the operation ID stable. Use an attempt generation for negative replies, while accepting proof of success for any generation. Read and update dependent rows transactionally. Today's retry/discard code acts on the tab's memory and a discard can remove dependants separately. [Queue transitions](../../packages/web/src/store/outbox/outbox.ts) · [Existing storage guards](../../packages/web/src/store/replica-storage.ts)

### 22. “Read the queue” cannot fetch the matching records in the specified transaction

1. B has an old copy before append E and shows E from the queue. A atomically finishes E. B opens the read-only transaction in line 112 over `outbox, meta`. It sees E absent and the write number increased.
2. It cannot now add `records` to that transaction. If it keeps the queue and opens a second read for the records, A can finish another append F between the reads. B can get a copy containing F and a queue still containing F.
3. Even a successful save can publish the wrong queue in its own window. A starts a read. B adds unmarked U. A's two save guards still pass. If A publishes its pre-fetch queue minus confirmed IDs it temporarily hides U, although U is safe in IndexedDB.

**Design and confidence.** Certain about the browser's fixed transaction scope. The visible failure depends on how the implementer resolves the contradiction at lines 107–120. Open a read-only transaction over all three stores from the start and only read records when needed, or discard both preliminary results and reread all three together. In a successful save, return the actual post-write queue, including newly added, cancelled and parked rows. Install complete snapshots in order in memory, including after resume. A queue-only mutation need not advance the copy write number. [IndexedDB transaction scope and scheduling](https://www.w3.org/TR/IndexedDB-3/#transaction-construct)

The expected position/write number must also be immutable **for the lifetime of the pull that used it**. A starts from generation 4, B saves generation 5, A processes a visibility or timer callback and reloads 5, then A's older network response arrives. Comparing against a mutable “last saw” value of 5 lets the obsolete candidate commit. Capture 4 at the start and reject its save, or serialize all the in-memory transitions that could change that basis. Test this interleaving inside one tab as well as the usual two-writer collision.

### 23. A missed live hint can leave a visible server-only view stale indefinitely

1. A leaves T's timeline open. An agent edits T. The database and log commit. Announcing to the live listeners fails, and the live connection stays open.
2. A's minute timer reads the feed. T updates, but the timeline is a separate query. The minute row at line 170 only reads the feed. The view refresh at line 165 needs a visibility transition.
3. A stays visible, with no further events, focus change or navigation. The new title and old timeline remain side by side.

**Design and confidence.** High for the event table and current cache boundaries. Staleness of an active query does not itself start a request. Include active non-replicated views in the fallback, or invalidate them from a relevant head/revision change. Some metadata lacks a record in the replicated kinds, so specify how those views get refreshed too. Also carry sufficient outcome information to callers waiting on an operation. If B sends and A sees only the subsequent deletion, today's `Outbox.load` rejects the waiter as “sent or taken back in another tab”. An ID-only confirmation cannot correct A's predicted undo values from the actual server change. Make confirmation observable to interested tabs, with a way to fetch the true outcome by ID when required. [Live invalidation](../../packages/web/src/api/use-live-changes.ts) · [Query defaults](../../packages/web/src/app/query-client.ts) · [Undo correction](../../packages/web/src/undo/undo-service.ts)

### 24. Session and task operations can deadlock, and validating a start too early can leave a hidden running task

1. S currently runs T. Device A finishes T through S, locking S. B deletes T, locking T. B's stop-on-delete query waits for S's row. A's status effect waits for T. PostgreSQL aborts one transaction. Both cannot commit partial changes, but repeated collisions can exhaust the web retry budget and park an otherwise valid edit.
2. In a different schedule S has planned T but no current task. A resolves “start T” while T is live. B deletes T and commits before A publishes the start. The delete scan finds no session running T. A records T as current, finds no live T for the task effect, skips the effect and commits. Restore T later. The session can show T as running since the earlier start, including time it was deleted.

**Design and confidence.** High from the opposite lock orders and the start/skip code. Locking the task before deciding its **status effect**, the fix at line 234, cannot retroactively validate the session change. Serialize the shared session/task transition, revalidate the intended task and membership under lock, and retry the _whole_ transaction on deadlock or serialization failure with bounded backoff. The current follow-on fix has a second lock cycle. Two opposing link changes can each hold FOR UPDATE on their source and request KEY SHARE on the other's source before either obtains the graph lock. Also, following 1,000 links without reaching the end returns “no loop”. A chain longer than that can be closed into a cycle even sequentially. Fail closed on an exhausted traversal or use a complete cycle check. [Session effects](../../packages/server/src/sessions/session-effects.ts) · [Delete effects](../../packages/server/src/sessions/deleted-tasks.ts) · [Session rules](../../packages/shared/src/sessions/kind/session-state.ts) · [Follow-on locking](../../packages/server/src/tasks/follow-ons.ts) · [PostgreSQL deadlocks](https://www.postgresql.org/docs/17/explicit-locking.html#LOCKING-DEADLOCKS)

### 25. Saving an edit based on a pending creation needs a check at enqueue time

1. Offline, both tabs show T from queued create C. B prepares a comment on T and pauses before opening its add transaction.
2. A takes C back. No dependent is stored yet, so the undo transaction succeeds.
3. B performs line 108's unconditional add and reports success. T is absent from both the server and the outbox. When sent, the comment is refused. The writing should survive in a parked row, but the accepted local action was never valid in the order the transactions completed.

**Design and confidence.** High as a contradiction between “always” at line 108 and “made again after a reload” at line 120. The mark-time ordering check cannot distinguish a successfully completed prerequisite from a cancelled one after both have left the queue. Validate the edit's prerequisite against the stored creator or the matching replica generation _in the add transaction_. On a changed basis, reload and re-evaluate while retaining the user's actual text and editing base. If B commits first, the existing undo dependency check should protect it. [Queue add and cancel](../../packages/web/src/store/outbox/outbox.ts) · [Atomic take-back](../../packages/web/src/store/replica-storage.ts)

### 26. Some offline effects described as visible are never projected

1. Offline A selects “make this checklist item a task”. The queue records the parent checklist operation with a child ID. The local task kind can show a linked item, but supplies no task-creation effect. No child appears in the task map.
2. B reloads the same database offline and follows the link. The new task is absent for the entire offline period. After upload the server creates the child transactionally. A status change with an attached comment likewise gets its comment through a server effect with a server-generated ID.

**Design and confidence.** High from the two projections. Lines 132 and 200 promise each operation's effects once, including before confirmation. There is no generic derivation of server effects in the browser. Enumerate required visible effects per operation. Give predicted children stable IDs or explicitly define the pending UI until the server assigns one. Include nested creates in dependency/cancellation checks. Compare a fresh offline tab to the tab that originated the change. [Task client kind](../../packages/web/src/store/kinds/task-client-kind.ts) · [Local application](../../packages/web/src/store/kinds/local-apply.ts) · [Server child creation](../../packages/server/src/tasks/task-effects.ts) · [Attached comments](../../packages/server/src/tasks/change-comments.ts)

### 27. The growth costs include full historic answers and a possible permanent local save failure

1. An agent makes N keyed edits to a long-lived task with large notes. Even if it only changes a scalar, each stored answer includes the shown record. Actual changes add log/history rows. The server keeps keys for the life of this task. Space consumed by answers grows at least with N for a fixed record size, and can grow quadratically in N if the notes themselves grow by a fixed amount per operation.
2. Separately, a device whose full replica approaches its storage quota has a marked edit that the server accepts. The next whole save aborts for quota. Every identical retry can abort, so the device keeps the old copy and the acknowledged edit indefinitely even on a healthy network.

**Design and confidence.** High for the storage representation and unbounded retention at lines 158 and 267. The size or frequency at which a particular device fails is **unconfirmed**. Keep compact receipts separately from full replay bodies, give pruned feed history an explicit snapshot fallback, and handle persistent save failure visibly while preserving unsent writing. A quota error must not advance the in-memory published position as though the transaction committed. [Receipt body](../../packages/server/src/kinds/op-idempotency.ts) · [Change log](../../packages/server/src/changes/change-log.ts) · [WebKit quota and eviction](https://webkit.org/blog/14403/updates-to-storage-policy/)

### 28. One live connection per visible window can exhaust the transport used by polling

1. On an HTTP/1.1 browser-to-origin connection pool with six slots, six visible Taxa windows each establish an EventSource. Their heartbeat streams stay open.
2. A task changes. The windows schedule feed requests. Those requests and sends can queue behind the streams, and subsequent timer polls use the same pool. Nothing requires a slot to become free until a window hides or a stream drops.

**Design and confidence.** Conditional. The HTTP/1.x browser limit is documented. The negotiated protocol, connection allocation and reproduction on Taxa's deployed path are **unconfirmed**. Lines 160–175 make each tab's socket independent, but all sockets can share a transport limit. Verify multiplexing on supported deployments, or arrange that ordinary requests retain capacity, for example with polling-only fallback that closes the stalled stream. [MDN on SSE connection limits](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events#receiving_events_from_the_server)

### 29. Domain creation has a crash window outside the operations core

1. A sends a keyed create-domain request. The domain, membership and log entries commit. The server process dies before the outer helper stores the idempotency answer.
2. A retries the identical request after restart. The key is absent and the domain prefix is taken. A receives a refusal for an action that succeeded, and further identical retries cannot recover its success reply.

**Design and confidence.** High. The prefix constraint prevents duplicate domains in this trace. The inconsistency is between the committed action and its permanently missing receipt. The broad claim in lines 35–37 and 128 needs either a narrower API contract or a transactional claim shared with domain creation. A uniqueness collision on concurrent requests should also yield the original outcome for identical requests. [Domain route](../../packages/server/src/domains/domain-routes.ts) · [Separate receipt write](../../packages/server/src/http/idempotency.ts)

### 30. An unreadable update can leave an older readable value displayed indefinitely

1. A supports the current task format and displays T. A newer server sends a replacement PUT for T containing a value A's schema cannot parse. A accepts the feed envelope and advances the cursor.
2. The existing `keepUnread` path stages the raw row for storage but leaves the old parsed T in the in-memory map. If no other in-memory change happened, today's `change.changed` can also be false.
3. Without another T update, a still-open tab can continue showing the old title or status while a fresh tab reading the raw row omits T. A future build cannot repair a skipped raw write by reading forward from that cursor.

**Design and confidence.** High for the existing map behavior, conditional on retaining it in the new save. Lines 115–119 promise memory/disk agreement and lines 206–208 address version skew. Count raw writes and drops as dirty, evict a superseded parsed value immediately, and keep raw unknown data together with sufficient scope/parent metadata for later removals. Gate incompatible envelopes with a minimum client version. [Raw and parsed record handling](../../packages/web/src/store/store-records.ts) · [Version-skew contract](../offline.md#11-version-skew)

## What the central protocol does guarantee

The checkout has advanced beyond the draft's “first, bugs” list. The notes editor passes the base of its local merge, refusals distinguish writing, linked-checklist changes generate invalidations, creation undo examines later task history, follow-on checks take a graph lock, and the session status effect reads a locked task. The findings above concern remaining cases, including different entry points to the same apparent feature. [Notes editor](../../packages/web/src/notes/notes-draft-service.ts) · [Linked checklist invalidations](../../packages/server/src/tasks/linked-items.ts) · [Outbox refusals](../../packages/web/src/store/outbox/outbox.ts)

Suppose the starting copy is correct, every visibility/value change is discoverable by that reader, and the final page, the current head and the per-person receipts use **one Repeatable Read snapshot**. A feed response can then settle a change even when its POST reply was lost. An ID absent from the request cannot sneak into the copy and remain active in the outbox: it must have been marked before sending, and a still-marked unasked ID invalidates the save. A late POST that commits _after_ the read is safely missing from both that snapshot and its confirmations. Its row remains for a later read. Only the final page's requested set and receipts may authorize removal. PostgreSQL's default Read Committed transaction would be insufficient for the final-page query and the receipt query. [Current Repeatable Read feed](../../packages/server/src/changes/feed.ts) · [PostgreSQL isolation](https://www.postgresql.org/docs/17/transaction-iso.html)

For the ordinary keyed operations core, a crash before PostgreSQL commit rolls back the receipt, record, effects and log entries together. A crash after commit and before reply leaves them available to the next read or retry. Multiple log rows from one transaction can straddle a feed page boundary, but the draft publishes only a final page. Empty pages still need receipts for successful operations with no log row. On the device, a transaction which aborts before committing must leave the starting copy, position and queue intact. A tab can die just after commit and before the broadcast or memory update. Opening the three stores together recovers the committed state. These properties do not require electing a tab. [Server transaction](../../packages/server/src/kinds/apply-op.ts) · [Sequence allocation](../../packages/server/src/changes/change-log.ts) · [IndexedDB commit](https://www.w3.org/TR/IndexedDB-3/#commit-a-transaction)

## Browser assumptions and evidence limits

- **Suspension and delivery.** A marks an edit, starts a request, then hides and is discarded. Its success handler may never run, whether the server commits or not. “Sends already under way finish” at line 166 cannot be a precondition. Let another visible tab resume from the durable mark. Treat a resumed callback as a response from its original account, attempt and read generation. A fresh stream on return is sensible. Actual iPhone stream behavior was **unconfirmed** here. The 15- and 60-second intervals are scheduling targets conditional on a runnable page and available I/O. [Chrome Page Lifecycle](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
- **BroadcastChannel and Web Locks.** A can commit and close before posting a message. A back-forward-cached document may also miss the message. HTML selects eligible receivers by storage key and channel name, excludes the sender and queues delivery tasks. Hidden and ineligible are different states. Explicit startup/resume reads are appropriate. A Web Lock would be held for the lifetime of its callback's promise; visibility alone does not release it. No correctness step in this proposal needs such a lock. WebKit documents separate Home Screen and Safari website data, supporting the treatment as separate devices. [HTML broadcasting](https://html.spec.whatwg.org/multipage/web-messaging.html#broadcasting-to-other-browsing-contexts) · [Web Locks lifecycle](https://www.w3.org/TR/web-locks/#locks) · [WebKit storage isolation](https://webkit.org/tracking-prevention/)
- **Upgrade progress.** A holds the old database connection and freezes. B requests the new version. Upgrade waits for the older connections to close. The algorithm waits for version-change events to fire before notifying the new opener that it is blocked, so a UI relying solely on the blocked callback has no prompt wall-clock deadline. Start the explanatory timer when opening, clear it on success, and close idle handles on lifecycle transitions. The request may still need the user to close the old window as Matt allowed. Delivery timing in individual browsers is **unconfirmed**. [IndexedDB opening algorithm](https://www.w3.org/TR/IndexedDB-3/#opening) · [Chrome's frozen-state guidance](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
- **Durability.** The existing outbox asks for strict durability. Publish success after transaction completion, not request success. Strict durability is a browser hint. The draft's accepted rare device-loss and backup cases do not alter the verdict. No real browser crash, iPhone lifecycle, deployment transport saturation or complete production restore was tested in this review. [IndexedDB transactions and durability](https://www.w3.org/TR/IndexedDB-3/#transaction-construct)

## Independent bounded check

Run `nix develop -c node docs/research/multi-tab-external-review-3-model.ts`. The run used the pinned Node v24.19.0. [TypeScript source](multi-tab-external-review-3-model.ts)

- **Catch-up.** One task starts in A. It may move among A, B and an inaccessible domain, with A always joined and B independently left/rejoined. The search interleaves up to four server changes with one-row current-value pages, current-membership filtering, a separate domain replacement and the mandatory tail read. In **1,426 terminal page snapshots** the staged task matched the reference visibility and location. This supports the staged replacement algorithm under those bounds.
- **Ordering.** Two rows already queued, one session start and one direct task status change, each mark, apply and answer in order. Of **20** possible schedules under primary-record matching, **10** finish in the wrong task status. With a dependency for the shared task, only **one** schedule is admitted and it preserves the status. Counts describe schedules, not probabilities.
- **Limits.** The two checks are independent. They do not execute Taxa, PostgreSQL or a browser. They omit comments, multi-page domain snapshots, receipts, multi-tab storage contention, retries, crashes, restores, schema migration and authentication. The catch-up reference is taken at the _same server cut_. A random test comparing a saved catch-up to a later fresh HTTP snapshot under live writes can falsely report divergence. Freeze the reference writer or record server state at the exact terminal snapshot, including successful no-ops and membership.

## Overall view

**Keep the feed acknowledgment and the atomic copy-plus-outbox save. Revise the design before building the complete release.** The transaction scheme solves the lost-reply and stale-writer problems under identifiable preconditions. The highest-value changes are to repair the starting copy at migration, serialize destructive and compound server operations with the facts they check, bind every route to its expected person, order edits across their actual effects, and give catch-up a way to finish and become idle.

I would gate release on a poisoned old database upgrading cleanly, a restored task surviving Empty Bin, a successful two-tab edit preserving the order of a session effect, a device matching a fresh snapshot after task hide/restore, and two idle visible windows making no self-sustaining requests. These are different failure modes. Passing the single-task receipt model alone would leave each of them possible.
