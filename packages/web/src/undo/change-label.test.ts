import { OccurrenceOutcome } from "@taxa/shared/tasks/repeat"
import { TaskStatus } from "@taxa/shared/tasks/task"
import { makeTask } from "@taxa/shared/test-support/make-task"
import { describe, expect, it } from "vite-plus/test"
import { TaskChangeType } from "../tasks/changes/task-changes-service.ts"
import { addedLabel, changeLabel } from "./change-label.ts"

const task = makeTask({ number: 3, title: "Fix the tap" })

describe("changeLabel", () => {
  it("says what a change did to the task, by its ref", () => {
    expect(changeLabel({ type: TaskChangeType.STATUS, request: { status: TaskStatus.DONE } }, task)).toBe(
      `Marked ${task.ref} done`
    )
    expect(changeLabel({ type: TaskChangeType.STATUS, request: { status: TaskStatus.OPEN } }, task)).toBe(
      `Reopened ${task.ref}`
    )
    expect(changeLabel({ type: TaskChangeType.DELETE }, task)).toBe(`Deleted ${task.ref}`)
    expect(changeLabel({ type: TaskChangeType.UPDATE, request: { set: { title: "Fix it" } } }, task)).toBe(
      `Renamed ${task.ref}`
    )
    expect(changeLabel({ type: TaskChangeType.UPDATE, request: { set: { domain: "H" } } }, task)).toBe(
      `Moved ${task.ref}`
    )
    expect(changeLabel({ type: TaskChangeType.UPDATE, request: { addTags: ["errand"] } }, task)).toBe(
      `Changed the tags on ${task.ref}`
    )
    expect(changeLabel({ type: TaskChangeType.UPDATE, request: { clear: [] } }, task)).toBe(`Changed ${task.ref}`)
    expect(
      changeLabel(
        { type: TaskChangeType.SET_OCCURRENCE, date: "2026-01-07", request: { outcome: OccurrenceOutcome.DONE } },
        task
      )
    ).toBe(`Marked ${task.ref} done for 7 Jan`)
    expect(addedLabel(task)).toBe(`Added ${task.ref}`)
  })
})
