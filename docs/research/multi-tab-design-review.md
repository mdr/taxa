# Taxa offline sync across tabs: where the design stands

Review of `docs/one-tab-sync.md` (second draft) against the code at `8929168`, 8 December 2026. Read-only: nothing in the repo was changed. One scratch script was run from outside the repo (path in section 1.2), and the existing `two-tabs.test.ts` was run once (4 tests pass).

Each finding is marked:

- **[run]** confirmed by running code
- **[traced]** followed through the code by reading, with file and line
- **[sourced]** from an external page, linked
- **[inferred]** my reasoning from the above

Paths are relative to `~/repos/mdr/taxa`. `web/` means `packages/web/src/`, `server/` means `packages/server/src/`.

## Verdict

The parts already built are in better shape than the draft suggests, and the draft proposes more machinery than this app needs.

- **What is built is nearly safe with every tab syncing.** One hole of the same family as the two fixed in `8929168` remains (section 1.2), and it is small to fix.
- **The draft's owner tab is not needed for correctness**, as the draft itself says. Its remaining benefit is fewer connections and requests, which matters little for one person with a handful of tabs.
- **The draft's takeover scheme is the weakest part.** It combines a browser lock, a token in the database, a heartbeat and a forced takeover. No system I found combines these. Traced through, it has a state where nobody syncs, and its heartbeat can be delayed by the very write it is meant to be independent of (section 1.4).
- **The design departs from its closest relatives in one place that causes real work:** a change is treated as confirmed when its HTTP answer arrives, not when the feed has caught up to it. That is where the "effects held on screen" code, the planned outcomes store and the multi-record gap all come from (section 2).
- **My recommendation:** no owner. Every visible tab syncs for itself; hidden tabs finish sending and stop receiving. Close the remaining hole, tell other tabs to look again over a BroadcastChannel, make the server's answer carry every record the change touched, and build the phone-side reporting before any more sync work. Details in section 3.

## 1. State of the design

### 1.1 What is built, and sound

| Property                                                                                                          | Where                                                                                          | Status                                                                                   |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A feed page and its cursor are written together, only if the saved copy is still where this tab last found it     | `web/store/replica-storage.ts:161-177`, `178-192`; caller `web/store/store-service.ts:404-418` | Sound **[traced]**; both original bugs stay fixed **[run]** (`two-tabs.test.ts`, 4 pass) |
| A change is on disk, with strict durability, before it counts as made                                             | `replica-storage.ts:194-197`; `web/store/outbox/outbox.ts:177-196`                             | Sound **[traced]**                                                                       |
| A change is marked as perhaps sent before the request goes; the mark survives a network failure; no mark, no send | `outbox.ts:288-296`, `325-327`; `replica-storage.ts:207-213`                                   | Sound **[traced]**                                                                       |
| A marked change can't be taken back, only undone                                                                  | `replica-storage.ts:214-222`; `web/undo/undo-service.ts:358-377`                               | Sound **[traced]**                                                                       |
| The server applies a change id at most once; a second request with the same id waits for the first                | `server/kinds/op-idempotency.ts:36-59`; `server/kinds/apply-op.ts:250-258`                     | Sound **[traced]**                                                                       |
| A refused change leaves no trace of its id                                                                        | The id is inserted inside the transaction that the refusal rolls back: `apply-op.ts:250-258`   | True **[traced]**; consequence in 1.3                                                    |
| Change-log numbers are committed in order                                                                         | `server/changes/change-log.ts:63-86` (advisory lock at line 69)                                | Sound **[traced]**                                                                       |
| A feed page's records and cursor agree                                                                            | Repeatable-read transaction: `server/changes/feed.ts:71-110`                                   | Sound **[traced]**                                                                       |
| A change is sent as its own person's only                                                                         | `server/kinds/ops-routes.ts:62-63`                                                             | Sound **[traced]**                                                                       |
| One tab sends before it reads the feed, never both at once                                                        | `store-service.ts:330-339`                                                                     | Sound within one tab **[traced]**                                                        |

Two things that work better than the draft assumes:

- **Undo of a change another tab sent already works.** The undo names the change's id (`undo-service.ts:374`), and the server finds the version from the id it kept (`server/kinds/op-undo.ts:41-44`, `op-idempotency.ts:80-98`). The originating tab's wait is rejected with "sent or taken back in another tab" (`outbox.ts:161-163`), which costs only the corrected label and the changed-fields correction (`undo-service.ts:242-251`). So the planned outcomes store is a refinement, not a correctness need. **[traced]**
- **Two tabs sending the same change is the normal case today, not an accident.** `claim` succeeds for any tab that finds the row, whether or not another tab has marked it (`replica-storage.ts:207-213`). So any tab that has loaded the queue sends every change in it. The server makes that harmless, and each tab still sends in order because it waits for its own answer before going on (`outbox.ts:270-277`). **[traced]**

### 1.2 A remaining bug in 8929168: a late answer puts back a record the feed removed

**[run]** Script: `/private/tmp/claude-502/-Users-matt-repos-mdr-tasky/4c3612d3-f1b8-4934-8bba-d7e526414cc0/scratchpad/fable-review/late-answer.ts`, run with `nix develop -c node --experimental-transform-types`. It uses the repo's own `StoreService`, `FakeStoreApi` and `MemoryReplicaStorage`.

The cause: saving an answer writes the record with only a version check, in a transaction over `records` and `outbox` that never reads the feed position (`replica-storage.ts:223-232`, called from `store-service.ts:239`). The position check added in `8929168` covers `save` and `replace` only.

The interleaving:

1. Tabs A and B share the device's copy. Both hold task T at version 1.
2. A renames T. The request reaches the server, which makes version 2. A's answer is slow to arrive.
3. Something else makes T disappear for this person (purged, or moved out of their sight). The feed now says `GONE` for T.
4. B catches up. It finds A's change in the queue and sends it again; the server returns the same answer. B saves it, then reads the feed, drops T, and saves the new cursor. The device has no T. Correct so far.
5. A's answer arrives. `answered` finds no T on the device, so the version check passes, and it writes T at version 2.
6. A then reads the feed from its own older cursor. Its save is refused by the position check, so it reloads from the device, which now has T back, at a cursor past T's removal.

Output of the run:

    B after pull: [] device: [] cursor 2
    A after its late answer: [ 'Fix the kitchen tap@v2' ]
    device: [ 'Fix the kitchen tap@v2' ] cursor 2 server head 2
    a tab opened afterwards shows: [ 'Fix the kitchen tap@v2' ]

T stays on the device until something else changes it on the server or the copy is fetched whole again.

How much it matters: little in practice. A task in the bin is still a `PUT` (`docs/offline.md:641-642`), so `GONE` only comes from purging, a move out of sight, or leaving a domain, and it has to land in the moment between the server applying A's change and A hearing back. But it breaks the rule the last commit was written to establish, and the same shape applies to any write that changes `records` without moving the cursor.

The underlying point: **the feed position is not a complete version of the saved copy.** Writes that leave the position unchanged (an answer; the first two saves when joining a domain, `store-service.ts:438-445`) are invisible to the check. **[traced]**

Fix, either of:

- Include `meta` in the answer's transaction and write the record only if the copy is still where this tab last found it; otherwise only remove the change from the queue and let the feed bring the record.
- Keep a number in `meta` that every write to `records` raises, and make that number (not the feed position) what each write expects to find. The draft already plans such a counter for telling other tabs to look again; this gives it a second job.

A smaller cousin, memory only: a change sent directly (not queued) puts its answer in the tab's memory with only the version check (`store-service.ts:183-196`), so the same late answer shows a removed record until that tab reloads. **[traced]**

### 1.3 Other things traced in today's code

- **The live connection is not reopened when the app comes back into view.** `docs/offline.md:682-684` says it should be, because on iOS a stream open when the app was backgrounded can come back dead with no error. The code pulls on becoming visible (`web/store/app-store.ts:99-103`) but `LiveChanges` has no visibility handling (`web/api/live-changes.ts:59-72`), and the server's 25-second keep-alive is a comment line the page can't observe (`server/changes/change-routes.ts:72-75`). If the iOS behaviour is as reported, the installed iPhone app stops hearing of changes after a spell in the background until it is hidden and shown again or reloaded. **[traced]** for the code; the iOS behaviour is **[sourced]** second-hand (Apple forum thread and WebKit bug cited in `docs/offline.md` [28]) and not tested.
- **Every open tab holds its own live connection, hidden or not** (`web/api/use-live-changes.ts:15-30`). Over HTTP/1.1 browsers allow six connections per site across all tabs, and an event stream holds one for as long as it's open ([MDN, EventSource](https://developer.mozilla.org/en-US/docs/Web/API/EventSource)) **[sourced]**. The Taxa server is plain Node HTTP (`server/main.ts:43`) behind whatever proxy fronts it (`nix/module.nix:34`). Whether the browser reaches it over HTTP/2 was not checked. If it doesn't, a seventh tab can't load at all. This is the one concrete cost of "every tab syncs" that could bite one person. **[inferred]**, needs one look in the browser's network panel.
- **A refused change's id is forgotten.** The draft notes this. Traced consequence: a parked change can be tried again under the same id and succeed (intended), and a stray earlier attempt still in the network could apply after the person discards it (not intended, very unlikely). Section 2 gives a cleaner rule than the draft's "record discarded ids".
- **Change ids are kept for ever**, except those of purged tasks (`server/tasks/purging.ts:55-58`); the change log is never pruned (`docs/offline.md:669-670`). Fine at this size. It should be written down as a rule: ids must be kept at least as long as any device may hold an unsent change (lapsed accounts' queues are kept 30 days, `web/local/app-local-db.ts:84`; the server accepts `madeAt` up to 60 days back, `apply-op.ts:42`). **[traced]**
- **The feed and snapshot go by the cookie alone** (`server/changes/feed-routes.ts:43-56`), while the page decides whose database it writes once, at start (`app-local-db.ts:32-46`, checked once at `53-68`). If the cookie changes under an open page, that page writes the new person's records into the old person's database. The draft has this right. On a device only one person uses it can't happen. **[traced]**
- **An upgrade that is blocked says nothing.** `openLocalDb` passes `blocking` and `upgrade` handlers only (`web/local/local-db.ts:30-45`). `docs/offline.md:1392-1393` describes a "Close Taxa's other tabs" message after five seconds; it isn't built. A new build that raises the layout version while an old tab holds the database open, and can't run its handler, waits for ever with no word to the person. **[traced]**
- **Queue order across tabs comes from the clock** (`outbox.ts:203-206`). Two tabs queueing in the same millisecond get the same number. One person can't do that by hand. **[traced]**

### 1.4 The draft, judged

**Sound**

- Every tab adds, takes back and changes queued changes itself, in transactions. Nothing about the queue waits on another tab. (Draft lines 63, 127-133.)
- Nothing sent or received depends on a hidden tab staying awake. (Line 96.) Zero does something similar: it disconnects a hidden tab after a delay, five minutes by default ([Zero, offline](https://zero.rocicorp.dev/docs/offline)) **[sourced]**.
- The mark before sending, and never deleting a marked change unsent. (Lines 110-114.) Built.
- Messages between tabs only say "look again"; the database is the truth. (Line 130.)
- Dropping "fetch everything again when stored records can't be read". (Line 179.)
- Preferring one change on one record whose server rules make the other changes, over batches. (Line 152.)

**Wrong or contradictory**

1. **The cutover argument contradicts the fallback argument.** Line 67 says that without locks every tab syncs for itself and "the feed position check makes that safe". Lines 165-169 say a tab on today's build syncing beside the new owner is dangerous, because its `replace()` writes "without reading any token", and propose a layout-version rise to shut old builds out. Both can't hold. As of `8929168`, today's `replace()` does check the position (`replica-storage.ts:183`). So an old tab beside a new owner is exactly the no-lock case the draft calls safe, provided the old tab is at `8929168` or later. The simpler cutover: deploy `8929168`, raise `TAXA_MIN_CLIENT` past the builds before it, and need no layout rise at all. **[traced]**
2. **The layout rise would itself be a way to hang.** See "An upgrade that is blocked says nothing" above. The draft leans on "the upgrade's `blocked` handling" (line 168), which doesn't exist. **[traced]**
3. **The heartbeat is not independent of the copy.** Line 100 says the heartbeat is "kept separate from the copy so it can't upset a long snapshot". But it's written to `meta`, and a whole new copy is written in one read-write transaction over `records` and `meta` (`replica-storage.ts:180`). IndexedDB starts a read-write transaction only when no earlier unfinished transaction shares a store with it ([W3C IndexedDB](https://w3c.github.io/IndexedDB/)) **[sourced]**. So the heartbeat waits behind the snapshot write. If that write takes longer than the five seconds of silence allowed, a watching tab concludes the owner has stopped and takes over in the middle of it. **[inferred]** from the two; how long the write takes at real size is not measured.
4. **"A change is safe the moment it's made" is weakened by the draft's own queueing transaction.** Line 129 has each queueing transaction also number the change, raise the write counter and (line 139) check the closing state. All three live in `meta`, so the transaction's scope becomes `outbox` plus `meta`. Today it is `outbox` alone (`replica-storage.ts:195`). Under the draft, keeping a new change waits behind every feed page and snapshot the owner is writing, and behind each heartbeat. **[traced]** against the IndexedDB rule above.
5. **Followers' reads can hold up writers.** Line 132 has every tab read the copy, the queue, the outcomes and the counter in one read-only transaction. By the same rule, a read-write transaction waits for earlier unfinished transactions of any kind that share a store. A whole-copy read by each open tab after each change therefore delays the owner's next write and everyone's queueing. Each of those reads also parses every record again (`web/store/store-records.ts:170-178`). **[inferred]**; browsers may do better than the rule requires, not measured.
6. **Two things decide who the owner is, and they can disagree.** The lock says who holds ownership; the token in `meta` says whose writes count. Step 2 (line 82) has a new owner install its token "only if it's still the one it saw when it asked" and otherwise abandon the attempt. Trace: owner A is stuck. B and C both see A's token go silent. B takes the lock by force and installs its token. C, which made its last check just before, takes the lock by force from B. C's install finds B's token, not A's, so C abandons. B's lock request is rejected, so B stands down (line 104). Now C holds the lock and doesn't sync, B holds the token and doesn't sync. Nothing in the draft says C gives the lock back or tries again; recovery waits for someone to notice the heartbeat has stopped, and can repeat. **[inferred]** from the draft's own steps. Firestore avoids this by having one mechanism only, a lease row in IndexedDB that each privileged write checks inside its own transaction ([firebase-js-sdk, `indexeddb_persistence.ts`](https://github.com/firebase/firebase-js-sdk/blob/main/packages/firestore/src/local/indexeddb_persistence.ts)) **[sourced]**.
7. **The case the takeover exists for barely occurs once only visible tabs own.** "Frozen or suspended while visible" needs a tab that is in view and not running while another tab of the same browser is in view and running. When a device sleeps, all its tabs sleep and wake together. What's left is a hung script or a browser bug. The heartbeat (a database write every four seconds for as long as Taxa is in view), the forced takeover and the token are all there for that. **[inferred]**

**Only asserted**

- That one sender, one reader and one connection are "worth doing" (line 11). No measurement or failure is given. For one person the saving is a few requests.
- All browser behaviour (the draft says so at line 248). In particular nothing has been tried on the installed iPhone app, which is where most of the offline use will be.
- That `fake-indexeddb` orders transactions from several connections as browsers do. The earlier research flagged this as the first test to write; it hasn't been.
- That the randomized simulation will find handover bugs. It can only find what the fakes model; lock grants, forced takeover and message delivery would all be hand-written fakes of browser behaviour nobody has observed.
- "Firestore splits the work the same way" (line 63). True for who writes what: secondary tabs add their own changes; only the primary acknowledges them and writes remote documents **[sourced]** (same file as above). Not true for how the primary is chosen, which is the hard part.

**Missing from the draft**

- What the person sees: in a tab that isn't syncing, in two windows side by side offline, and when sync has been stuck for a day.
- The rules the design must keep, written as rules (section 4).
- The late-answer hole in 1.2.
- Reopening the live connection on return (1.3), which matters more to the phone than anything about tabs.

### 1.5 Which stores each transaction locks

Today (`replica-storage.ts`, lines as given):

| Operation                                                     | Mode          | Stores          | Checks position? |
| ------------------------------------------------------------- | ------------- | --------------- | ---------------- |
| `load` (148)                                                  | read          | records, meta   | n/a              |
| `save` a feed page (161)                                      | write         | records, meta   | yes              |
| `replace` whole copy (178)                                    | write         | records, meta   | yes              |
| `queue` a change (194)                                        | write, strict | outbox          | n/a              |
| `claim`, `requeue`, `takeBack` (198-222)                      | write, strict | outbox          | n/a              |
| `answered` (223)                                              | write, strict | records, outbox | **no** (1.2)     |
| drafts (`web/local/local-db.ts:52-58`)                        | write         | drafts          | n/a              |
| kept answers for start-up (`web/local/kept-answers.ts:10-12`) | write         | meta            | n/a              |

What waits on what today: queueing a change waits only for other queue writes and for an answer being saved. It never waits for a feed page or a snapshot. That independence is worth keeping.

Under the draft:

| Operation                                                | Stores                          | Now waits behind                                  |
| -------------------------------------------------------- | ------------------------------- | ------------------------------------------------- |
| Queue a change (number, counter, closing state, `needs`) | outbox, meta                    | every feed page, snapshot, heartbeat, answer      |
| Heartbeat                                                | meta                            | every feed page, snapshot, answer                 |
| Save an answer with its outcome and token check          | records, outbox, outcomes, meta | everything                                        |
| Follower's read                                          | records, outbox, outcomes, meta | every earlier write; and later writes wait for it |

In effect every write in every tab runs one at a time. That is fine for throughput at this size. The cost is that the two things that should never be slow (keeping a new change, and the heartbeat) are tied to the one thing that can be slow (writing a snapshot).

If any of the draft is kept:

- Number changes with the object store's own key generator instead of a counter in `meta`. It never goes backwards except when a transaction aborts, and belongs to the store, so all tabs share it ([W3C IndexedDB](https://w3c.github.io/IndexedDB/)) **[sourced]**. `docs/offline.md:766` planned exactly this (`seq`, auto-increment); the store was built keyed by id instead (`local-db.ts:39-42`).
- Keep `meta` out of the queueing transaction.
- Put any heartbeat in a store of its own.

## 2. Prior art

The shape in question: a server log of changes with a cursor, a local copy, a queue of named changes that are safe to repeat and are shown on top of the copy, and several tabs.

### What each system teaches

| System                               | Several tabs                                                                                                                                                                                                                                                                                                                                                                   | The queue                                                                                                                                                                                                                                                                                | Undo of unsent                                              | Versions and layout changes                                                                                                                                | What goes wrong, by their own account                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Replicache**                       | Each tab is a client; tabs of the same build form a group sharing one stored copy. No owner; each tab pushes and pulls. "Changes sync across tabs in the same browser profile, even while offline" ([offline](https://doc.replicache.dev/concepts/offline)). An older release said the opposite, that tabs caught up only when back online (v12 docs, via search; not re-read) | Per client, numbered 1, 2, 3. The server keeps the last number done per client. A change is dropped from the queue only when a **pull** reports that number done, so its effects and its confirmation arrive together ([how it works](https://doc.replicache.dev/concepts/how-it-works)) | None built in                                               | A different schema version or set of change functions makes a different group; "for brief periods during schema migrations, two client groups can coexist" | A change that fails for good must still be counted as done or the client retries for ever; "temporary errors block synchronization" ([push](https://doc.replicache.dev/reference/server-push)). Now in maintenance mode; its authors moved to Zero ([replicache.dev](https://replicache.dev/), via search)                                                                                                                                                                                                                                                               |
| **Zero** (same authors, successor)   | Not documented. A hidden tab disconnects after a delay                                                                                                                                                                                                                                                                                                                         | "Zero does not support offline writes"; writes while disconnected are rejected ([offline](https://zero.rocicorp.dev/docs/offline))                                                                                                                                                       | n/a                                                         | n/a                                                                                                                                                        | This is the reversal: after Replicache, the authors judged offline writes "inherently difficult" and the cost "extremely high" for most apps, and suggested, for apps that need them, to "restrict offline writes to a single device"                                                                                                                                                                                                                                                                                                                                    |
| **Firestore web**                    | One primary tab by a lease row refreshed every 4 s, stale after 5 s; prefers a visible, connected tab. A marker in localStorage on unload lets the next tab take over at once ([source](https://github.com/firebase/firebase-js-sdk/blob/main/packages/firestore/src/local/indexeddb_persistence.ts))                                                                          | Shared in IndexedDB. Every tab adds its own; only the primary acknowledges and writes remote data                                                                                                                                                                                        | None                                                        | One layout version; listens for the database being deleted                                                                                                 | A long tail of IndexedDB trouble on Safari: a workaround that skips clean-up on Safari 14 to 16 for a WebKit bug (in the source); "database connection is closing" errors recurring for a whole session ([issue 1533](https://github.com/firebase/firebase-js-sdk/issues/1533)); a failed lease check cascading into a dead work queue ([issue 2555](https://github.com/firebase/firebase-js-sdk/issues/2555)); a fix as late as September 2026 to reconnect after `pagehide` on iOS ([release notes](https://firebase.google.com/support/release-notes/js), via search) |
| **Linear** (third-party write-up)    | Not covered                                                                                                                                                                                                                                                                                                                                                                    | Kept in IndexedDB, sent in batches. After the server answers, a change "will wait for the sync action with the matching `lastSyncId` to arrive" before it counts as done ([write-up](https://github.com/wzhudev/reverse-linear-sync-engine))                                             | Each change can produce its inverse, queued as a new change | A hash of the model layout decides whether the local database is rebuilt                                                                                   | Resending after a restart isn't always safe: "some transactions are not idempotent", giving errors such as deleting what no longer exists                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Fastmail**                         | A SharedWorker holds the copy and the one connection ([architecture](https://www.fastmail.com/blog/offline-architecture/))                                                                                                                                                                                                                                                     | A log of changed records plus a patch back to the server's state per record; repeated edits merge into one ([sync](https://www.fastmail.com/blog/offline-sync/))                                                                                                                         | Not covered                                                 | Not covered                                                                                                                                                | Tried a service worker first and gave it up as too short-lived; an iOS bug with requests not reaching the worker in the background                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **RxDB**                             | One tab replicates, chosen by election, which can pick two under load; or every tab, with `waitForLeadership: false` ([replication](https://rxdb.info/replication.html))                                                                                                                                                                                                       | Documents, not named changes; the push sends what the client assumed the server had                                                                                                                                                                                                      | None                                                        | Per-collection migrations                                                                                                                                  | Deletions must be kept as marked records, never removed, "so that the deletion state of a document exists" and can be passed on                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **TanStack DB offline transactions** | One leader tab by Web Lock holds the queue. "A follower uses the normal online mutation path without an outbox entry" ([guide](https://tanstack.com/db/latest/docs/guides/offline-transactions.md))                                                                                                                                                                            | In IndexedDB; a stable key with each attempt, which the server must honour                                                                                                                                                                                                               | Not covered                                                 | Not covered                                                                                                                                                | A follower tab has no offline queue at all; a tab that loses leadership mid-write rejects the write                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Electric**                         | n/a                                                                                                                                                                                                                                                                                                                                                                            | None of its own: "Electric does not do write-path sync" ([writes guide](https://electric.ax/docs/guides/writes)). Its recommended pattern keeps local changes apart and removes each when it "syncs back through" the read stream                                                        | n/a                                                         | n/a                                                                                                                                                        | A second reversal: the earlier Electric synced writes; the rebuilt one sends them through your own API                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **PowerSync**                        | A SharedWorker, off by default on Safari and phones                                                                                                                                                                                                                                                                                                                            | Upload queue in local SQLite                                                                                                                                                                                                                                                             | None                                                        | Its own                                                                                                                                                    | Tabs stuck on "Syncing…" until all were closed; the fix (November 2025) guarded tab registration with a lock ([issue 785](https://github.com/powersync-ja/powersync-js/issues/785), via search)                                                                                                                                                                                                                                                                                                                                                                          |

All quotations came through a fetch tool that summarises pages; check wording before repeating it. PouchDB, Dexie Cloud, LiveStore, PGlite and Workbox are left out: the earlier research covers the last three, I found nothing on how Dexie Cloud divides sync between tabs, and CouchDB's lesson (a feed of current states with a sequence number) is already in `docs/offline.md`.

### Which design Taxa most nearly matches

- **In data flow:** Linear's, as described: one ordered server log with a number, a copy in IndexedDB, a stored queue of changes sent in order, shown on top of the copy.
- **In how changes are expressed and shown:** Replicache's: named changes with arguments, run again on top of whatever the server last said.
- **In tabs, today:** nearest to Replicache (every tab syncs for itself, one stored copy), but with one shared queue where Replicache has one per tab.
- **In tabs, as the draft proposes:** Firestore's split of who writes what, with a different and more complicated way of choosing the primary.

### Where Taxa departs, and whether it should

| Departure                                                                                                 | Others                                                                                                                                                                                                                                  | Justified?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A change counts as confirmed when its HTTP answer arrives**, and the answer carries only the one record | Replicache, Linear and Electric's pattern all confirm through the read path, so a change's effects and its confirmation can't be seen apart                                                                                             | **No, not as it stands.** This one choice produces `Settling` (`web/store/settling.ts`, in one tab's memory), the gap other tabs see (draft lines 148-149), and the need for an outcomes store. `docs/offline.md:870` drew the answer as carrying "the record, sequence"; the sequence was never added (`packages/shared/src/api/ops.ts:38-45`). Cheapest repair: the answer carries every record the transaction changed. The server already has the list (`run.changed`, `apply-op.ts:195-203`, `270-272`), and the feed's readers can turn each into a record. They're saved with the answer in one transaction and `Settling` can go |
| **Change ids in a table**, not a counter per client                                                       | Replicache counts per client                                                                                                                                                                                                            | **Yes.** Agents and the CLI use the same mechanism through `Idempotency-Key`; a shared queue has no single client to count for. The cost is a table that grows, and needs a stated keeping rule                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **A refused change's id is forgotten**                                                                    | Replicache: a change that fails for good is still counted as done and can never apply later. Stripe: the first result for a key is kept and returned again, errors included ([Stripe](https://docs.stripe.com/api/idempotent_requests)) | **No.** Make a refusal final for its id: record it, and have "Try again" queue the same request under a new id. That answers the draft's open question about Discard without a separate list of discarded ids, and matches both. (Server faults and "unreachable" stay retryable under the same id, as now)                                                                                                                                                                                                                                                                                                                              |
| **One queue shared by all tabs**                                                                          | Replicache: one per tab, and extra machinery to send a closed tab's leftovers                                                                                                                                                           | **Yes.** It gets the same result with less. The price is that tabs see each other's unsent changes only when they re-read the queue, which the "look again" message fixes                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **The feed sends current records and "gone"**, not a history of changes                                   | CouchDB and Microsoft Graph do the same; RxDB insists deletions are kept as records                                                                                                                                                     | **Yes**, with one consequence to respect: since the device keeps no record of a removal, every write to the copy has to be conditional on where the copy is. That is the hole in 1.2                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Undo is the server's own**, by change id                                                                | Linear: an inverse made on the client                                                                                                                                                                                                   | **Yes**, argued in `docs/offline.md` section 8, and it is why undo already works across tabs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Draft: lock plus token plus heartbeat plus forced takeover**                                            | Firestore: lease only. PGlite, LiveStore: lock only, no takeover. Replicache, Zero: no owner                                                                                                                                            | **No.** It is a new combination nobody has run. If an owner is wanted, copy one whole                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

### Should Taxa adopt a library, or a library's model whole?

A library: no.

- **Replicache** fits best, and it is in maintenance mode with its authors now advising against offline writes. Adopting it would also replace `applyOp`'s id table with per-client counters and client groups on the server, and give up the server-side undo.
- **Zero, Electric, TanStack DB's offline package** each lack what Taxa already has: offline writes, a write path, and an offline queue in every tab, respectively.
- **PowerSync, LiveStore, PGlite** bring SQLite or Postgres in WebAssembly and a SharedWorker, which `docs/offline.md` ruled out for good reasons, and their multi-tab trouble is on exactly the browsers Taxa's phone use depends on.
- **RxDB and Firestore** sync documents, not named changes checked by server rules; and Firestore is a hosted database.

Three pieces of their models are worth taking whole:

1. From Replicache and Linear: a change's effects and its confirmation reach the device together.
2. From Replicache and Stripe: a refusal is final for its id.
3. From Firestore: whatever decides who may write is checked inside the write's own transaction. Taxa already does this with the position check; finish it (1.2) and don't add a second decider.

The reversals are the most useful evidence here. Two teams that built offline writes into a general engine took them back out (Zero, Electric). Neither says it can't be done. Both say the general case costs more than it returns. Taxa is the narrow case they point to as workable: one person, the server decides everything, changes are named and safe to repeat. That argues for keeping the client side small, not for adding to it.

## 3. Options

### A. No owner: every visible tab syncs for itself (the least that would be solid)

What changes from today:

1. Fix the late answer (1.2): every write to `records` is conditional on where the copy is.
2. A tab that is hidden finishes sending what is queued, then closes its live connection and stops reading the feed. On becoming visible it opens a new connection and catches up (this also repairs the iOS dead stream, 1.3).
3. A BroadcastChannel message after each queue or copy write, saying only "look again". A visible tab that hears it re-reads the queue (small) and reads the feed from its cursor. Nothing depends on the message arriving: becoming visible, coming online and the retry timer already do the same.
4. The server's answer carries every record the change touched; `Settling` is removed.
5. A refusal is final for its id.

- **Cost:** small. Items 1 to 3 are each a few dozen lines against existing structure. Item 4 touches the answer's shape on both sides. Item 5 is a server change plus "Try again".
- **What it leaves:** two windows in view at once each hold a connection and each read the feed; both may send the same change, as now. The server and the position check make that harmless, as they do today.
- **Matches:** Replicache (no owner, shared copy, tabs told to look again), with Zero's rule for hidden tabs. RxDB says of duplicate replication that it is tolerable because both tabs talk to the same server.
- **Risk:** relies on the position check being complete. That is one rule, already mostly tested, and checkable by the simulation without modelling any browser behaviour.

### B. A plus a lock used only to avoid duplicate work

As A, and a visible tab asks for a Web Lock before syncing. If it gets it, it syncs. If it hasn't got it after a few seconds, it syncs anyway. No forced takeover, no token, no heartbeat. The lock never decides whether a write is allowed; the database checks still do.

- **Cost:** A plus perhaps a hundred lines and a fake lock for tests.
- **Gain over A:** with two windows in view, usually one connection and one sender.
- **Risk:** low, because being wrong about the lock costs only duplicate requests. But it adds browser behaviour (lock grants across visibility changes) to what must be tested by hand, for a saving one person won't notice.

### C. The draft: an enforced owner

As drafted, with the problems in 1.4 repaired: one decider (either Firestore's lease row alone, or the lock alone with no forced takeover), heartbeat in its own store, `meta` out of the queueing transaction, and no layout rise for the cutover.

- **Cost:** the ten steps in the draft; new fakes for locks, channels and transaction scopes; a simulation that models freezing and takeover; hand testing on each browser. Weeks, and the part most likely to need a fourth review.
- **Gain over B:** a guarantee of one writer, which nothing currently needs.
- **When it would be right:** if Taxa grew many simultaneous users each with many tabs, or moved its copy to something that truly can't have two writers (SQLite on OPFS, as with Notion). Neither is planned.

A SharedWorker owner remains ruled out for the reasons in the earlier research (off or unreliable on phones; a second code path).

### Recommendation

**A.** For one main user, a handful of tabs and an installed iPhone app with one window:

- the phone gains nothing from any owner scheme, and gains directly from item 2;
- the desktop's realistic failure (many tabs, connection limit) is removed by hidden tabs letting go;
- every safety property rests on rules checked inside database transactions and on the server, which are testable without a browser;
- it is the design the authors of the nearest library ended up closest to.

Move to B only if two windows side by side turn out to cause something visible. Keep C on paper.

## 4. Missing angles

Only those that matter for this app.

### Rules that should be written down, and each given a test

Nobody has listed them. A proposed list:

1. A change shown as made is on disk in the queue, or was refused where the person could see.
2. A change leaves the queue in exactly one of these ways: its answer is saved with it; the server refused it (set aside, or dropped with a notice); it was taken back having never been marked; the person discarded it.
3. A change marked as perhaps sent is never deleted unsent.
4. The server applies a change id at most once, and an id it has refused never later succeeds (new, from section 2).
5. For every record, the saved copy holds the server's state as of some moment at or after the saved cursor's, and no record the feed has removed up to that cursor. Every write to the copy is conditional on the copy being where the writer last read it. (1.2 breaks this today.)
6. Changes to one record are sent in the order made; a change that relies on a record another change makes is sent after it.
7. A person's database only ever receives that person's records.
8. In any visible tab with a working connection, what is shown comes to equal the server's state plus this device's unsent changes, without a reload.

The draft's simulation checks (lines 241-243) cover parts of 2, 5 and 8.

### What the person sees

- **Two windows side by side, offline.** Today the second window doesn't show the first's change until it next pulls. With the "look again" message it does at once. Worth one browser test.
- **"Couldn't be sent" in another tab.** A change set aside in tab A appears in tab B's list only after B re-reads the queue. Same fix.
- **Sync stuck for days.** `docs/offline.md:1346-1347` plans a standing notice for changes unsent for three days. Not built. On a phone it is the only way the person learns anything is wrong.

### Seeing and recovering from trouble in the field

This is the largest gap, and it's independent of the tab question.

- The web app's log goes to the console only (`web/telemetry/`), which on the phone nobody can read. `docs/offline.md` section 15 plans an hourly report to the server (how far behind, queue depth and age, storage failures, copies started again). None of it is built (no `clientReported` or `changes/hello` anywhere in the code). **[traced]**
- Without it, every question in this review about iOS stays unanswerable after release: whether the stream dies, whether the copy is evicted, how often a tab finds itself behind (`sync.behind` is logged, to the console).
- Recovery by hand exists (Settings, Offline, "fetch it all again", `store-service.ts:303-307`). It doesn't help the queue. There should be a way to export what's unsent as text before any drastic step.

### Losing the device's storage

- An installed iPhone app is exempt from Safari's seven-day rule but not from eviction under storage pressure, and the queue goes with everything else (`docs/offline.md` section 9). The plan to notice this through the server (`docs/offline.md:1352-1365`) isn't built; today the app logs `local.cleared` to the console (`app-store.ts:46-52`).
- What `navigator.storage.persist()` answers in the installed app is unknown (`docs/offline.md` lists it under hand checks). One look on the phone settles it.

### What the server keeps

- State the keeping rule for change ids (1.3). If refusals become final, refused ids are kept under the same rule.
- When the change log is first pruned, the "cursor too old" path gets its first real use. It is built and tested (`docs/offline.md:665-670`). Not urgent.

### Account switching

- Bind the feed and snapshot to the expected person, as the draft says (cheap: a header, and a 401 on mismatch).
- Skip the sign-out "closing state". It guards against one person signing out in one tab while making a change in another within the same second or two. With hidden tabs not syncing, and a person having one pair of hands, it isn't worth a check in every queueing transaction.

### Testing

- **The fake database decides what the tests can show.** `MemoryReplicaStorage` implements each operation as one synchronous step, so it can't show anything about transaction scopes or waiting. For option A that's enough, because A depends only on each operation being atomic and conditional. For C it isn't.
- **Run the storage tests against a real IndexedDB once**, in a browser test with two pages, to confirm the real `idbStorage` does what the memory one does: in particular that a refused `save` really writes nothing, and that two pages' transactions don't interleave.
- **Each rule above gets a named test**, written first against today's code. Rule 5 fails today; the scratch script is the failing test.
- **A hand checklist for the phone** exists in `docs/offline.md` section 14 and has never been run. It should be run before more design, since its results could change the design.

### Scale

Not a concern. One caveat for C only: re-reading and re-parsing the whole copy in every tab on every change. For A and B tabs read the feed, not the whole copy.

### Docs that say what isn't so

`docs/offline.md` describes as designed, in the present tense, several things that aren't built: the leader and its messages (827-855), the `acks` store and auto-increment queue key (760-770), the blocked-upgrade message (1392-1393), the hourly report (section 15), reopening the stream on return (682-684). Its Decisions table lists "Sync leadership: one tab, by Web Locks, with a heartbeat and `steal`" as chosen. Whatever is decided now, that section should be rewritten to match, or the next reviewer starts from a design that doesn't exist.

## 5. What to do next

### Decisions only Matt can make

In order, with my recommended answer.

1. **Is an owner tab wanted?** Recommend no: option A. Everything below assumes it; if the answer is yes, take B before C.
2. **What should a hidden tab do?** Recommend: finish sending what's queued, then stop receiving until it is visible again. The alternative (stop sending at once, as the draft has it) risks a change made just before switching away sitting unsent.
3. **Should a refusal be final for its change id?** Recommend yes, with "Try again" sending the same request under a new id. This closes the Discard question.
4. **Should the server's answer carry every record the change touched?** Recommend yes, for every kind, generically. This removes `Settling` and closes the multi-record gap for all tabs.
5. **Is the phone-side report to the server worth building now?** Recommend yes, and before further sync changes: queue depth and age, how far behind, storage failures, how often a tab found itself behind, whether the copy was found missing.
6. **Is offline tag renaming wanted?** Recommend no.
7. **Is the sign-out "closing state" wanted?** Recommend no.
8. **When to raise the minimum build?** Recommend: once `8929168` is deployed and has been out a few days, raise `TAXA_MIN_CLIENT` past earlier builds, so no tab without the position check can write the copy.

### Things evidence can settle

In order; each is small.

1. **Turn the late-answer script into a failing test in `two-tabs.test.ts`, then fix it.** Decide between the two fixes in 1.2 by which reads more simply; the counter serves the "look again" message too.
2. **Look at the protocol column in the browser's network panel against the deployed server.** HTTP/1.1 means the six-connection limit is live and item 2 of option A is urgent; HTTP/2 means it's only tidy.
3. **On the iPhone, installed:** put the app in the background for ten minutes, change a task from another device, come back. Does the change appear without a reload? Then run the rest of the hand checklist in `docs/offline.md` section 14, including what `persist()` answers.
4. **One two-page browser test against real IndexedDB:** a refused `save` writes nothing; two pages' writes to the same stores don't interleave; a blocked upgrade is observable.
5. **Time a whole-copy write and read at real size on the phone** (the `sync.loaded` measure exists). Only matters if any design keeps a heartbeat or whole-copy re-reads.
6. **Count rows in `idempotency_keys` and `change_log` on the real server** and write the keeping rule beside the numbers.

Not needed under option A, so not listed: lock behaviour in an installed iPhone app, whether channel messages survive suspension, SharedWorker on Android, takeover timing.

### What "design finished" would look like

One document, replacing `docs/one-tab-sync.md` and the "Several tabs" part of `docs/offline.md`, that contains:

- the rules in section 4, each with the name of the test that checks it;
- one table of every database operation: stores, mode, what it expects to find, what it does when it doesn't;
- one table of what a tab does on each event: visible, hidden, online, a "look again" message, an answer, a refusal, a failed write;
- the server's contract for a change id, including refusals and how long ids are kept;
- what the person sees in each stuck state, and how each is reported to the server;
- the results of the iPhone checklist, with dates;
- a short list of what was decided against (owner tab, forced takeover, closing state) and what would reopen each.

When that document has no "not verified" entries that a design choice rests on, the design is finished. Under option A that is days of work, most of it the evidence items above.

## 6. What I couldn't verify

- **Any browser behaviour.** Nothing was run in a browser. The late-answer bug was run against `MemoryReplicaStorage`, whose `answered` has the same logic as the IndexedDB one (`web/test-support/memory-replica-storage.ts:110-116` against `replica-storage.ts:223-232`), not against IndexedDB itself.
- **Whether the deployed server is reached over HTTP/2.**
- **How browsers actually schedule overlapping IndexedDB transactions** beyond what the spec requires. The waits in 1.5 are the spec's minimum.
- **The iOS dead-stream report**, which I took from the sources `docs/offline.md` cites and did not re-read.
- **External quotations**: all came through a summarising fetch tool. The Replicache v12 statement about tabs offline, the Firestore release note, the PowerSync fix and Replicache's maintenance status came from search summaries, not the pages themselves.
- **Linear**: third-party account only; nothing on tabs.
- **Dexie Cloud, PouchDB**: nothing useful found on tabs; left out.
- **The earlier research files' browser claims** were not re-checked, since under option A no conclusion here rests on them. Under B or C they would need checking by experiment, as those files say themselves.
- **The interleavings in 1.4** (the heartbeat delayed by a snapshot; the lock and token disagreeing) are reasoned from the draft's text and the IndexedDB and Web Locks rules. There is no code to run them against.
