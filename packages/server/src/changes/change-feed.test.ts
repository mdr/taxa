import { describe, expect, it } from "vite-plus/test"
import type { UserId } from "@taxa/shared/ids"
import { inProcessChangeFeed, type Change } from "./change-feed.ts"

const change = (...audience: string[]): Change => ({ audience: audience as UserId[], head: 1 })

describe("a change feed in one process", () => {
  it("tells each listener of each change, until it stops listening", async () => {
    const feed = inProcessChangeFeed()
    const first: Change[] = []
    const second: Change[] = []
    const stopFirst = feed.listen((heard) => first.push(heard))
    feed.listen((heard) => second.push(heard))

    await feed.announce(change("matt"))
    stopFirst()
    await feed.announce(change("matt", "jo"))

    expect(first).toEqual([change("matt")])
    expect(second).toEqual([change("matt"), change("matt", "jo")])
  })

  it("keeps telling the others when one stops listening as it hears", async () => {
    const feed = inProcessChangeFeed()
    const heard: string[] = []
    const stop = feed.listen(() => {
      heard.push("once")
      stop()
    })
    feed.listen(() => heard.push("always"))

    await feed.announce(change("matt"))
    await feed.announce(change("matt"))

    expect(heard).toEqual(["once", "always", "always"])
  })
})
