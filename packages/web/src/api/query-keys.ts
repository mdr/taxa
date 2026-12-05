export const queryKeys = {
  domains: ["domains"],
  me: ["me"],
  /** The server's health, and the build it's running. */
  health: ["health"],
  /** What isn't in the page's copy (yet), asked for on its own. */
  task: (ref: string): unknown[] => ["task", ref],
  tags: ["tags"],
  allActivity: ["activity"],
  /** A repeating task's occurrences, as of a version of it: each change to it may record one, or take one back. */
  occurrences: (taskId: string, version: number): unknown[] => ["occurrences", taskId, version],
  activity: (ref: string): unknown[] => ["activity", ref],
  session: (id: string): unknown[] => ["session", id],
  /** An event shown on its own. */
  event: (id: string): unknown[] => ["event", id],
  eventActivity: (id: string): unknown[] => ["event-activity", id]
}
