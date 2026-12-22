import { describe, expect, it } from "vite-plus/test"
import { Priority, TaskStatus } from "../tasks/task.ts"
import { agentId, userId } from "../ids.ts"
import { ActivityType, type Activity } from "./activity.ts"
import { activityText } from "./activity-text.ts"

const MATT = { id: userId("0190a1b2-0000-7000-8000-000000000001"), name: "Matt" }
const HOME = "0190a1b2-0000-7000-8000-000000000002"

const context = { today: "2026-01-05", domainName: (id: string) => (id === HOME ? "Home" : undefined) }

const makeActivity = (type: ActivityType, changes: Activity["changes"] = {}): Activity => ({
  sequence: 1,
  version: 1,
  at: "2026-01-05T09:00:00.000Z",
  actor: { user: MATT },
  type,
  changes
})

const said = (type: ActivityType, changes: Activity["changes"] = {}): string =>
  activityText(makeActivity(type, changes), context)

describe("activityText", () => {
  it("says a task was created, without listing its fields", () => {
    expect(said(ActivityType.TASK_CREATED, { title: { to: "Fix the tap" }, status: { to: TaskStatus.OPEN } })).toBe(
      "Matt created this"
    )
  })

  it("says what was set and cleared, in words", () => {
    expect(
      said(ActivityType.TASK_UPDATED, {
        priority: { from: Priority.NORMAL, to: Priority.HIGH },
        due: { to: "2026-01-09" },
        estimateMinutes: { to: 90 },
        scheduled: { from: "2026-01-08" }
      })
    ).toBe("Matt set priority to high, set due to Fri 9 Jan, estimated it at 1h30m and cleared the scheduled date")
  })

  it("names the domain a task was filed in or moved to, or that it went back to the Inbox", () => {
    expect(said(ActivityType.TASK_UPDATED, { domainId: { to: HOME }, inboxUserId: { from: "u" } })).toBe(
      "Matt filed it in Home"
    )
    expect(said(ActivityType.TASK_UPDATED, { domainId: { from: "x", to: HOME } })).toBe("Matt moved it to Home")
    expect(said(ActivityType.TASK_UPDATED, { domainId: { from: HOME }, inboxUserId: { to: "u" } })).toBe(
      "Matt put it back in the Inbox"
    )
  })

  it("says a task in the Inbox was filed, or put back there to sort out again", () => {
    expect(said(ActivityType.TASK_UPDATED, { inboxUserId: { from: "u" } })).toBe("Matt filed it")
    expect(said(ActivityType.TASK_UPDATED, { inboxUserId: { to: "u" } })).toBe("Matt put it back in the Inbox")
  })

  it("says a title changed and notes were edited, without quoting the notes", () => {
    expect(
      said(ActivityType.TASK_UPDATED, { title: { from: "Tap", to: "Fix the tap" }, notes: { from: "a", to: "b" } })
    ).toBe("Matt renamed it “Fix the tap” and edited the notes")
  })

  it("says what a status change means, leaving out its bookkeeping", () => {
    expect(
      said(ActivityType.TASK_STATUS_CHANGED, {
        status: { from: TaskStatus.OPEN, to: TaskStatus.WAITING },
        waitingOn: { to: "Dave's quote" },
        followUp: { to: "2026-01-12" }
      })
    ).toBe("Matt marked it waiting on Dave's quote")
    expect(
      said(ActivityType.TASK_STATUS_CHANGED, {
        status: { from: TaskStatus.OPEN, to: TaskStatus.DONE },
        completedAt: { to: "2026-01-05T09:00:00.000Z" }
      })
    ).toBe("Matt marked it done")
    expect(said(ActivityType.TASK_STATUS_CHANGED, { status: { to: TaskStatus.IN_PROGRESS } })).toBe("Matt started it")
    expect(
      said(ActivityType.TASK_STATUS_CHANGED, {
        status: { to: TaskStatus.CANCELLED },
        cancelledReason: { to: "Kept it" }
      })
    ).toBe("Matt cancelled it because “Kept it”")
  })

  it("says open again by what it left: only a done or cancelled task is reopened", () => {
    expect(
      said(ActivityType.TASK_STATUS_CHANGED, {
        status: { from: TaskStatus.WAITING, to: TaskStatus.OPEN },
        waitingOn: { from: "Dave's quote" },
        followUp: { from: "2026-01-12" }
      })
    ).toBe("Matt stopped waiting on Dave's quote")
    expect(said(ActivityType.TASK_STATUS_CHANGED, { status: { from: TaskStatus.WAITING, to: TaskStatus.OPEN } })).toBe(
      "Matt stopped waiting"
    )
    expect(
      said(ActivityType.TASK_STATUS_CHANGED, { status: { from: TaskStatus.IN_PROGRESS, to: TaskStatus.OPEN } })
    ).toBe("Matt stopped working on it")
    expect(
      said(ActivityType.TASK_STATUS_CHANGED, {
        status: { from: TaskStatus.DONE, to: TaskStatus.OPEN },
        completedAt: { from: "2026-01-05T09:00:00.000Z" }
      })
    ).toBe("Matt reopened it")
  })

  it("says when a repeating task was done or skipped, and taken back, and how it repeats", () => {
    const occurrence = {
      id: "0190a1b2-0000-7000-8000-0000000000aa",
      date: "2026-01-05",
      outcome: "DONE",
      on: "2026-01-05"
    }
    expect(
      said(ActivityType.TASK_OCCURRENCE_RECORDED, {
        occurrence: { to: occurrence },
        scheduled: { from: "2026-01-05", to: "2026-01-06" }
      })
    ).toBe("Matt did Mon 5 Jan, and moved it to Tue 6 Jan")
    expect(
      said(ActivityType.TASK_OCCURRENCE_RECORDED, { occurrence: { to: { ...occurrence, outcome: "SKIPPED" } } })
    ).toBe("Matt skipped Mon 5 Jan")
    expect(
      said(ActivityType.TASK_OCCURRENCE_UNDONE, {
        occurrence: { from: occurrence },
        scheduled: { from: "2026-01-06", to: "2026-01-05" }
      })
    ).toBe("Matt put it back to Mon 5 Jan")
    expect(
      said(ActivityType.TASK_UPDATED, {
        repeat: { to: { every: 1, unit: "WEEK", from: "SCHEDULE", weekdays: ["MONDAY"], starts: "2026-01-05" } }
      })
    ).toBe("Matt set it to repeat every Monday")
    expect(said(ActivityType.TASK_UPDATED, { repeat: { from: { every: 1 } } })).toBe("Matt stopped it repeating")

    const daily = { every: 1, unit: "DAY", from: "SCHEDULE", starts: "2026-01-05" }
    expect(said(ActivityType.TASK_UPDATED, { repeat: { from: daily, to: { ...daily, missed: "CARRY_OVER" } } })).toBe(
      "Matt set it to carry missed days over"
    )
  })

  it("says when a day gone by was corrected, and put back", () => {
    const missed = {
      id: "0190a1b2-0000-7000-8000-0000000000aa",
      date: "2026-01-05",
      outcome: "MISSED",
      on: "2026-01-06"
    }
    const done = { id: "0190a1b2-0000-7000-8000-0000000000bb", date: "2026-01-05", outcome: "DONE", on: "2026-01-05" }
    expect(said(ActivityType.TASK_OCCURRENCE_RECORDED, { occurrence: { from: missed, to: done } })).toBe(
      "Matt marked Mon 5 Jan done, not missed"
    )
    expect(said(ActivityType.TASK_OCCURRENCE_UNDONE, { occurrence: { from: done, to: missed } })).toBe(
      "Matt put Mon 5 Jan back to missed"
    )
    expect(said(ActivityType.TASK_OCCURRENCE_UNDONE, { occurrence: { from: done } })).toBe(
      "Matt took back Mon 5 Jan as done"
    )
  })

  it("says which days were missed, caught up along with a change", () => {
    const missed = (dates: string[]): { id: string; date: string }[] =>
      dates.map((date, i) => ({ id: `0190a1b2-0000-7000-8000-00000000000${i}`, date }))
    expect(
      said(ActivityType.TASK_OCCURRENCE_RECORDED, {
        missed: { to: missed(["2026-01-01", "2026-01-02", "2026-01-03"]) },
        occurrence: { to: { id: "0190a1b2-0000-7000-8000-0000000000aa", date: "2026-01-04", outcome: "DONE" } },
        scheduled: { from: "2026-01-01", to: "2026-01-05" }
      })
    ).toBe("Matt did Sun 4 Jan, and moved it to Mon 5 Jan; recorded 3 days, Thu 1 Jan to Sat 3 Jan as missed")
    expect(said(ActivityType.TASK_UPDATED, { missed: { to: missed(["2025-12-29"]) } })).toBe(
      "Matt recorded Mon 29 Dec 2025 as missed"
    )
    expect(said(ActivityType.TASK_UPDATED, { missed: { from: missed(["2025-12-29", "2026-01-01"]) } })).toBe(
      "Matt took back Mon 29 Dec 2025 and Thu 1 Jan as missed"
    )
  })

  it("says which tags were added and taken off", () => {
    expect(said(ActivityType.TASK_UPDATED, { tags: { from: [], to: ["Life Admin"] } })).toBe(
      "Matt tagged it Life Admin"
    )
    expect(said(ActivityType.TASK_UPDATED, { tags: { from: ["car", "errand"], to: ["errand", "phone"] } })).toBe(
      "Matt tagged it phone and took off the tag car"
    )
  })

  it("says who an agent started a task for, handed it to, or that someone took it over", () => {
    const claude = { user: MATT, agent: { id: agentId("0190a1b2-0000-7000-8000-000000000003"), name: "Claude Code" } }
    const by = (actor: Activity["actor"], changes: Activity["changes"]): string =>
      activityText({ ...makeActivity(ActivityType.TASK_STATUS_CHANGED, changes), actor }, context)
    const forMatt = { to: { userId: MATT.id } }
    const forClaude = { to: { userId: MATT.id, agentId: claude.agent.id } }
    expect(by(claude, { status: { to: TaskStatus.IN_PROGRESS }, inProgressBy: forMatt })).toBe(
      "Claude Code for Matt started it for Matt"
    )
    expect(by(claude, { status: { to: TaskStatus.IN_PROGRESS }, inProgressBy: forClaude })).toBe(
      "Claude Code for Matt started it"
    )
    expect(by(claude, { inProgressBy: forMatt })).toBe("Claude Code for Matt handed it to Matt")
    expect(by(claude, { inProgressBy: forClaude })).toBe("Claude Code for Matt took it over")
    expect(by({ user: MATT }, { inProgressBy: forMatt })).toBe("Matt took it over")
    expect(by({ user: MATT }, { status: { to: TaskStatus.IN_PROGRESS }, inProgressBy: forMatt })).toBe(
      "Matt started it"
    )
  })

  it("names an agent and its context", () => {
    const activity = {
      ...makeActivity(ActivityType.TASK_DELETED),
      actor: {
        user: MATT,
        agent: { id: agentId("0190a1b2-0000-7000-8000-000000000003"), name: "Claude Code" },
        agentContext: "mdr/taxa"
      }
    }
    expect(activityText(activity, context)).toBe("Claude Code for Matt (mdr/taxa) deleted this")
  })
})
