import { describe, expect } from "vite-plus/test"
import { CHANGES_STREAM_PATH } from "@taxa/shared/api/changes"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

describe("changes", () => {
  const it = useInProcessServer()

  it("are told to everyone who can see them, as they're made, by a person or their agents", async ({ server }) => {
    const matt = await server.user("Matt")
    const jo = await server.user("Jo")
    const home = await matt.addDomain("Home", "H")
    await jo.addDomain("Hobbies", "B")
    const mattHears = await matt.followChanges()
    const joHears = await jo.followChanges()

    const claude = await matt.agent("Claude Code")
    const tap = await claude.addTask("Fix the tap", { domain: "H", inbox: false })
    await expect.poll(() => mattHears.heard).toBe(2)
    // Making the agent and its key were changes too.
    await jo.addTask("Restring the guitar", { domain: "B" })
    await expect.poll(() => joHears.heard).toBe(1)

    await server.shareDomain(home.id, jo)
    await jo.changeTask(tap.id, { title: "Fix the kitchen tap" })
    await expect.poll(() => joHears.heard).toBe(2)
    await expect.poll(() => mattHears.heard).toBe(4)
    mattHears.close()
    joHears.close()
  })

  it("aren't told of for reads, or for changes refused", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Home", "H")
    const hears = await matt.followChanges()

    await matt.client.tasks({})
    await expect(matt.client.task("H-99")).rejects.toThrow()
    await expect(matt.changeTask("H-99", { title: "Nothing" })).rejects.toThrow()
    await matt.addTask("Fix the tap", { domain: "H" })

    await expect.poll(() => hears.heard).toBe(1)
    hears.close()
  })

  it("stop being told once a browser stops following", async ({ server }) => {
    const matt = await server.user("Matt")
    const hears = await matt.followChanges()
    expect(server.following).toBe(1)
    hears.close()
    await expect.poll(() => server.following).toBe(0)
  })

  it("can't be followed without signing in", async ({ server }) => {
    const response = await fetch(`${server.httpUrl}${CHANGES_STREAM_PATH}`)
    expect(response.status).toBe(401)
  })
})
