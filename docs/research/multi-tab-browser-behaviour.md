# Browser behaviour for a Web-Lock "owner tab" design

Researched 2026-12-05. Source code is cited at pinned commits fetched today:

- Chromium `d07f9a47d633853ee77ce88793885a7151327cf7` (abbreviated **CR** below; links go to chromium.googlesource.com)
- WebKit `09acb8470ce0412c48083aa151bd00bda6a5286a` (**WK**)
- Firefox (mozilla-firefox/firefox) `3b9fb2f9da7aca14f092375a815b3194d58f7607` (**FF**)

Unless a section says otherwise, the conclusions come from reading source code. I ran no browser experiments, so nothing here was tested empirically.

Definitions used below. **Freezing** pauses a page's task queues while the process keeps running. **OS process suspension** stops the whole process. **Discarding** unloads the page. Each one does different things to a held lock.

---

## 1. Safari / WebKit

### Short answer

- **Yes, WebKit suspends background tabs at the OS process level.** On macOS, a web content process whose pages are all hidden can be suspended about 4 minutes after it was last visible (8 minutes before Feb 2026). On iOS there is no grace period of that kind. What keeps a process running is a visible page, audible audio, media capture or a page load in progress. **Nothing in that logic looks at Web Locks.** Holding a lock, even one another tab is waiting for, does not keep a WebKit process awake.
- **WebKit does not implement the `freeze`/`resume` events** (see BCD under Q2). A page gets no signal before it is suspended.
- **Lock behaviour during OS suspension: the lock stays held.** The lock registry lives in the UI process (Safari). A suspended web process never tells the registry its lock is gone, so **tabs waiting for the lock stay blocked until the owner's process resumes or exits.**
- **Lock behaviour when the process is killed (crash, jetsam, memory kill): the lock is released.** The UI process calls `clientsAreGoingAway(processIdentifier)` when a web process exits, and the next waiter is granted.
- **Back/forward cache: WebKit releases all of a page's locks** and drops its pending requests when the page enters bfcache, and also when the page gets an explicit "PageWillBeSuspended" DOM suspension. That rule landed in July 2025. The `request()` promises are rejected with `AbortError` (the callbacks are not resolved). The code path that releases locks is _not_ the one used for OS process suspension of background tabs.
- If the whole Safari app (or an installed home-screen web app) is suspended by iOS, the lock registry in the UI process is suspended along with it. While that lasts, no takeover can happen in that app.

### Evidence

**Background process suspension, macOS and iOS**

- The suspension timeout was cut from 8 to 4 minutes on 2026-02-06. The bug says this targets tabs that "aren't otherwise fulfilling our set of heuristics (playing audio, for example) for indefinite background activity":
  - Bug: https://bugs.webkit.org/show_bug.cgi?id=307039
  - Commit: https://github.com/WebKit/WebKit/commit/59ac2fa8c11f
  - Current constants:
    - `removeAllAssertionsTimeout { 4_min }`: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebKit/UIProcess/ProcessThrottler.cpp#L49-L50
    - `defaultWebProcessSuspensionDelay() … 4_min`: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebKit/UIProcess/WebProcessPool.cpp#L3358-L3365
    - It drops to `10_s` after recent critical memory pressure: same file, L3367-L3380.
- History of macOS background suspension:
  - Disabled by default in 2023-03: https://bugs.webkit.org/show_bug.cgi?id=254535
  - Re-enabled: https://bugs.webkit.org/show_bug.cgi?id=253609 and https://bugs.webkit.org/show_bug.cgi?id=255901
  - "suspend [a background process using too much CPU] … We would previously terminate the process": https://bugs.webkit.org/show_bug.cgi?id=256607
- The "was recently visible" grace activity exists only under `PLATFORM(MAC)`: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebKit/UIProcess/WebProcessActivityState.cpp#L159-L168
  - `ENABLE_WEB_PROCESS_SUSPENSION_DELAY` is defined only for `PLATFORM(MAC)`: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WTF/wtf/PlatformEnableCocoa.h#L1212-L1214
- Activities that keep a page's process running:
  - The full list is "View is visible", "View was recently visible", "View is playing audio", "View is capturing media", muted capture, "Page Load" (network), text extraction and opening an app link: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebKit/UIProcess/WebProcessActivityState.cpp#L71-L188
  - The same set appears in `WebPageProxy::updateThrottleState`: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebKit/UIProcess/WebPageProxy.cpp#L4203-L4268
  - None of these involves Web Locks. A search of `ProcessThrottler.cpp` for "lock" finds nothing about Web Locks.
- `WKPreferences.inactiveSchedulingPolicy` (Suspend / Throttle / None) is public API from iOS 17 / macOS 14 ([Apple docs](https://developer.apple.com/documentation/webkit/wkpreferences/inactiveschedulingpolicy-swift.property)). What each value maps to: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebKit/UIProcess/API/Cocoa/WKPreferences.mm#L182-L199
- Hidden-page DOM timer throttling is on by default for Cocoa WebKit (`HiddenPageDOMTimerThrottlingEnabled`), and so is CSS animation suspension. See `Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml` at **WK**.

**Web Locks and suspension**

- `WebLockManager::suspend(reason)` calls `clientIsGoingAway()` when `reason == PageWillBeSuspended || reason == BackForwardCache`. That rejects the `request()` promises with `AbortError` ("browsing context is going away") and tells the registry to drop the client's held locks and queued requests: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebCore/Modules/web-locks/WebLockManager.cpp#L374-L409
  - Registry side: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebCore/Modules/web-locks/WebLockRegistry.cpp#L274-L307
- The commit that added this is "Web locks is not released after page navigated / refreshed": "When a page holding WebLocks enters the Back/Forward Cache (BFCache), the locks were not being released properly… override `WebLockManager::suspend()` to release locks when pages enter BFCache."
  - Bug: https://bugs.webkit.org/show_bug.cgi?id=283528
  - Commit: https://github.com/WebKit/WebKit/commit/278f1e3a76d982a661d3cc6ea4443c1279203d9c (297294@main, 2025-07-12)
- `PageWillBeSuspended` is raised only through `Page/LocalFrame::suspendActiveDOMObjectsAndAnimations()`:
  - LocalFrame: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebCore/page/LocalFrame.cpp#L1194-L1207
  - Page: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebCore/page/Page.cpp#L4247-L4253
  - In the UI process it is reached from `WebPageProxy::suspendActiveDOMObjectsAndAnimations`, whose only in-tree caller is the iOS fullscreen controller, plus the `areActiveDOMObjectsAndAnimationsSuspended` creation parameter. It is not reached from process suspension.
  - `WebProcess::prepareToSuspend` doesn't touch locks: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebKit/WebProcess/WebProcess.cpp#L1957-L2006
- The registry lives in the UI process. `WebLockRegistryProxy::processDidExit()` calls `webLockRegistry().clientsAreGoingAway(coreProcessIdentifier())`:
  - https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebKit/UIProcess/WebLockRegistryProxy.cpp#L136-L143
  - It is called from `WebProcessProxy` on process exit: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebKit/UIProcess/WebProcessProxy.cpp#L1057-L1058
- What the spec says: locks are released only by the "unloading document cleanup steps" or agent termination. Freezing and bfcache are not mentioned: https://w3c.github.io/web-locks/#termination ("Termination of Locks").

### Not verified

- **Safari's own settings.** Safari is closed source. I can't confirm which WebKit preferences Safari sets (for example whether it opts into `ShouldDropNearSuspendedAssertionAfterDelay`), or what the exact delays are in shipping macOS/iOS Safari.
- **Which Safari release shipped the bfcache lock release** (297294@main, July 2025). It is probably a Safari 26.x release; not confirmed.
- **iOS specifics.** How quickly a hidden Safari tab's process is suspended on iOS, and whether tabs share a web process (a visible same-process tab would keep a hidden one awake).
- **Installed home-screen web apps.** Whether they use a separate lock registry or WebsiteDataStore from Safari tabs. If they do, a home-screen app and a Safari tab could not coordinate through a lock at all. Not verified.
- No empirical test was run in Safari.

---

## 2. Firefox

### Short answer

- **Firefox does not implement the Page Lifecycle API.** It has no `freeze`/`resume` events and no `document.wasDiscarded`. BCD lists all three as `version_added: false` for Firefox, and Mozilla's implementation bug (filed 2018) is still NEW.
- **Desktop Firefox doesn't freeze background tabs.** It throttles them (minimum 1 s timers, plus budget throttling for background timeouts after 30 s) and can unload tabs under low memory on Windows and macOS. **The tab unloader doesn't consider Web Locks.** It protects only tabs that are playing media, using WebRTC, in picture-in-picture or private, and gives pinned tabs a lower priority for unloading.
- **Firefox for Android suspends inactive tabs** (`dom.suspend_inactive.enabled` defaults to true on Android). The only exemption is a "page awake request", which comes from media control, Web Audio or WebRTC. **Web Locks don't count.** A lock held by a backgrounded Android tab therefore stays held while that tab is suspended.
- **Firefox bfcache: any active lock or pending lock request blocks bfcache** (`BFCacheStatus::ACTIVE_LOCK`). That includes locks taken in a dedicated or shared worker. A page holding a lock is unloaded on navigation rather than cached, so its lock is released.

### Evidence

- BCD at commit `281833962b09`: `api.Document.freeze_event`, `resume_event` and `wasDiscarded` are `firefox: false` and `safari: false`, with Chrome 68 (`chrome_android` mirrors desktop). https://github.com/mdn/browser-compat-data/blob/281833962b094fd19558aaecbeedead57641f395/api/Document.json
- Bug 1480376, "Page Lifecycle API implementation (including freeze and resume hooks)", status NEW: https://bugzilla.mozilla.org/show_bug.cgi?id=1480376
  - Standards position: https://github.com/mozilla/standards-positions/issues/87
- Timer throttling preferences in `modules/libpref/init/StaticPrefList.yaml` at **FF** (https://github.com/mozilla-firefox/firefox/blob/3b9fb2f9da7aca14f092375a815b3194d58f7607/modules/libpref/init/StaticPrefList.yaml):
  - `dom.min_background_timeout_value: 1000` (L4147)
  - `dom.timeout.enable_budget_timer_throttling: true` (L5831)
  - `background_throttling_max_budget: 50` (L5812)
  - `budget_throttling_max_delay: 15000` (L5825)
  - `dom.timeout.throttling_delay: 30000` (L5874)
  - `dom.suspend_inactive.enabled: @IS_ANDROID@` (L6613-L6617)
- Android suspension: `InactiveForSuspend()` returns `!IsActive() && GetPageAwakeRequestCount() == 0`: https://github.com/mozilla-firefox/firefox/blob/3b9fb2f9da7aca14f092375a815b3194d58f7607/docshell/base/BrowsingContext.cpp#L3561-L3570
  - The group-level `inner->Suspend()` call: https://github.com/mozilla-firefox/firefox/blob/3b9fb2f9da7aca14f092375a815b3194d58f7607/docshell/base/BrowsingContextGroup.cpp#L340-L372
  - Callers of `AddPageAwakeRequest` (code search): `ContentParent.cpp`, `AudioContext.cpp`, `MediaController.cpp`.
- Tab unloader criteria: `["playingMedia", NEVER_DISCARD], ["usingWebRTC", NEVER_DISCARD], ["isPinned", 2], ["isPrivate", NEVER_DISCARD]…`: https://github.com/mozilla-firefox/firefox/blob/3b9fb2f9da7aca14f092375a815b3194d58f7607/browser/components/tabbrowser/TabUnloader.sys.mjs#L32-L40
  - `browser.tabs.unloadOnLowMemory` is true only on macOS and Windows: https://github.com/mozilla-firefox/firefox/blob/3b9fb2f9da7aca14f092375a815b3194d58f7607/browser/app/profile/firefox.js#L1265-L1274
- bfcache: on the first lock request the page is removed from bfcache and `BlockBFCacheFor(BFCacheStatus::ACTIVE_LOCK)` is set. It is unblocked when the count reaches 0, and workers forward the same signal to the window: https://github.com/mozilla-firefox/firefox/blob/3b9fb2f9da7aca14f092375a815b3194d58f7607/dom/locks/LockManagerChild.cpp#L25-L100

### Not verified

- Whether timers and messages queue during an Android `inner->Suspend()` and run on resume, or are dropped.
- How soon after backgrounding the Android suspension happens. The code suspends as soon as the context is inactive, but I didn't trace when GeckoView/Fenix marks a tab inactive.
- No empirical test.

---

## 3. Chrome

### Short answer

- **Exemption from freezing (desktop Chrome 133+, Energy Saver).**
  - The blog's rule: freeze a browsing context group if every page in it has been hidden and silent for more than 5 minutes, any same-origin frame subgroup is "CPU-intensive", and none of these apply: A/V conferencing, a connected USB/Bluetooth/HID/Serial device, or "**a Web Lock or an IndexedDB connection that blocks operations outside the group**".
  - **The current source is broader than the blog for Web Locks.** `CannotFreezeReason::kHoldingWebLock` applies whenever a frame `IsHoldingWebLock()`, whether or not anyone is waiting. The renderer also registers the "using WebLock" feature at `request()` time, so a frame with only a _queued_ request seems to count as well. Only IndexedDB has a separate "blocking" variant.
  - The same exemption covers the other freezing type in that policy ("infinite tabs" freezing; see `CannotFreezeReasonsForType`).
  - **Caveat: locks held by a dedicated worker, shared worker or service worker are not reported.** Chromium has tests asserting that the observer is _not_ notified for them. If the owner takes the lock inside a worker, the tab gets no exemption from freezing.
- **Chrome on Android has a separate freezing path in the renderer.** It is on by default on Android (feature `kStopInBackground`), and it freezes a page **1 minute** after the page became hidden and silent. That code (`PageSchedulerImpl::UpdateFrozenState`) checks only visibility and audio. **I found no Web Lock exemption there.** So, as far as the source shows, a lock-holding owner tab on Chrome Android is frozen about 1 minute after it's hidden and keeps holding its lock while frozen.
- **Discarding (Memory Saver, urgent discards) does not consider Web Locks.** `DiscardEligibilityPolicy::CanDiscard` has no Web Lock or IndexedDB reason. Its protections are visible, recently visible, audible, PiP, capture, USB/Bluetooth, active or pinned tab, DevTools, form interaction, user edits, notifications and so on. There is also a `FROZEN_WITH_GROWING_MEMORY` path that discards frozen pages whose memory keeps growing. A discard tears the page down, so its locks are released.
- **No `freeze` event fires before a discard** unless the page was already frozen. Chrome's Page Lifecycle documentation lists hidden → discarded as "(no events fired)" and tells developers to prepare for a discard when the page goes from hidden to frozen.
- **bfcache in current Chromium:**
  - **holding a lock does not, by itself, make a page ineligible**, and **the lock is _not_ released on entry**.
  - The page stays in bfcache _holding_ the lock until another client requests that lock or queries lock state. At that point the cached page is evicted, with NotRestoredReason `kWebLocksContention` ("Pages with web locks in bfcache encountered a lock contention"), and the lock is freed.
  - `WebSchedulerTrackedFeature::kWebLocks` is still on the "disallowed" list, but I found no renderer code that still registers it.
  - Messages arriving on an open BroadcastChannel also evict a cached page (`kBroadcastChannelOnMessage`, with `kBFCacheOpenBroadcastChannel` enabled by default).
- **Safari:** releases locks when a page enters bfcache (see Q1).
- **Firefox:** blocks bfcache for any page with an active lock or pending request (see Q2).

### Evidence

- Blog "Freezing on Energy Saver" (2025-01-20): https://developer.chrome.com/blog/freezing-on-energy-saver
  - Quotes: "From Chrome 133 (February 2025), eligible CPU-intensive background tabs will be frozen when Energy Saver mode is active"; "Hold a Web Lock or an IndexedDB connection that blocks operations outside the group"; "Chrome will therefore expand tab freezing to more situations (changes will be announced on blink-dev)".
- `enum class CannotFreezeReason { … kHoldingWebLock, kHoldingIndexedDBLock, kHoldingBlockingIndexedDBLock, … kNotificationPermission, … }`: https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/components/performance_manager/public/freezing/cannot_freeze_reason.h#17
- `OnPageIsHoldingWebLockChanged` → `kHoldingWebLock`: https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/components/performance_manager/freezing/freezing_policy.cc#803
  - `CannotFreezeReasonsForType` (all reasons apply to both the battery-saver and infinite-tabs types, apart from the recently-visible and MRU adjustments): same file, L349-L362.
- `PageNode::IsHoldingWebLock()`: "Returns true if at least one of the frame in this page is currently holding a WebLock": https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/components/performance_manager/public/graph/page_node.h#196
- The renderer registers `ObservedFeatureType::kWebLock` inside `LockManager::request()`, before the lock is granted: https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/third_party/blink/renderer/modules/locks/lock_manager.cc#395
  - `FeatureObserver::Register` calls `OnStartUsing` on the first registration: https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/content/browser/feature_observer.cc#44
- Worker locks are not observed:
  - `ObserverDedicatedWorker`, "Verify that content::FeatureObserver is _not_ notified when a lock is acquired by a dedicated worker"
  - The shared worker and service worker cases follow it in the same file.
  - https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/content/browser/locks/lock_manager_browsertest.cc#322
- Android renderer freezing:
  - `kDefaultDelayForBackgroundTabFreezing = base::Minutes(1)` and `UpdateFrozenState` (freeze_time = max(visibility change, audio change) + delay): https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/third_party/blink/renderer/platform/scheduler/main_thread/page_scheduler_impl.cc#55
  - The same file has `IsBackgrounded()` at L788 and `UpdateFrozenState` at L808-L850.
  - `kStopInBackground` is `FEATURE_ENABLED_BY_DEFAULT` on Android (not Cast, not desktop Android): https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/third_party/blink/common/features.cc#2179
- Discard eligibility (no lock reason; `FROZEN_WITH_GROWING_MEMORY`): https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/chrome/browser/performance_manager/policies/discard_eligibility_policy.cc#250
  - The cannot-discard checks run through roughly L280-L450.
  - The `CannotFreezeReason` header's own comment says the freezing and discard reasons "overlap" but are separate.
- Page Lifecycle documentation: https://developer.chrome.com/docs/web-platform/page-lifecycle-api
  - It gives hidden → "discarded (no events fired)" and "prepare for the possibility of a discard in the change from hidden to frozen".
  - Its advice for the frozen state includes "Release any held Web Locks".
- Timer throttling (Chrome 88): https://developer.chrome.com/blog/timer-throttling-in-chrome-88
  - Hidden pages check timers once per second. After 5 minutes hidden, with a chain count of 5 or more and silence, timers fire once per minute. WebRTC is the only listed exemption, and Web Locks are not mentioned.
- bfcache:
  - Disallowed-features list including `kWebLocks` and `kBroadcastChannel`: https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/content/browser/back_forward_cache/back_forward_cache_impl.cc#219
  - `RenderFrameHostImpl::OnLockContention()` evicts with `kWebLocksContention`: https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/content/browser/renderer_host/render_frame_host_impl.cc#4950
    - It is registered as a lock observer at L15905-L15911.
  - `LockManager::Observer::OnLockContention`: "Called when another client attempts to acquire a held lock or when the current lock state is queried. Returns true if the holding client was evicted from the Back-Forward Cache": https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/content/browser/locks/lock_manager.h#49
  - Reason string: https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/content/browser/back_forward_cache/back_forward_cache_can_store_document_result.cc#488

### Not verified

- **Which Chrome version first shipped bfcache with locks plus eviction on contention.** I couldn't read the Chromium commit history (gitiles log requires sign-in) and found no chromestatus entry. Older Chrome versions blocked bfcache for pages holding locks (`kWebLocks`).
- **Whether Energy Saver freezing (the performance_manager `FreezingPolicy`) runs on Chrome Android at all.**
- **Whether anything in the browser overrides the Android renderer freeze for lock holders.** I found nothing, but this rests on reading the code, not on a test.
- **Whether the "pending request counts as holding" reading holds in practice.** Test it in `chrome://discards`, which shows "cannot freeze" reasons.
- Exact rules for "CPU-intensive": the blog says the definition "may evolve".

---

## 4. Takeover timing in existing multi-tab leader systems

### Short answer

| System                                    | Mechanism                                                                                         | How long before a silent leader is replaced                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Firebase Firestore (web, multi-tab)       | Lease in IndexedDB, heartbeat every **4 s** (`CLIENT_METADATA_REFRESH_INTERVAL_MS = 4000`)        | Lease invalid after **5 s** without refresh (`MAX_PRIMARY_ELIGIBLE_AGE_MS = 5000`). Immediate if the old primary marked itself "zombied" in localStorage on unload. Inactive clients' data is GC'd after **30 min** (`MAX_CLIENT_AGE_MS`).                                                                                                                                      |
| pubkey `broadcast-channel` (used by RxDB) | **Web Locks when supported**, so takeover happens only when the lock is released, with no timeout | Fallback without Web Locks: applicants retry every **3000 ms** (`fallbackInterval`). A background apply waits `responseTime × 4` (native BroadcastChannel `responseTime = 150` ms, so 600 ms) for a "tell" from the leader. A silent leader is therefore replaced within about 3.6 s. A duplicate-leader event (`onduplicate`) exists because throttled tabs cause split-brain. |
| ElectricSQL PGlite multi-tab worker       | Web Locks (`pglite-election-lock:<id>`), never released explicitly                                | No timeout: takeover happens only when the holder's tab or worker closes                                                                                                                                                                                                                                                                                                        |
| PowerSync web                             | SharedWorker for sync, plus Web Locks as tab-close signals and for DB access                      | No timeout constants found                                                                                                                                                                                                                                                                                                                                                      |
| LiveStore                                 | Leader worker elected with Web Locks (dedicated worker holds it)                                  | No timeout. Android Chrome falls back to single-tab mode because SharedWorker is missing                                                                                                                                                                                                                                                                                        |
| Replicache (Rocicorp)                     | No leader: every tab syncs. Heartbeat **60 s**; client GC after **24 h**; GC interval 5 min       | n/a                                                                                                                                                                                                                                                                                                                                                                             |
| TinyBase                                  | No leader election found (code search)                                                            | n/a                                                                                                                                                                                                                                                                                                                                                                             |
| Linear sync engine                        | Not public                                                                                        | Not verified                                                                                                                                                                                                                                                                                                                                                                    |

### Evidence

**Firestore** (`packages/firestore/src/local/indexeddb_persistence.ts` at `c892af1683ac9e57ab978af2ff7a3c608dcaf27b`):

- `MAX_CLIENT_AGE_MS = 30 * 60 * 1000`: https://github.com/firebase/firebase-js-sdk/blob/c892af1683ac9e57ab978af2ff7a3c608dcaf27b/packages/firestore/src/local/indexeddb_persistence.ts#L81
- `MAX_PRIMARY_ELIGIBLE_AGE_MS = 5000`: https://github.com/firebase/firebase-js-sdk/blob/c892af1683ac9e57ab978af2ff7a3c608dcaf27b/packages/firestore/src/local/indexeddb_persistence.ts#L88
- `CLIENT_METADATA_REFRESH_INTERVAL_MS = 4000`: https://github.com/firebase/firebase-js-sdk/blob/c892af1683ac9e57ab978af2ff7a3c608dcaf27b/packages/firestore/src/local/indexeddb_persistence.ts#L98
- Design comment (primary "writes … to IndexedDb's 'owner' store every 4 seconds. If the primary client fails to update this entry, another client can acquire the lease"; zombied-client localStorage shortcut): https://github.com/firebase/firebase-js-sdk/blob/c892af1683ac9e57ab978af2ff7a3c608dcaf27b/packages/firestore/src/local/indexeddb_persistence.ts#L125-L164
- Eligibility rules: a valid lease is respected; otherwise a visible, online client is preferred: https://github.com/firebase/firebase-js-sdk/blob/c892af1683ac9e57ab978af2ff7a3c608dcaf27b/packages/firestore/src/local/indexeddb_persistence.ts#L540-L620

**pubkey/broadcast-channel** (`2d9efe6a74058cb0875a0a2054b4a5ac8020650b`):

- Web Locks elector is chosen when supported: https://github.com/pubkey/broadcast-channel/blob/2d9efe6a74058cb0875a0a2054b4a5ac8020650b/src/leader-election.js#L316-L318
  - It uses `navigator.locks.request(lockName, {signal}, …)`: https://github.com/pubkey/broadcast-channel/blob/2d9efe6a74058cb0875a0a2054b4a5ac8020650b/src/leader-election-web-lock.js#L55-L67
- `fallbackInterval = 3000` default and `responseTime` from the transport: https://github.com/pubkey/broadcast-channel/blob/2d9efe6a74058cb0875a0a2054b4a5ac8020650b/src/leader-election.js#L294-L306
  - `waitForAnswerTime = isFromFallbackInterval ? responseTime * 4 : responseTime`: same file, L148.
- Native transport `averageResponseTime() { return 150; }`: https://github.com/pubkey/broadcast-channel/blob/2d9efe6a74058cb0875a0a2054b4a5ac8020650b/src/methods/native.js#L71-L72
  - Transport defaults: localStorage 120 ms (240 ms on Safari), IndexedDB `fallbackInterval*2` with `idb.fallbackInterval = 150`, and `idb.ttl = 45 s` (see `src/options.js` L11-L12 and `src/methods/localstorage.js` L163-L170).
- Duplicate-leader detection ("This can happen … like when the CPU is at 100% for long time or the tabs are open very long and the browser throttles them"): https://github.com/pubkey/broadcast-channel/blob/2d9efe6a74058cb0875a0a2054b4a5ac8020650b/src/leader-election-util.js#L17-L45
- RxDB's leader-election plugin imports `createLeaderElection` from `broadcast-channel`: https://github.com/pubkey/rxdb/blob/af6520f33eb8f8dbd03074c6d3acdfbf4ee65e0a/src/plugins/leader-election/index.ts#L5-L37

**Others**

- PGlite ("We don't release this lock, its automatically released when the worker or tab is closed"): https://github.com/electric-sql/pglite/blob/fb283018c0d5700a9e972069e6861e8bf2f86a22/packages/pglite/src/worker/index.ts#L546-L554
- PowerSync `generateTabCloseSignal` / `requestNavigatorLock`: https://github.com/powersync-ja/powersync-js/blob/a3677cb1e358ad2afb9fc14a729ae397828ede6e/packages/web/src/shared/locks.ts
- LiveStore web adapter documentation ("leader worker" via Web Locks; Android single-tab mode): https://github.com/livestorejs/livestore/blob/b7e3d4a777128e8720f1a128b5ee5c41d1c16285/docs/src/content/docs/platform-adapters/web-adapter.mdx#L51-L54 and L142-L150
- Replicache:
  - `HEARTBEAT_INTERVAL = 60 * 1000`: https://github.com/rocicorp/mono/blob/8aa423c7a72a8b748314bfa1a2209b5a343dc3a8/packages/replicache/src/persist/heartbeat.ts#L14
  - `CLIENT_MAX_INACTIVE_TIME = 24h`, `GC_INTERVAL = 5 min`: https://github.com/rocicorp/mono/blob/8aa423c7a72a8b748314bfa1a2209b5a343dc3a8/packages/replicache/src/persist/client-gc.ts#L19-L24

### Not verified

- **Linear.** Its sync engine is not public. Third-party reverse-engineering write-ups exist, but I didn't treat them as authoritative.
- **TinyBase.** The "no leader election" finding rests only on a GitHub code search for `navigator.locks` and "leader" under `src/`.
- **LiveStore and PGlite.** Neither has timeouts. Both rely entirely on the browser releasing the lock, so they share the frozen/suspended-holder problem described in Q1 to Q3.

---

## 5. BroadcastChannel delivery to throttled or frozen tabs

### Short answer

- **Throttled (hidden, not frozen):** messages are delivered. Timer throttling applies to timers, not to the posted-message or DOM-manipulation task sources. Delivery may be slower if the main thread is busy, but messages are not dropped.
- **Frozen (Chrome Page Lifecycle freeze, document still fully active):**
  - In the spec, the message task is queued but not runnable while the document is frozen, so **it is delivered on resume, in order.** The spec notes that if too many events queue up, the browser may discard the page.
  - Chromium matches this: the incoming IPC is bound to `kInternalDefault`, a freezable queue.
- **OS-suspended process (Safari background tab, possibly Firefox Android):** the process isn't running, so nothing is delivered while it's suspended. I couldn't verify whether messages queue at the IPC layer and arrive on resume, or are lost.
- **Back/forward cache (document not fully active):** **not delivered.** The HTML spec only sends to channels that are "eligible for messaging", which for a window means a _fully active_ Document.
  - **Chrome:** a message arriving at a cached page evicts that page (`kBroadcastChannelOnMessage`).
  - **WebKit:** the message is dropped.
  - **Firefox:** the page is removed from bfcache.
- **Design consequence:** BroadcastChannel can't confirm that the other side is alive or caught up. Treat it as a doorbell, and keep the authoritative state in IndexedDB or on the server, re-read on `resume`, `visibilitychange` and `pageshow`.

### Evidence

- HTML spec, "eligible for messaging" (a Window whose associated Document is fully active) and `postMessage` steps (destinations filtered by eligibility, then "queue a global task on the DOM manipulation task source"): https://html.spec.whatwg.org/multipage/web-messaging.html#broadcasting-to-other-browsing-contexts
- Page Lifecycle spec:
  - "A task is runnable if its document is either null or fully active, and is also unfrozen."
  - "When posting a message to a Window that is frozen, events that are queued on the posted message task source will not run until the Window is unfrozen. If too many events are queued, the user agent might discard the Window's browsing context."
  - Dedicated workers of a frozen document "must become blocked".
  - https://wicg.github.io/page-lifecycle/
- Chromium:
  - `BroadcastChannel` binds its receiver to `TaskType::kInternalDefault`: https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/third_party/blink/renderer/modules/broadcastchannel/broadcast_channel.cc#249
  - `kInternalDefault` → `DeferrableTaskQueueTraits()` (`SetCanBeFrozen(true)`): https://chromium.googlesource.com/chromium/src/+/d07f9a47d633853ee77ce88793885a7151327cf7/third_party/blink/renderer/platform/scheduler/main_thread/frame_scheduler_impl.cc#546
    - The trait definitions are at L1510-L1528 of the same file.
    - The same file shows that `kWebLocks` tasks are pausable and freezable (L582-L583). So **a lock grant to a frozen tab is not processed until that tab resumes**: a frozen waiter does not take over promptly.
  - The bfcache eviction on message is at L194-L209 of `broadcast_channel.cc`, and `kBFCacheOpenBroadcastChannel` is enabled by default at `third_party/blink/common/features.cc` L184 (**CR**).
- WebKit: `dispatchMessage` returns early if `!isEligibleForMessaging()` (Document `isFullyActive()`), otherwise it queues on `TaskSource::PostedMessageQueue`: https://github.com/WebKit/WebKit/blob/09acb8470ce0412c48083aa151bd00bda6a5286a/Source/WebCore/dom/BroadcastChannel.cpp#L240-L293
- Firefox: `MessageReceived` checks `IsEligibleForMessaging()` and calls `RemoveDocFromBFCache()`: https://github.com/mozilla-firefox/firefox/blob/3b9fb2f9da7aca14f092375a815b3194d58f7607/dom/broadcastchannel/BroadcastChannel.cpp#L455-L479

### Not verified

- Delivery to a WebKit page whose process is OS-suspended: whether messages queue in IPC and arrive on resume, or are lost.
- Firefox Android: what happens to messages during `inner->Suspend()`.
- Whether Chrome caps the number of queued messages for a frozen page before discarding it.
- No empirical test.

---

## What this means for the owner-tab design

These are inferences from the findings above, not separate facts.

1. **A frozen or suspended owner keeps its lock everywhere except bfcache (Safari, Firefox) and process death.** In particular:
   - Safari: the background process is suspended about 4 minutes after hidden on macOS; on iOS there is no grace period.
   - Chrome Android: frozen about 1 minute after hidden.
   - Firefox Android: inactive tabs are suspended.

   Waiting tabs then block indefinitely. The design needs a liveness check on top of the lock, for example a heartbeat in IndexedDB like Firestore's 4 s / 5 s, and a way to take over that doesn't depend on the lock being released. Web Locks has a `steal: true` option for that, already used by PowerSync's `requestNavigatorLock`.

2. **The owner should release the lock voluntarily on `visibilitychange` → hidden, or on `freeze` where it exists, and let a visible tab take over.** Chrome's own documentation recommends releasing Web Locks on freeze.
3. **Don't hold the lock in a dedicated worker if you want Chrome desktop's exemption from freezing.** Locks held by workers aren't reported to the freezing policy.
4. **A frozen _waiter_ can be granted the lock but can't act on it until it resumes**, because the grant task is freezable. A heartbeat or steal path covers this case too.

---

## Sources

- Chrome blog, Freezing on Energy Saver: https://developer.chrome.com/blog/freezing-on-energy-saver
- Chrome Page Lifecycle API documentation: https://developer.chrome.com/docs/web-platform/page-lifecycle-api
- Chrome timer throttling (Chrome 88): https://developer.chrome.com/blog/timer-throttling-in-chrome-88
- Web Locks spec: https://w3c.github.io/web-locks/
- HTML spec, BroadcastChannel: https://html.spec.whatwg.org/multipage/web-messaging.html
- Page Lifecycle spec: https://wicg.github.io/page-lifecycle/
- browser-compat-data, Document.json: https://github.com/mdn/browser-compat-data/blob/281833962b094fd19558aaecbeedead57641f395/api/Document.json
- Mozilla bug 1480376: https://bugzilla.mozilla.org/show_bug.cgi?id=1480376
- WebKit bugs: [307039](https://bugs.webkit.org/show_bug.cgi?id=307039), [283528](https://bugs.webkit.org/show_bug.cgi?id=283528), [254535](https://bugs.webkit.org/show_bug.cgi?id=254535), [253609](https://bugs.webkit.org/show_bug.cgi?id=253609), [255901](https://bugs.webkit.org/show_bug.cgi?id=255901), [256607](https://bugs.webkit.org/show_bug.cgi?id=256607)
- Apple, WKPreferences.inactiveSchedulingPolicy: https://developer.apple.com/documentation/webkit/wkpreferences/inactiveschedulingpolicy-swift.property
- Source files: linked inline above.
