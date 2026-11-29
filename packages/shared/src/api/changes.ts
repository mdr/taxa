/**
 * Where a browser follows changes: a stream of server-sent events, one
 * CHANGED_EVENT whenever something its person can see has changed, so it can
 * fetch what it shows again.
 */
export const CHANGES_STREAM_PATH = "/api/changes/stream"

/** Something its person can see has changed: what, it doesn't say. */
export const CHANGED_EVENT = "changed"
