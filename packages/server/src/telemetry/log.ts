import { flatRecord, type CodeIn, type LogDestination, type Logger } from "@taxa/shared/telemetry/log"

/** Every event the server logs, as `group.event`. */
export const LOG_CODES = {
  server: {
    started: "server.started"
  },
  health: {
    databaseDown: "health.databaseDown"
  },
  request: {
    failed: "request.failed",
    clientTooOld: "request.clientTooOld"
  },
  changes: {
    announceFailed: "changes.announceFailed"
  },
  user: {
    created: "user.created",
    movedTimeZone: "user.movedTimeZone",
    maySignIn: "user.maySignIn"
  },
  signIn: {
    signedIn: "signIn.signedIn",
    refused: "signIn.refused",
    failed: "signIn.failed",
    signedOut: "signIn.signedOut",
    noOneCan: "signIn.noOneCan"
  },
  agent: {
    created: "agent.created"
  },
  apiKey: {
    created: "apiKey.created",
    revoked: "apiKey.revoked"
  },
  domain: {
    created: "domain.created",
    deleted: "domain.deleted"
  },
  dayPlan: {
    set: "dayPlan.set",
    moved: "dayPlan.moved"
  },
  session: {
    created: "session.created",
    changed: "session.changed",
    ended: "session.ended"
  },
  task: {
    created: "task.created",
    updated: "task.updated",
    statusChanged: "task.statusChanged",
    deleted: "task.deleted",
    restored: "task.restored",
    undone: "task.undone",
    purged: "task.purged",
    occurrenceRecorded: "task.occurrenceRecorded",
    checklistChanged: "task.checklistChanged"
  },
  comment: {
    added: "comment.added",
    edited: "comment.edited",
    deleted: "comment.deleted",
    restored: "comment.restored",
    undone: "comment.undone"
  },
  event: {
    added: "event.added",
    changed: "event.changed",
    deleted: "event.deleted",
    restored: "event.restored",
    undone: "event.undone"
  },
  bin: {
    emptied: "bin.emptied",
    cleared: "bin.cleared",
    clearFailed: "bin.clearFailed"
  }
} as const

export type ServerLogCode = CodeIn<typeof LOG_CODES>

export type ServerLogger = Logger<ServerLogCode>

/** One flat JSON line per record, on standard output. */
export const stdoutDestination: LogDestination = (record) => {
  process.stdout.write(`${JSON.stringify(flatRecord(record))}\n`)
}
