import { test } from "../../fixtures/taxa-fixture.ts"

test.describe("a build the server has moved past", () => {
  test.use({ minimumClients: { web: "99.0.0" } })

  test("reloads for the new build once, then offers to update rather than reloading again", async ({ taxa }) => {
    const page = await (await taxa.openTab("Matt")).openUnusable()
    await page.expectUpdatePrompt()
  })
})

test("a server that can't be reached isn't taken for being signed out", async ({ taxa }) => {
  await taxa.server.close()
  const page = await (await taxa.openTab("Matt")).openUnusable()
  await page.expectServerUnreachable()
  await page.expectNotSignedOut()
})
