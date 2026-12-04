import { describe, expect } from "vite-plus/test"
import { ActivityType } from "@taxa/shared/activity/activity"
import { ProblemType } from "@taxa/shared/api/problem"
import { WhenKind } from "@taxa/shared/events/event"
import { KindName } from "@taxa/shared/kinds/kind"
import { expectProblem } from "../test-support/problems.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

describe("the timeline route", () => {
  const it = useInProcessServer()

  it("gives the changes to a task, an event or a comment alike", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const tap = await matt.addTask("Fix the tap")
    const comment = await matt.client.addComment(tap.ref, { body: "Rang the plumber" })
    await matt.client.editComment(comment.id, { body: "Rang the plumber twice" })
    const talk = await matt.client.addEvent({
      title: "Talk",
      when: { kind: WhenKind.DAYS, from: "2026-01-08", to: "2026-01-08" }
    })

    expect(await matt.client.timeline(KindName.TASK, tap.ref)).toEqual(await matt.client.activity(tap.ref))
    expect(await matt.client.timeline(KindName.TASK, tap.id)).toEqual(await matt.client.activity(tap.ref))
    expect(await matt.client.timeline(KindName.EVENT, talk.id)).toEqual(await matt.client.eventActivity(talk.id))
    const log = await matt.client.timeline(KindName.COMMENT, comment.id)
    expect(log.map(({ type, version }) => [type, version])).toEqual([
      [ActivityType.COMMENT_ADDED, 1],
      [ActivityType.COMMENT_EDITED, 2]
    ])
  })

  it("is for whoever can see the record", async ({ server }) => {
    const matt = await server.user("Matt")
    const home = await matt.addDomain("Home", "H")
    const jo = await server.user("Jo")
    await server.shareDomain(home.id, jo)
    const sam = await server.user("Sam")
    await sam.addDomain("Sam's", "S")
    const filed = await matt.addTask("Fix the tap", { domain: "H", inbox: false })
    const jotted = await matt.addTask("Ring Dave", { domain: "H", inbox: true })
    const filedComment = await matt.client.addComment(filed.ref, { body: "Rang the plumber" })
    const jottedComment = await matt.client.addComment(jotted.ref, { body: "Left a message" })

    expect(await jo.client.timeline(KindName.COMMENT, filedComment.id)).toHaveLength(1)
    await expectProblem(sam.client.timeline(KindName.COMMENT, filedComment.id), ProblemType.NOT_FOUND)
    // On a task in Matt's Inbox, the comment is seen by Matt alone.
    expect(await matt.client.timeline(KindName.COMMENT, jottedComment.id)).toHaveLength(1)
    await expectProblem(jo.client.timeline(KindName.COMMENT, jottedComment.id), ProblemType.NOT_FOUND)
    await expectProblem(jo.client.addComment(jotted.ref, { body: "Hello" }), ProblemType.NOT_FOUND)
  })
})
