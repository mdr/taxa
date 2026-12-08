import type { CodeIn } from "@taxa/shared/telemetry/log"

/** What the app logs about itself, as `group.event`. */
export const LOG_CODES = {
  app: {
    started: "app.started",
    uncaughtError: "app.uncaughtError",
    unhandledRejection: "app.unhandledRejection"
  },
  api: {
    requestFailed: "api.requestFailed",
    changesLost: "api.changesLost"
  },
  local: {
    unavailable: "local.unavailable",
    persisted: "local.persisted",
    cleared: "local.cleared"
  },
  sync: {
    copied: "sync.copied",
    loaded: "sync.loaded",
    unkept: "sync.unkept",
    pullFailed: "sync.pullFailed",
    startedAgain: "sync.startedAgain",
    behind: "sync.behind",
    unreadable: "sync.unreadable",
    opRefused: "sync.opRefused",
    unshown: "sync.unshown"
  },
  update: {
    ready: "update.ready",
    applying: "update.applying",
    failed: "update.failed"
  },
  task: {
    changeRefused: "task.changeRefused"
  },
  event: {
    changeRefused: "event.changeRefused"
  }
} as const

/** What people do, as `group.event`: each also goes to the log. */
export const ANALYTICS_CODES = {
  nav: {
    pageOpened: "nav.pageOpened"
  },
  onboarding: {
    finished: "onboarding.finished"
  },
  domain: {
    created: "domain.created"
  },
  task: {
    captured: "task.captured",
    changed: "task.changed",
    undone: "task.undone",
    redone: "task.redone",
    refCopied: "task.refCopied",
    followOnStarted: "task.followOnStarted",
    followOnAdded: "task.followOnAdded",
    purged: "task.purged"
  },
  comment: {
    added: "comment.added",
    edited: "comment.edited",
    deleted: "comment.deleted",
    undone: "comment.undone",
    redone: "comment.redone",
    modeSwitched: "comment.modeSwitched"
  },
  bin: {
    emptied: "bin.emptied"
  },
  tag: {
    renamed: "tag.renamed"
  },
  list: {
    completedShown: "list.completedShown",
    elsewhereShown: "list.elsewhereShown",
    searched: "list.searched"
  },
  shortcut: {
    used: "shortcut.used",
    singleKeysSet: "shortcut.singleKeysSet",
    sequenceCancelled: "shortcut.sequenceCancelled"
  },
  shortcutsHelp: {
    opened: "shortcutsHelp.opened"
  },
  settings: {
    opened: "settings.opened",
    themeChosen: "settings.themeChosen"
  },
  commandMenu: {
    opened: "commandMenu.opened",
    commandRun: "commandMenu.commandRun",
    taskOpened: "commandMenu.taskOpened"
  },
  notes: {
    modeSwitched: "notes.modeSwitched",
    linkFollowed: "notes.linkFollowed"
  },
  session: {
    started: "session.started",
    taskFinished: "session.taskFinished",
    taskStarted: "session.taskStarted",
    timeAdded: "session.timeAdded",
    replanned: "session.replanned",
    ended: "session.ended",
    noteSaved: "session.noteSaved",
    finishUndone: "session.finishUndone"
  },
  ui: {
    clicked: "ui.clicked",
    chosen: "ui.chosen",
    toggled: "ui.toggled",
    edited: "ui.edited",
    opened: "ui.opened",
    closed: "ui.closed"
  },
  event: {
    added: "event.added",
    changed: "event.changed",
    undone: "event.undone",
    idCopied: "event.idCopied"
  },
  today: {
    taskPlanned: "today.taskPlanned",
    taskUnplanned: "today.taskUnplanned",
    reordered: "today.reordered"
  }
} as const

export type AnalyticsCode = CodeIn<typeof ANALYTICS_CODES>

export type WebLogCode = CodeIn<typeof LOG_CODES> | AnalyticsCode
