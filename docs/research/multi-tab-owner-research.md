# Several tabs: one tab owning sync and storage writes

Research for Taxa, 5 December 2026. Read-only: nothing in the repo was changed.

How to read the sources: numbers in square brackets refer to the list at the end. Most web pages were read through a fetch tool that summarises, by two research agents; quotations are as the tool gave them, so check the wording against the page before repeating it. Things that could not be verified are listed in section 9 and marked where they are used.

## Summary

- **Recommendation: shape (d), with one addition.** One tab, chosen by a Web Lock, does all sending, reads the feed, holds the live stream, and is the only tab that writes `records` and `meta` or changes or removes `outbox` rows. Other tabs read IndexedDB directly and keep their own in-memory copy. The addition: **every tab still adds its own new changes to `outbox` itself** (an insert keyed by the change's id), so a change is safe on the device without any other tab being alive. This is what Firestore does [F1], and it is close to what `docs/offline.md` ("Several tabs") already planned and never built.
- It is the only shape that works the same on every target browser with no second code path. On an iPhone installed app there is one window, so that window is always the owner and nothing is sent between tabs.
- A SharedWorker is not recommended as the owner: it only reached Chrome for Android in May 2026, with Chrome itself calling its lifetime there unpredictable [B7]; Samsung Internet lacks it [B8]; it would need a fallback, so two designs to test. The service worker cannot be the owner: Chrome stops it after 30 seconds idle [B10].
- Web Locks alone guarantee one holder, but **not** that the holder is running, and `steal` leaves the old holder's code running [B2]. So the design needs a number in IndexedDB that each new owner raises and every owner write checks in the same transaction. With that, a woken ex-owner cannot write.
- It removes most of the cross-tab machinery in `outbox.ts` and `replica-storage.ts`. It adds: electing, noticing an owner that has stopped, handing over, and followers that can be out of date.
- It fits the planned randomized simulation well, provided locks, the channel, timers, storage and the API are all passed in (most already are).

## 1. What exists now

From the code as of `93dedbe`:

- Each tab has a `StoreService` (`store/store-service.ts`) with its own in-memory copy, its own feed cursor (`#cursor`), and an `Outbox` (`store/outbox/outbox.ts`). Each tab opens its own `EventSource` (`api/use-live-changes.ts`) and pulls for itself.
- Tabs share one IndexedDB per person (`local/local-db.ts`: `drafts`, `records`, `meta`, `outbox`). They co-ordinate only through it:
  - `Outbox.load()` re-reads the outbox before each catch-up, taking in what other tabs queued and letting go what they sent or took back; `#adding` and `#gone` sets stop it mis-reading its own in-flight work.
  - `claim` marks a change as being sent, in a transaction; `release` unmarks it after a network failure; `takeBack` deletes one only if unclaimed and nothing later depends on it; `requeue` keeps a claim another tab made (`replica-storage.ts`).
  - `replaces()` stops a record from one tab overwriting a newer one kept by another.
  - Queue order across tabs comes from the clock in microseconds (`#nextSeq`).
  - Notes drafts carry the id of the page that wrote them, and only that page forgets them (`notes/notes-draft-service.ts`, `Drafts.forgetIf`).
- The server makes sending twice safe: `packages/server/src/kinds/op-idempotency.ts` claims the operation's id in the operation's own transaction, and a second request with the same id gets the first one's answer, waiting for it if it is still under way.
- The page closes its database on `pagehide` and `freeze` (`main.tsx`), and every storage call is retried once on a lost connection (`local/reopened.ts`).
- The service worker (`update/service-worker.ts`, `vite-plugin-pwa`) only keeps the app's files. It holds no data and does no sync.
- No `BroadcastChannel`, `navigator.locks` or `SharedWorker` is used anywhere in `packages/web/src`.
- The last six commits (`030e5d8` to `93dedbe`) are fixes from three reviews. By my count from their messages, about half the items are about tabs or about who may write what: claiming and taking back, parked changes heard in another tab, late records from another tab, drafts forgotten by the wrong page, counting other tabs' unsent changes.

Two more problems of the same sort that I believe are still there, **from reading the code, not from a test**:

1. _The kept cursor can say more is kept than is._ Each tab writes pages at its own cursor. `save` checks versions on puts but not on deletes. Tab B, behind, reads an old page that drops a record and deletes it from the device; tab A, ahead, had kept that record after a later rejoin. B's write also moves the kept cursor back, which would heal it on the next start, but A's next `save` moves it forward again. The device now lacks the record at a cursor past where it was dropped and re-added.
2. _A whole new copy from one tab under another tab's pages._ `replace` clears `records` and writes a snapshot at cursor X. If another tab has meanwhile read the feed to Y0 > X and then keeps a page at cursor Y, the device has cursor Y but is missing changes between X and Y0 for records the snapshot read before they changed.

Both go away when one tab is the only writer of `records` and `meta`. They are the kind of bug a fourth review would find.

## 2. The shapes

"Owner" below means the tab or worker that holds the job.

|                               | (a) Elected tab owns all; others send it changes and get state by BroadcastChannel | (b) SharedWorker owns IndexedDB and sync  | (c) Service worker owns     | (d) Elected tab writes and syncs; others read IndexedDB           |
| ----------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------- | --------------------------- | ----------------------------------------------------------------- |
| The copy (`records`, `meta`)  | Owner reads and writes; followers hold what they are sent                          | Worker                                    | Worker                      | Owner writes; every tab reads                                     |
| Outbox                        | Owner only; a follower's change is safe only once the owner says so                | Worker                                    | Worker                      | Every tab inserts its own; only the owner changes or removes rows |
| Sending                       | Owner                                                                              | Worker                                    | Worker, only while awake    | Owner                                                             |
| Reading the feed              | Owner                                                                              | Worker                                    | Worker, only while awake    | Owner                                                             |
| Live stream                   | Owner                                                                              | Worker                                    | Cannot hold one (see below) | Owner                                                             |
| Drafts                        | Could stay per tab                                                                 | Could stay per tab, or the worker         | Per tab                     | Per tab, as now                                                   |
| Undo history                  | Per tab; taking back asks the owner                                                | Per tab; asks the worker                  | Per tab; asks the worker    | Per tab; taking back asks the owner                               |
| Works with no other tab alive | Only if this tab can become owner                                                  | Yes                                       | No                          | Yes: reads and queues at once                                     |
| Second code path needed       | No                                                                                 | Yes, where SharedWorker is missing or off | Yes                         | No                                                                |

Notes on each:

- **(a)** makes a follower's write depend on a message round trip. If the owner is frozen, the follower's change is in memory only until a new owner is found. PGlite works this way and fails in-flight calls at handover with "Leader changed, pending operation in indeterminate state" [P4]. That is the wrong default for "captured offline is never lost".
- **(b)** is the cleanest on paper: one place, no election. RxDB sells it for that reason: "the storage itself does not have to handle multiple opened database connections" [P1]. Against it:
  - Chrome for Android only got SharedWorker in Chrome 148 (stable 5 May 2026), with the note that it was long disabled "due to concerns about its unpredictable process lifecycle. SharedWorker instances might terminate unexpectedly", and is "being re-enabled on Android while this behavior is investigated" [B7]. Samsung Internet does not have it [B8].
  - PowerSync turns its shared worker off by default "on Android, iOS, and Safari", and says the fallback over broadcast channels "is less reliable" [P3]. LiveStore falls back to single-tab mode on Android [P6].
  - No source was found for what happens to a SharedWorker on iOS when all its pages are suspended (section 9).
  - It is a second program: its own build entry, its own debugging, and it outlives the pages that started it for as long as any tab is open [B9], so an old worker can serve tabs running a newer build until every tab has closed. (The last point is my reasoning from the lifetime rule, not a cited failure.)
  - A fallback is needed anyway, so the randomized test would have to cover two designs.
- **(c)** cannot work. Chrome ends a service worker idle for 30 seconds, and one whose event takes over 5 minutes [B10]; "the service worker's global scope is reset. So be careful not to use any global state in your service worker" [B11]. No source says an open stream keeps a web page's service worker alive (section 9). Background Sync, which would let it send later, is not in any Safari or Firefox [B12]. `docs/offline.md` already ruled it out for these reasons.
- **(d)** keeps reading cheap and local, and limits what crosses between tabs to small notices. Its cost is that followers can be shown something older than the device has until they hear of a change (section 5).

## 3. Choosing the owner

### Web Locks

- A tab calls `navigator.locks.request("taxa-sync-<person>", callback)`. The callback runs when the lock is granted and the lock is held until the promise it returns settles. A promise that never settles holds it for the tab's life.
- **Support:** Chrome 69, Chrome for Android 69, Firefox 96, Safari and iOS Safari 15.4 [B1]. Available in windows and all kinds of worker, secure contexts only [B2].
- **Guarantee:** an exclusive lock has one holder among everything sharing the origin's storage. When the holder goes, the lock is released: "When an agent terminates, terminate remaining locks and requests with the agent", and the same when a document is unloaded [B2]. So a closed or crashed tab gives up the job with no timer.
- **What it does not guarantee:** that the holder is running. A frozen or suspended page keeps its lock.
- **`steal: true`** takes the lock at once. The old holder's promise from `request()` rejects with `AbortError`, but "Code that was previously running inside the lock continues to run, and may clash with the code that now holds the lock" [B3]. So **two tabs can both believe they own the job after a steal**, until the old one notices the rejection. Without `steal`, two holders cannot happen, short of a browser bug.
- **Browser bugs:** WebKit bug 283528, "Web locks is not released after page navigated / refreshed", was fixed in WebKit's trunk on 11 July 2025; which Safari carries the fix was not verified [B4]. An older one for locks held in workers is fixed [B5]. A lock left held by a page that has gone looks the same to other tabs as a frozen owner, and the same remedy (below) covers it.
- Web Locks are off in Safari's Lockdown Mode [B6].

### Election by BroadcastChannel messages

- Tabs announce themselves and wait a set time for an objection; the survivor announces it is the owner and repeats that on a timer.
- The `broadcast-channel` package, which RxDB uses, did this and now prefers Web Locks: "it will use the Web Locks API if possible and fall back to a message-based election" [P2]. On the message path it says plainly: "Duplicate leadership can happen on rare occurences like when the CPU is on 100% for longer time, or the browser has throttled the javascript timers" [P2]. RxDB's advice for a duplicate is to reload the page [P1].
- BroadcastChannel has the same support as Web Locks in Safari (15.4) [B1], so on current browsers there is no case where the channel exists and locks do not, other than Lockdown Mode.
- Verdict: strictly worse here. It can produce two owners in normal running; Web Locks can only after a deliberate steal.

### A timed lease in IndexedDB (Firestore)

- The owner writes its id to a row every 4 seconds; if the row is older than 5 seconds another tab may take over [F2]. It prefers "a visible, network-connected and active client" [F2].
- It recovers from a frozen owner without `steal`. But it depends on timers, which is what produces duplicates in the message election, and a slow tab can lose the lease while it is mid-write. Firestore guards its writes by checking the lease inside the transaction.
- Worth borrowing: the check inside each write transaction, and the preference for a visible tab.

### SharedWorker

- No election: there is one worker per origin and name. The cost is everything in section 2 (b).
- Several projects use a small SharedWorker only to pass messages, and still pick the working tab with a Web Lock (Notion, wa-sqlite, LiveStore) [P5][P7][P6]. That is forced on them by OPFS file handles, which are exclusive and not available in a SharedWorker [B13][P7]. Taxa uses IndexedDB, which any tab can read, so it has no such need.

**Choice: a Web Lock, requested without `steal` in the normal case.**

## 4. When the owner goes

### Closing or crashing

The lock is released by the browser [B2] and the next waiting tab's callback runs. Every follower keeps a request for the lock pending for as long as it lives, so there is always a successor. No timer is involved.

### Frozen or discarded in the background (Chrome)

- Since Chrome 133, with Energy Saver on, background tabs hidden and silent for five minutes and using a lot of CPU are frozen: "JavaScript timers and fetch callbacks don't run" [B14][B15].
- A tab is exempt if it would "Hold a Web Lock or an IndexedDB connection that blocks operations outside the group" [B14]. In this design followers always have a pending request for the lock, so an owner with any follower is blocking something and should be exempt. An owner with no followers can be frozen, and that harms no one: there is nobody to serve, and when a second tab opens its lock request makes the owner exempt from then on. Whether an already frozen tab is woken when a request starts to wait was not verified (section 9), so the design does not rely on it.
- Chrome's own advice is the opposite approach: on `freeze`, "Release any held Web Locks", close IndexedDB connections and BroadcastChannels [B15]. The `freeze` and `resume` events exist only in Chrome [B16].
- A discarded tab is unloaded, so by the spec's unload rule its lock goes. No Chrome statement says so directly (section 9).

What to do:

1. The owner gives up the lock on `freeze` and on `pagehide`, and asks for it again on `resume`, `pageshow` and on becoming visible. The page already closes its database on those two events.
2. A visible follower that asks the owner something and hears nothing for a few seconds asks it once to hand over; still nothing, it takes the lock with `steal`. The owner answers from its message handler, not from a timer, so throttled timers in a hidden owner do not cause false alarms; only the visible follower's timer matters.
3. A hidden owner asked to hand over by a visible follower does so. The job then tends to sit with the tab in use, which is the tab least likely to be frozen. Firestore prefers a foreground tab for the same reason [F2].

### iOS Safari and the installed app

- When the app is backgrounded its processes are suspended shortly after; `visibilitychange` may only fire on return [B17]. A live stream can come back dead with no `error` [B18]. IndexedDB connections can be lost, most likely because "the process gets killed in the background due to memory pressure" [B19]; `reopenedOnce` already handles this.
- The installed app has storage separate from Safari [B20], so a Safari tab and the installed app never share an owner, a database or a channel. (Not tested directly for locks and channels; it follows from separate storage.)
- With one window, that window always holds the lock. Suspended, it still holds it, and nobody else wants it. On return it should not trust what it had: reopen the stream, reopen the database on first use, pull. That is what `tryAgain` in `store/app-store.ts` does now.
- On iPad, or in Safari with several tabs, a suspended owner and a visible follower can exist. Step 2 above covers it.
- What a Web Lock held by a suspended iOS app does was not found documented anywhere; `docs/offline.md` lists the same gap.

### The back/forward cache

- A page in the cache is not running and receives no messages; nothing is queued for it [B21].
- Leaving a page unloads it as far as locks go: the standard reason `lock` reads "held locks and lock requests were terminated, so the page was not in a stable state that could be stored" [B22], so a page holding the lock was not cached. Chrome is changing this so that a cached page keeps its lock until another page asks for it, and is then evicted; whether that has shipped was not verified [B23].
- A cached page with an open BroadcastChannel is evicted if a message arrives for it [B22]. A page with an open IndexedDB connection may be refused or later evicted, depending on the browser [B24][B25].
- web.dev's advice: close connections on `pagehide`, reopen on `pageshow` [B24].
- For Taxa: on `pagehide`, give up the lock, close the channel and the database (the last is done already). On `pageshow` with `persisted` true, start as a new tab would: read the device's copy and outbox again and ask for the lock. Taxa is a single-page app, so this only happens when someone leaves the app's origin and comes back.

### Handover in the middle of a send

The case: the owner sent a change, the server may have applied it, and the owner went before the answer.

- The new owner reads the outbox and sends what is there, in order. The change is still there, since a row is only removed in the transaction that keeps its answer.
- The server gives the same answer to the same id, and makes a second request wait for a first still running (`op-idempotency.ts`). So sending again is always right, and no "indeterminate" state reaches the page. This is the property wa-sqlite and PGlite lack and warn about [P7][P4]; Replicache gets it from per-client mutation ids [P8].
- Taking back is the one thing that needs care. A change whose sending had begun must not be taken back by the new owner, since the server may have it. So the mark written before sending (`claimed`) stays, written only by the owner, and survives the handover. A marked change is undone by queueing an undo, as now. The mark is never cleared on handover: the new owner cannot know.

### Followers waiting on an answer

- `store.answer(id)` in a follower settles when the owner announces the answer.
- If the owner goes, nothing is lost: the new owner sends the change again and announces the same answer. If the follower itself becomes the owner, it sends it.
- A follower that missed the announcement (it was frozen) finds, on waking, that the change has left the outbox. The answer is not kept on the device today. Two choices: keep answers for a day in a small store, as `docs/offline.md` planned (`acks`), or reject the wait as now ("sent or taken back in another tab"), which only costs the undo step its corrected label. The first is better for undo across tabs; the second is enough to start.

### An ex-owner that wakes up

This is the case `steal` creates. The woken tab may be halfway through a loop that sends and writes.

- **Storage.** Keep a number in `meta`, the owner's turn. A tab that gets the lock raises it by one in a transaction and remembers the value. Every owner write (a feed page, a whole new copy, marking a change as being sent, keeping an answer, parking, taking back) includes `meta` in its transaction, reads the number, and aborts if it is not its own. IndexedDB runs read-write transactions with overlapping stores one after another, across all pages and workers [B26], so the check and the write cannot be split by another tab. An ex-owner's writes all fail from the moment the new owner has raised the number.
- **Sending.** The owner marks a change as being sent, with that check, before each request. An ex-owner fails the check on its next change and stops. The one request it may already have in the air is for a change already marked, which the new owner will not take back and may send too; the server answers both the same.
- **Noticing.** The rejected `request()` promise (`AbortError`) tells the ex-owner directly [B3]; the failed check tells it even if it has not got to that yet. Either way it drops its in-memory copy and queue, reads them again from the device, and becomes a follower.
- **The feed cursor.** An ex-owner's page write fails the same check, so the kept cursor only ever moves under one owner at a time.

With this, two tabs believing they are the owner at once is harmless: only one can write, and sending twice is safe.

## 5. Followers

- **Showing their own changes at once.** As now: the tab works out the change with the kind's own rules (`newOp`), adds it to its in-memory queue, shows it, and inserts the row into `outbox` itself with strict durability. Then it tells the owner there is something to send. Nothing waits on the owner. The insert is the only write a follower makes to synced stores; it is keyed by the change's id and never touches another row, so two tabs cannot clash.
- **Order across tabs.** The owner sends by `seq`. A follower's change may get a `seq` lower than one the owner is already sending, which is harmless across different records. For the same record changed in two tabs within the same moment, the clock order used now stays.
- **Undo of an unsent change.** The tab asks the owner to take it back. The owner checks, in one transaction with its turn number, that the change is unmarked and nothing later depends on it, deletes it, and answers yes or no. On no, the tab queues an undo, which is today's fallback in `UndoService.#undoOf`. The tab must not give up on a timer and queue an undo anyway: the owner might then take the change back after all, leaving an undo of something the server never saw. So it waits for a definite answer, asking again whenever the owner changes; a silent owner is replaced as in section 4. If the tab becomes the owner while waiting, it decides for itself.
- **Seeing updates.** The owner announces on a BroadcastChannel, after each write commits: which records changed or went, that the outbox changed, each answer, each parked change, why sending stopped, the passing notices. Each message carries the owner's turn number and a count. Messages can be missed: nothing is delivered to a page that is not active [B21]. So a follower that sees a gap in the count, a new turn number, or becomes visible again reads the copy and the outbox from the device. The device is the truth; messages only say when to look. To begin with, a follower can simply re-read the changed records by key on every message; sending the values in the message is a later saving.
- **Things still asked of the server** (timelines, tags, domains, through TanStack Query) are refetched by each tab when it hears that something changed, as the live stream triggers now.
- **If no owner can be found.** This cannot last: the follower itself is in line for the lock, and takes it by `steal` if the holder is silent. Until then its changes are on the device in `outbox` and shown from its own queue. A tab that never gets to be owner and is closed loses nothing; the next tab to open sends them.
- **Where Web Locks are missing** (Lockdown Mode [B6], very old browsers): behave as where the database will not open today (`NO_STORAGE`): changes are sent at once or refused, nothing is queued. One existing path, not a new one.
- **Tabs on different builds.** A message's shape can change between builds. Messages should carry the build; a tab hearing a newer build's messages reloads, as it already does when a newer build upgrades the database or takes over the service worker. Replicache versions its channels for the same reason [P8].

## 6. Browser support

|                                  | Chrome | Chrome for Android | Firefox         | Safari              | iOS Safari |
| -------------------------------- | ------ | ------------------ | --------------- | ------------------- | ---------- |
| Web Locks [B1]                   | 69     | 69                 | 96              | 15.4                | 15.4       |
| BroadcastChannel [B1]            | 54     | 54                 | 38              | 15.4                | 15.4       |
| SharedWorker [B1][B7]            | 5      | 148 (May 2026)     | 29 (Android 33) | 5 to 6.1, then 16.0 | 16.0       |
| `freeze` / `resume` events [B16] | 68     | 68                 | no              | no                  | no         |
| Background Sync [B12]            | yes    | yes                | no              | no                  | no         |

- **Is a SharedWorker usable on iOS?** In Safari, from 16.0 [B1][B9]. In an installed app, a third-party tracker lists it as supported from 16.0 [B20]; no Apple statement was found. It fails in other apps' embedded browsers without a special entitlement (WebKit bug 247087) [B27]. Nothing was found on what happens to it when the app is suspended.
- **The installed iPhone app** needs iOS 15.4 for Web Locks and BroadcastChannel. With one window, neither is exercised beyond taking a lock nobody contests.
- Other browsers on Android: Samsung Internet has no SharedWorker [B8].

## 7. Prior art

| Who                       | What they do                                                                                                                                                                                                                                                       | Lesson for Taxa                                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Firestore (web SDK)       | One "primary" tab, by a timed lease in IndexedDB. Only it talks to the server and writes remote data; other tabs write their own changes to IndexedDB and the primary picks them up. Prefers a visible tab [F1][F2]                                                | The closest match to the recommendation. Followers writing their own changes is a proven split                                                                                                             |
| RxDB                      | One tab does replication, chosen by `broadcast-channel` (Web Locks, else messages). Accepts duplicates: "both browser tabs replicate with the same backend anyways" [P1][P2]                                                                                       | Elections by message make duplicates; safety has to come from the server and from write checks, not from the election                                                                                      |
| Replicache                | Every tab is a full client with its own mutation ids; the server keeps the last id per client. v8 had one client and storage shared by all tabs; v9 moved to a client per tab, at the cost that "changes in one tab do not show up immediately in other tabs" [P8] | The other workable design: no owner at all, each tab sends its own. It needs per-tab queues and server bookkeeping per client. Taxa's shared outbox is between the two, which is where the races come from |
| PowerSync                 | SharedWorker holds the sync connection; off by default on Android, iOS and Safari; fallback is one tab syncing and broadcast channels, "less reliable". An open issue describes tabs stuck on "Syncing..." after the syncing role moved [P3]                       | SharedWorker means a second path on phones; handover is where it sticks                                                                                                                                    |
| PGlite                    | Each tab starts a worker; a Web Lock held for life picks the one that runs Postgres; others call it over BroadcastChannel. In-flight calls at handover fail as indeterminate. The owner watches each follower with a per-tab lock [P4]                             | Lock held for life works as election. Calls through the owner need to be safe to repeat, which Taxa's are                                                                                                  |
| Notion                    | SQLite on OPFS was corrupted by tabs writing at once. Letting only the focused tab write "lowered the rate of corruption, but not enough". Final: a SharedWorker decides the one active tab; a Web Lock per tab shows when a tab has gone [P5]                     | A half measure did not work; one writer, enforced, did                                                                                                                                                     |
| wa-sqlite (discussion 81) | A leader tab's worker holds the database; "Web Locks turn out to be a great way to watch the lifetime of a tab". At handover "you won't actually know if the transaction reached the database or not" [P7]                                                         | Same as PGlite                                                                                                                                                                                             |
| LiveStore                 | Web Locks pick a leader worker that is "single writer for the storage" and holds the sync connection; a SharedWorker links tabs; single-tab mode on Android [P6]                                                                                                   | Same pattern again                                                                                                                                                                                         |
| Evolu                     | BroadcastChannel for messages and Web Locks "to ensure only one tab owns and runs the actual Worker instance", in place of a SharedWorker [P9]                                                                                                                     | The recommendation's two primitives, used by others for the same job                                                                                                                                       |
| Automerge-repo            | Several tabs may share the IndexedDB adapter safely, but "they will not live update"; BroadcastChannel sync is "good in a pinch" [P10]                                                                                                                             | Safe sharing without notices leaves tabs stale; notices are needed                                                                                                                                         |
| Dexie                     | Changed key ranges are broadcast to other tabs to wake their live queries [P11]                                                                                                                                                                                    | Messages say where to look; data is read from IndexedDB                                                                                                                                                    |
| Linear                    | Third-party write-up only: a database per workspace, pending changes kept in it. Nothing on tabs [P12]                                                                                                                                                             | Not verified                                                                                                                                                                                               |
| Figma                     | Offline edits are reapplied on a fresh copy on return. Nothing on tabs [P13]                                                                                                                                                                                       | Not verified                                                                                                                                                                                               |
| Workbox Background Sync   | Queue in IndexedDB replayed by the service worker; without the API, only when the worker next starts [P14]                                                                                                                                                         | Not a fit for iOS                                                                                                                                                                                          |

Patterns that recur:

1. Web Locks are the usual way to pick one tab, and a lock held for life doubles as notice that a tab has gone (PGlite, Notion, wa-sqlite, LiveStore, Evolu).
2. Holding a lock says nothing about running. Only Firestore's timed lease, among those read, deals with a stalled owner.
3. Handover leaves work in the air. Projects whose requests are not safe to repeat surface an error to the caller; those with ids the server recognises (Replicache, Taxa) just send again.
4. Never sync from two places (RxDB: "you should never run replication on both the main thread **and** the worker" [P1]; Notion's corruption).

No write-up was found of followers stuck behind an owner frozen by Chrome; that risk is inferred from Chrome's documentation.

## 8. What it removes, and what it brings

### No longer needed

| Now                                                                                     | Why it goes                                                                                                                                       |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claim` succeeding for two tabs at once, and `release` after a network failure          | One sender. The mark before sending stays, but one tab writes it, and it need not be cleared                                                      |
| `takeBack` and `requeue` guarding against another tab's sends                           | Only the owner changes or removes rows                                                                                                            |
| `Outbox.load()` merging another tab's queue into a live one, with `#adding` and `#gone` | The owner reads the outbox when it takes over and is told of new rows. A follower's queue is what the device has plus its own inserts in progress |
| "sent or taken back in another tab" rejections of waiting promises                      | Answers are announced to all tabs                                                                                                                 |
| `replaces()` version checks on device writes                                            | One writer of `records`. Worth keeping as an assertion that should never fire                                                                     |
| A cursor per tab, and the two problems in section 1                                     | One reader of the feed, one writer of the cursor                                                                                                  |
| An `EventSource`, a pull loop and retry timers per tab                                  | The owner's only. Fewer requests                                                                                                                  |
| `unsent()` reading the device to count other tabs' changes                              | Every tab's queue is the device's                                                                                                                 |
| Queue places from the clock to interleave tabs                                          | Could become a counter the owner assigns; not required                                                                                            |

Bug classes that go: two tabs sending the same change; a take-back racing a send from another tab; a late write from one tab over newer data from another; cursors disagreeing with records; a tab acting on a queue it read before another tab changed it.

Drafts are not helped. They are the tab's own, and should stay written by the tab that typed them. `Drafts.forgetIf` reads then deletes in two steps, not one transaction, which is a small race of its own between two tabs on the same notes; putting both in one transaction fixes it and is separate from this design.

### New ways to fail

| Failure                                                                                            | What limits it                                                                                                                                                |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The owner holds the lock but has stopped; every tab stops sending and receiving                    | A visible follower asks, then takes over (section 4). The device still takes new changes meanwhile                                                            |
| A bug that hangs the owner's loop hangs sync for every tab, where today another tab might carry on | The same takeover, if the owner also stops answering; otherwise a reload. Worth a line in Settings → Offline saying which tab is syncing and when it last did |
| Two tabs believe they own the job after a steal                                                    | The turn number checked in every write; sends are safe to repeat                                                                                              |
| A follower misses messages and shows something old                                                 | Count and turn number in each message; re-read on a gap and on becoming visible                                                                               |
| A follower asks the owner something as the owner changes                                           | Requests carry an id and are asked again of the new owner; taking back is decided once, under the turn number                                                 |
| Tabs on different builds exchange messages                                                         | Build in each message; the older tab reloads                                                                                                                  |
| A lock left held by a page that has gone (the WebKit bug [B4])                                     | Looks like a stopped owner; same remedy                                                                                                                       |
| The lock, the channel and the database closed on `pagehide` and not all reopened on return         | One function for "start as a new tab would", used at start, on `pageshow` and on `resume`                                                                     |
| More code runs in the one-tab case                                                                 | It must cost nothing there: the owner's announcements go nowhere, and the tab's own requests are plain calls                                                  |

The trade is real: several mechanisms that were each small and each wrong at some point are swapped for one mechanism that is harder to get right once. The simulation is what makes that a good trade.

## 9. Recommendation, migration, testing

### The design

1. One lock per person, `taxa-sync-<person>`, requested by every tab at start and held for life by whoever gets it. One BroadcastChannel per person.
2. The owner: the outbox loop (`Outbox.send`), the feed (`#readFeed`, `#copyEverything`, `#copyDomain`), the `EventSource`, retry timers, every write to `records` and `meta`, every change or removal in `outbox`.
3. Every tab: its in-memory copy read from the device; its in-memory queue; what is shown (`shownWith`); inserting its own changes into `outbox`; its drafts; its undo history.
4. A turn number in `meta`, raised on taking over and checked inside every owner write.
5. Followers ask the owner to take back, retry or discard. The owner announces what it wrote.
6. A visible follower replaces a silent owner; the owner gives up the lock on `freeze` and `pagehide`.
7. No Web Locks, or no database: today's send-at-once path.

This is `docs/offline.md`'s "Several tabs" section with three changes: followers do not pull or write the copy at all (the doc's "two leaders at once waste requests and corrupt nothing" leaned on the version rule, which section 1 shows is not enough); the turn number; and no heartbeat timer in the owner, since a follower asking is enough and does not depend on a hidden tab's timers.

### Order of work

1. **The simulation first, against today's code.** It gives a baseline, will likely show the two problems in section 1, and proves the harness before the design changes under it.
2. **Split `StoreService` in two inside one tab:** the part that syncs and writes, and the part that holds what is shown. Join them by the same small set of messages that will later cross tabs, called directly. No behaviour changes; all existing tests still pass.
3. **Add the lock and the turn number.** Tabs without the lock stop pulling, sending and opening the stream; on any announcement they re-read the copy and outbox from the device. This is the step that removes the races, and it can ship alone.
4. **Move taking back, retry and discard to requests to the owner.** Then delete `release`, the cross-tab parts of `claim`, `takeBack` and `requeue`, `#adding`, `#gone`, and `Outbox.load`'s merging.
5. **Replacing a stopped owner:** ask, hand over, steal; `freeze`, `resume`, `pagehide`, `pageshow`.
6. **Savings, only if measured to matter:** read changed keys instead of the whole copy; values in messages; kept answers for undo labels in other tabs.
7. **By hand:** two desktop tabs with one in the background for an hour with Energy Saver on; Safari on a Mac with two tabs; the installed iPhone app through flight mode and a long sleep. The iPhone case should behave exactly as today.

### Testing

The planned randomized simulation fits, and this design is easier to simulate than a SharedWorker or service worker would be, because every part is ordinary code in a tab:

- Several stores in one process, each given: one shared `fake-indexeddb` factory, a fake lock manager, a fake channel, fake timers and clock (already parameters), and the in-process server as its API.
- `fake-indexeddb` describes itself as working "exactly like IndexedDB except data is not persisted to disk" and passes 81.3% of the web platform tests for IndexedDB, against Chrome's 99.6% [T1]. Its README does not say how transactions from several connections are ordered, and the turn-number check depends on that, so the first test to write is that two connections' read-write transactions on the same store do not interleave. It also cannot show strict durability or WebKit's lost connections; those stay with the existing unit tests and the hand checks.
- The fake lock manager and channel should be written by hand, about a page each, so the test can choose the order of grants and deliveries from its seed. Node has an experimental Web Locks implementation in its source [T2]; which release carries it was not verified, and a real one would take the ordering out of the test's hands anyway.
- Events to draw at random, per tab: make a change; undo; redo; open a tab; close a tab (lock released, requests in the air still reach the server); freeze a tab (its storage calls, API answers, timers and messages are held; messages to it are dropped; it keeps the lock); thaw it; steal; server unreachable and back; a change made by someone else on the server; the database connection lost once.
- Checks once everything is thawed, reachable and quiet:
  - every change made and not taken back is on the server exactly once (one change-log row per operation id), and none that was taken back is;
  - the outbox is empty but for parked changes;
  - the device's records equal the server's snapshot for that person, at the kept cursor;
  - every tab shows the same thing;
  - no promise from `answer` or a take-back is still pending;
  - at no point did a write commit from a tab whose turn number was not the latest.
- Step 1 of the migration runs this against the present code, where "freeze" and "steal" have no meaning but the rest does.

The one thing the simulation cannot tell you is whether browsers behave as documented. That is the hand testing in step 7.

## Could not verify

- **iOS:** what a Web Lock held by a suspended installed app does; whether BroadcastChannel and Web Locks are separate between the installed app and Safari (inferred from separate storage [B20]); SharedWorker in an installed app beyond a third-party listing; SharedWorker when all its pages are suspended; any Apple documentation of timers and connections after suspension (only bug reports and one engineer's comment, itself read through a search summary [B17]).
- **Safari:** which release carries the fix for locks not released on navigation [B4]; which carries the IndexedDB connection fix [B19]; bfcache behaviour with locks and channels; any service worker idle limit.
- **Chrome:** whether the change letting a cached page keep its lock has shipped [B23]; whether a discarded tab's lock is released (inferred from the spec); whether a tab already frozen is woken when another tab starts waiting for its lock; whether sockets of a frozen tab are closed; current Memory Saver rules; `document.wasDiscarded` on Android (MDN's data and Chrome's doc disagree [B16]).
- **Firefox:** bfcache with a held lock.
- **Service workers:** no source either way on whether an open stream keeps one alive.
- **Products:** how Linear and Figma handle several tabs; Zero's multi-tab workings; whether PowerSync uses Web Locks; Apollo, TinyBase, Jazz, Dexie Cloud; a SharedWorker set-up recommended by Automerge. Replicache's BroadcastChannel use is from its source and a third party, not its docs.
- **Tools:** how `fake-indexeddb` orders transactions across connections; which Node release has `navigator.locks`.
- **Taxa itself:** the two problems in section 1 are from reading the code and were not reproduced.
- The reports from the research agents were not re-checked page by page.

## Sources

Browsers:

- [B1] MDN browser-compat-data: https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/LockManager.json , https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/BroadcastChannel.json , https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/SharedWorker.json
- [B2] W3C, Web Locks API: https://w3c.github.io/web-locks/
- [B3] MDN, `LockManager.request()`: https://developer.mozilla.org/en-US/docs/Web/API/LockManager/request
- [B4] WebKit bug 283528: https://bugs.webkit.org/show_bug.cgi?id=283528
- [B5] WebKit bug 239614: https://bugs.webkit.org/show_bug.cgi?id=239614
- [B6] WebKit, Features in Safari 16.4: https://webkit.org/blog/13966/webkit-features-in-safari-16-4/
- [B7] Chrome 148 release notes: https://developer.chrome.com/release-notes/148
- [B8] caniuse, Shared Web Workers: https://caniuse.com/sharedworkers
- [B9] WebKit, Features in Safari 16.0: https://webkit.org/blog/13152/webkit-features-in-safari-16-0/ ; HTML standard, workers: https://html.spec.whatwg.org/multipage/workers.html
- [B10] Chromium, Service worker security FAQ: https://chromium.googlesource.com/chromium/src/+/main/docs/security/service-worker-security-faq.md ; W3C, Service Workers: https://w3c.github.io/ServiceWorker/
- [B11] web.dev, Service worker mindset: https://web.dev/articles/service-worker-mindset
- [B12] caniuse, Background Sync: https://caniuse.com/background-sync
- [B13] MDN, `createSyncAccessHandle()`: https://developer.mozilla.org/en-US/docs/Web/API/FileSystemFileHandle/createSyncAccessHandle
- [B14] Chrome, Freezing on Energy Saver: https://developer.chrome.com/blog/freezing-on-energy-saver
- [B15] Chrome, Page Lifecycle API: https://developer.chrome.com/docs/web-platform/page-lifecycle-api
- [B16] MDN browser-compat-data, `api/Document.json` (freeze, resume, wasDiscarded); Chromium issue 40268039: https://issues.chromium.org/issues/40268039
- [B17] WebKit bug 207256: https://bugs.webkit.org/show_bug.cgi?id=207256 ; bug 307039: https://bugs.webkit.org/show_bug.cgi?id=307039
- [B18] Apple Developer Forums: https://developer.apple.com/forums/thread/765183 ; WebKit bug 308073: https://bugs.webkit.org/show_bug.cgi?id=308073
- [B19] WebKit bug 277615: https://bugs.webkit.org/show_bug.cgi?id=277615
- [B20] WebKit, Full Third-Party Cookie Blocking and More: https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/ ; Maximiliano Firtman, iOS PWA compatibility: https://firt.dev/notes/pwa-ios/
- [B21] HTML standard, web messaging: https://html.spec.whatwg.org/multipage/web-messaging.html
- [B22] MDN, Monitoring bfcache blocking reasons: https://developer.mozilla.org/en-US/docs/Web/API/Performance_API/Monitoring_bfcache_blocking_reasons
- [B23] Mozilla bugs quoting the Chromium change: https://bugzilla.mozilla.org/show_bug.cgi?id=1989537 , https://bugzilla.mozilla.org/show_bug.cgi?id=2012037
- [B24] web.dev, Back/forward cache: https://web.dev/articles/bfcache ; Chrome 149 release notes: https://developer.chrome.com/release-notes/149
- [B25] Chromium engineer on IndexedDB and bfcache, 2023: https://lists.w3.org/Archives/Public/public-webapps-github/2023Jan/0205.html
- [B26] W3C, Indexed Database API: https://w3c.github.io/IndexedDB/
- [B27] WebKit bug 247087: https://bugs.webkit.org/show_bug.cgi?id=247087

Products:

- [F1] Firebase, Access data offline: https://firebase.google.com/docs/firestore/manage-data/enable-offline
- [F2] firebase-js-sdk, `indexeddb_persistence.ts`: https://github.com/firebase/firebase-js-sdk/blob/main/packages/firestore/src/local/indexeddb_persistence.ts
- [P1] RxDB: https://rxdb.info/leader-election.html , https://rxdb.info/rx-storage-shared-worker.html , https://rxdb.info/rx-database.html
- [P2] pubkey/broadcast-channel README: https://github.com/pubkey/broadcast-channel/blob/master/.github/README.md
- [P3] PowerSync: https://docs.powersync.com/client-sdks/reference/javascript-web-storage.md , https://docs.powersync.com/client-sdk-references/js-web , https://github.com/powersync-ja/powersync-js/issues/785
- [P4] PGlite: https://pglite.dev/docs/multi-tab-worker , https://github.com/electric-sql/pglite/blob/main/packages/pglite/src/worker/index.ts
- [P5] Notion, How we sped up Notion in the browser with WASM SQLite: https://www.notion.com/blog/how-we-sped-up-notion-in-the-browser-with-wasm-sqlite
- [P6] LiveStore, web adapter: https://docs.livestore.dev/reference/platform-adapters/web-adapter/
- [P7] wa-sqlite discussion 81: https://github.com/rhashimoto/wa-sqlite/discussions/81 ; SQLite, persistence in WASM: https://sqlite.org/wasm/doc/trunk/persistence.md
- [P8] Replicache: https://doc.replicache.dev/concepts/how-it-works , https://github.com/rocicorp/replicache/releases , https://github.com/rocicorp/mono/blob/main/packages/replicache/src/on-persist-channel.ts ; Convex on Replicache (third party): https://stack.convex.dev/object-sync-engine ; Zero: https://zero.rocicorp.dev/docs/offline
- [P9] Evolu, `SharedWebWorker.ts`: https://app.unpkg.com/@evolu/web@1.0.0/files/src/SharedWebWorker.ts
- [P10] Automerge: https://automerge.org/docs/reference/repositories/storage/ , https://automerge.org/docs/reference/repositories/networking/
- [P11] Dexie: https://dexie.org/docs/liveQuery() , https://dexie.org/docs/Dexie/Dexie.on.storagemutated
- [P12] Reverse-engineering Linear's sync engine (third party): https://github.com/wzhudev/reverse-linear-sync-engine ; Linear: https://linear.app/now/scaling-the-linear-sync-engine
- [P13] Figma, How Figma's multiplayer technology works: https://www.figma.com/blog/how-figmas-multiplayer-technology-works/
- [P14] Workbox Background Sync: https://developer.chrome.com/docs/workbox/modules/workbox-background-sync

Tools:

- [T1] fake-indexeddb README: https://github.com/dumbmatter/fakeIndexedDB/blob/master/README.md
- [T2] Node.js commit "worker: add web locks api": https://github.com/nodejs/node/commit/9791ff3480
