# Known issues

> **Shelved, 10 December 2026.** These are problems in the offline work on
> the `offline-shelved` branch. `main` was put back to v0.17.0's code, so most
> don't apply to it. Many bugs that v0.17.0 also has were fixed on that
> branch, in `b718170` and `280dd29`; see those commits.

Problems found and not yet fixed, to come back to. Each comes from the third
outside review, [multi-tab-external-review-3.md](research/multi-tab-external-review-3.md),
under the number given; the review has the steps and its suggested fixes.

## Notes typed in two places

- **Session notes have no history (7).** Two devices edit the same paragraph
  of a session's notes: the later save wins, and the earlier text can't be
  got back. Tasks, events and comments have a timeline with **Put back**;
  sessions don't. Either give sessions a history, or accept the loss there.
- **Comment drafts share one slot per task (16).** Two tabs writing
  different comments on the same task keep their drafts under the same key.
  Posting one deletes that draft, which may be the other tab's writing; a
  reload of the other tab then loses it, unsaid. This is open question 6 in
  [multi-tab-sync.md](multi-tab-sync.md): one draft per tab, or per task.

## Offline

- **Some effects don't show until the server makes them (26).** Offline,
  making a checklist item a task shows the link, but the new task isn't on
  the device until it's sent; following the link from another tab finds
  nothing. A comment sent with a status change likewise appears only once
  the server's added it. [offline.md](offline.md) says each change's effects
  show at once: either work these out on the device, or say they wait.

## Storage

- **Saved answers grow (27).** Each change sent with an `Idempotency-Key`
  keeps its whole answer, including the whole task, for as long as the task
  exists. Many small edits to a task with long notes keep many copies of
  the notes. Keep a compact receipt instead.
- **A full device can get stuck (27).** If the browser's storage for Taxa is
  nearly full, saving the copy on the device can fail the same way every
  time; the device then stays on its old copy, though the server took the
  change. Not seen yet; how likely is unconfirmed.

## Serving

- **One live connection per window (28).** Each open window keeps a
  live-updates connection. Over HTTP/1.1 a browser allows six connections to
  a site, so six or more windows could leave none for fetching or sending
  changes. Over HTTP/2 they share one connection and it doesn't arise.
  Unchecked: which one Taxa is served over.

## Tests

- **A drag into Today once failed in the browser tests**
  (`plan-today.iwft.ts`, "dragging into the plan shows where a task will go"):
  the second task dropped never joined the plan. It passed in three runs
  straight after; the cause isn't known.
