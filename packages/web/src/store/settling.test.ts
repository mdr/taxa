import { KindName } from "@taxa/shared/kinds/kind"
import { makeTask } from "@taxa/shared/test-support/make-task"
import { describe, expect, it } from "vite-plus/test"
import { Settling } from "./settling.ts"
import { NO_RECORDS, type Records } from "./store-records.ts"

const tap = makeTask({ number: 1, title: "Fix the tap" })
const withTask = (task: typeof tap): Records => ({ ...NO_RECORDS, [KindName.TASK]: new Map([[task.id, task]]) })
const started = { ...tap, title: "Fix the tap", version: tap.version + 1 }
const effect = { kind: KindName.TASK, type: "START", record: tap.id, request: {} }

describe("what an answered change did besides its own record", () => {
  it("stays shown till the server's copy catches up with it", () => {
    const settling = new Settling()
    settling.effected("op-1", [effect])
    settling.answered("op-1", withTask(started))
    expect(settling.over(withTask(tap))[KindName.TASK].get(tap.id)).toBe(started)
    expect(settling.over(withTask(started))[KindName.TASK].get(tap.id)).toBe(started)
    expect(settling.over(withTask(tap))[KindName.TASK].get(tap.id)).toBe(tap)
  })

  it("is let go once the feed's been read", () => {
    const settling = new Settling()
    settling.effected("op-1", [effect])
    settling.answered("op-1", withTask(started))
    settling.caughtUp()
    expect(settling.over(withTask(tap))[KindName.TASK].get(tap.id)).toBe(tap)
  })
})
